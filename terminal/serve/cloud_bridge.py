"""cloud_bridge.py - start World 的「云端引擎」透明转发适配器。

作用
----
把 start World 前端发来的 OpenAI 兼容请求（/v1/chat/completions）原样转发到
一个云端大模型 API（默认 DeepSeek，其 `deepseek-flash` 即 V4.1-Flash-1214），
再把云端的 SSE 流式响应原样回传。这样前端、工具协议、exec/浏览器沙盒、静态页、
token 徽标等全部不用改——它们本就是标准 OpenAI 格式，云端 API 原生兼容。

为什么这样做
------------
本地 Gyro-S 引擎是 token id 级接口 + 私有架构，无法加载 748B 的 DeepSeek V4.1。
在 Engine 层做适配器会因本地 Qwen tokenizer / chat template 与云端不一致而错乱。
HTTP 转发层是唯一干净、零侵入、且完整保留前端能力的接入点。

设计原则
--------
1. 零第三方依赖：只用 Python 标准库（urllib / json / os / threading）。
2. 不硬编码密钥：API Key 只从「配置文件」或「环境变量」读取，绝不写进代码。
3. 默认关闭：没有配置 / 没有 Key 时，is_enabled() 返回 False，服务行为与原来完全一样。
4. 失败可见：任何配置/网络错误都返回结构清晰的 OpenAI 风格错误，方便排障。

启用方式（构造 CloudBridge 时传 config dict，通常来自 run config 的 "cloud" 段）：
    "cloud": {
        "enabled": true,
        "base_url": "https://api.deepseek.com/v1",
        "api_key_env": "DEEPSEEK_API_KEY",     # 从该环境变量读 Key（推荐，避免明文）
        "api_key": "<直接在配置里写 Key>",       # 或用这个（不推荐，注意别入库）
        "model": "deepseek-flash",             # 即 V4.1-Flash-1214
        "timeout_s": 300
    }
环境变量覆盖（优先级最高，便于不改配置文件临时切换）：
    STARTWORLD_CLOUD_ENABLED=1
    STARTWORLD_CLOUD_BASE_URL=https://api.deepseek.com/v1
    STARTWORLD_CLOUD_MODEL=deepseek-flash
    STARTWORLD_CLOUD_TIMEOUT=300
    DEEPSEEK_API_KEY=sk-...                    # 或配置里指定的 api_key_env 名字

作者备注：本文件是「适配器框架」，不依赖任何 Key 即可导入与自检；填好 Key 后即生效。
"""
from __future__ import annotations

import json
import os
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Iterable, Iterator

# --------------------------------------------------------------------------- 常量
DEEPSEEK_BASE_URL = "https://api.deepseek.com/v1"
DEFAULT_MODEL = "deepseek-flash"          # DeepSeek 官方别名，指向 V4.1-Flash-1214
DEFAULT_TIMEOUT = 300
DEBUG = os.environ.get("STARTWORLD_CLOUD_DEBUG", "").strip().lower() in ("1", "true", "yes", "on")


def _log(*a):
    if DEBUG:
        print("[cloud]", *a, flush=True)


def _truthy(v) -> bool:
    if isinstance(v, bool):
        return v
    return str(v).strip().lower() in ("1", "true", "yes", "on")


@dataclass
class CloudBridge:
    """云端转发器。构造后调用 is_enabled() 判断是否启用；forward() 执行转发。

    属性均可由配置 dict 构造（见 from_config）。所有网络 IO 都在 forward() 里，
    构造与 is_enabled() 不触发任何网络访问，因此无 Key 也能安全导入/自检。
    """
    enabled: bool = False
    base_url: str = DEEPSEEK_BASE_URL
    api_key: str = ""
    model: str = DEFAULT_MODEL
    timeout_s: int = DEFAULT_TIMEOUT
    # 是否把前端的 reasoning_effort 透传给云端。DeepSeek 用 reasoning_effort 的
    # none/low/medium/high（或 numeric），与前端取值兼容；默认透传。
    forward_reasoning: bool = True
    # 追加到转发请求的默认头（可放自定义网关需要的头）
    extra_headers: dict = field(default_factory=dict)

    # ------------------------------------------------------------------ 构造
    @classmethod
    def from_config(cls, cfg: dict | None) -> "CloudBridge":
        """从 run config 的 "cloud" 段构造。只读配置，不联网。"""
        c = (cfg or {}).get("cloud") or {}
        if not isinstance(c, dict):
            c = {}
        enabled = _truthy(os.environ.get("STARTWORLD_CLOUD_ENABLED", c.get("enabled", False)))
        base_url = os.environ.get("STARTWORLD_CLOUD_BASE_URL", c.get("base_url") or DEEPSEEK_BASE_URL)
        model = os.environ.get("STARTWORLD_CLOUD_MODEL", c.get("model") or DEFAULT_MODEL)
        try:
            timeout = int(os.environ.get("STARTWORLD_CLOUD_TIMEOUT", c.get("timeout_s", DEFAULT_TIMEOUT)))
        except (TypeError, ValueError):
            timeout = DEFAULT_TIMEOUT

        # Key 解析：优先环境变量（名字由 api_key_env 指定，默认 DEEPSEEK_API_KEY），
        # 其次配置里的 api_key 明文。两者都没有则 api_key 为空 -> is_enabled() 关闭。
        key_env = c.get("api_key_env") or "DEEPSEEK_API_KEY"
        api_key = os.environ.get(key_env, "") or os.environ.get("DEEPSEEK_API_KEY", "") or c.get("api_key", "") or ""
        api_key = str(api_key).strip()

        extra = c.get("extra_headers") or {}
        if not isinstance(extra, dict):
            extra = {}
        return cls(enabled=enabled, base_url=str(base_url).rstrip("/"), api_key=api_key,
                   model=str(model), timeout_s=timeout,
                   forward_reasoning=bool(c.get("forward_reasoning", True)),
                   extra_headers={str(k): str(v) for k, v in extra.items()})

    # ------------------------------------------------------------------ 状态
    def is_enabled(self) -> bool:
        """是否真正可用：显式开启 且 有 Key 且 有 base_url。"""
        return bool(self.enabled and self.api_key and self.base_url)

    def why_disabled(self) -> str:
        """给运维看的「为什么没启用」说明（用于启动日志，不含 Key 明文）。"""
        if not self.enabled:
            return "未启用（cloud.enabled=false 或 STARTWORLD_CLOUD_ENABLED 未设置）"
        if not self.api_key:
            return "缺少 API Key（设置 DEEPSEEK_API_KEY 环境变量，或配置 cloud.api_key_env / cloud.api_key）"
        if not self.base_url:
            return "缺少 base_url"
        return ""

    # ------------------------------------------------------------------ 转发
    def _url(self) -> str:
        return self.base_url.rstrip("/") + "/chat/completions"

    def _build_request(self, body: bytes) -> urllib.request.Request:
        """把前端请求体原样包装成对云端 API 的请求。

        关键：messages 完全不动（含 system prompt 里的工具协议），stream 不动，
        reasoning_effort 默认透传。只做两件必要的规范化：
          - 强制把 model 设为配置里的云端模型名（前端固定发 "strata"）；
          - 注入 Authorization: Bearer <key>。
        """
        try:
            req = json.loads(body or b"{}")
        except Exception:
            req = {}
        if not isinstance(req, dict):
            req = {}
        req["model"] = self.model
        # 前端发 max_tokens:16384；DeepSeek V4.1 支持最大输出 384K，保持原值即可。
        # 不给云端发本地引擎专属字段（这些字段云端会忽略，但清掉更干净）。
        for k in ("strata_pin", "reasoning_budget", "script_filter", "thinking_max_codeblocks"):
            req.pop(k, None)
        payload = json.dumps(req, ensure_ascii=False).encode("utf-8")

        headers = {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + self.api_key,
            "Accept": "text/event-stream" if req.get("stream") else "application/json",
            "User-Agent": "startWorld-cloud-bridge/1.0",
        }
        headers.update(self.extra_headers)
        return urllib.request.Request(self._url(), data=payload, headers=headers, method="POST")

    def open(self, body: bytes) -> tuple[int, dict, object]:
        """发起转发，返回 (http_status, response_headers, response_file_obj)。

        调用方负责读取并回传 response_file_obj，最后 close()。
        网络/HTTP 错误抛 RuntimeError，由 server.py 的 hook 转成 OpenAI 风格错误。
        """
        if not self.is_enabled():
            raise RuntimeError("cloud bridge 未启用：" + self.why_disabled())
        req = self._build_request(body)
        _log("POST", self._url(), "model=", self.model, "bytes=", len(body))
        try:
            resp = urllib.request.urlopen(req, timeout=self.timeout_s)
        except urllib.error.HTTPError as e:
            # 云端返回 4xx/5xx（如 401 Key 错误、402 余额不足）：把错误体读出来带给调用方
            detail = ""
            try:
                detail = e.read(2048).decode("utf-8", "replace")
            except Exception:
                pass
            _log("HTTPError", e.code, detail[:200])
            raise RuntimeError(f"云端 API 返回 HTTP {e.code}: {detail[:500]}") from e
        except urllib.error.URLError as e:
            _log("URLError", e.reason)
            raise RuntimeError(f"无法连接云端 API（{self.base_url}）：{e.reason}") from e

        status = getattr(resp, "status", 200) or 200
        hdrs = {k.lower(): v for k, v in resp.headers.items()}
        return status, hdrs, resp

    def stream_chunks(self, resp, chunk_size: int = 4096) -> Iterator[bytes]:
        """把云端响应按块读出，供调用方直接写回客户端（保持 SSE 流式）。"""
        try:
            while True:
                chunk = resp.read(chunk_size)
                if not chunk:
                    break
                yield chunk
        finally:
            try:
                resp.close()
            except Exception:
                pass

    def collect(self, body: bytes) -> tuple[int, bytes, dict]:
        """非流式一次性转发：返回 (status, raw_body, headers)。用于 stream=false 的请求。"""
        status, hdrs, resp = self.open(body)
        try:
            raw = resp.read()
        finally:
            try:
                resp.close()
            except Exception:
                pass
        return status, raw, hdrs

    # ------------------------------------------------------------------ 自检
    def describe(self) -> str:
        """脱敏描述（启动日志用，绝不打印 Key）。"""
        key = ("sk-***" + self.api_key[-4:]) if len(self.api_key) > 8 else ("***" if self.api_key else "(无)")
        return (f"enabled={self.enabled} status={'ON' if self.is_enabled() else 'OFF'} "
                f"base_url={self.base_url} model={self.model} key={key} timeout={self.timeout_s}s")


# --------------------------------------------------------------------------- 自检入口
if __name__ == "__main__":
    # 不联网、不需要 Key 就能跑：python -m serve.cloud_bridge
    import sys
    cfg = {}
    path = sys.argv[1] if len(sys.argv) > 1 else None
    if path and os.path.exists(path):
        try:
            cfg = json.loads(open(path, encoding="utf-8").read())
        except Exception as e:
            print("配置文件读取失败:", e)
    b = CloudBridge.from_config(cfg)
    print("cloud_bridge 自检：")
    print("  ", b.describe())
    if not b.is_enabled():
        print("   未启用原因:", b.why_disabled())
        print("   启用方法：设置环境变量 DEEPSEEK_API_KEY=sk-... 且 STARTWORLD_CLOUD_ENABLED=1")
