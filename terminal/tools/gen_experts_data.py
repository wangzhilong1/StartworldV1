#!/usr/bin/env python3
"""扫描本机 WorkBuddy 已安装的专家包，生成 startWorld 前端用的静态 experts-data.js。

产物：terminal/serve/web/experts-data.js，内容为一个全局对象 window.STARTWORLD_EXPERTS。
每个专家包含：id / name / displayName / profession / description / emoji / avatar(base64) /
prompt(去掉 frontmatter 的提示词正文) / source(来源路径)。纯静态，前端直接加载，
无需服务端改动、无需重启，换电脑时重新运行本脚本即可重新生成。

用法：python terminal/tools/gen_experts_data.py
"""
import json
import os
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]                       # terminal/
WEB = ROOT / "serve" / "web"
OUT = WEB / "experts-data.js"
PKGS = Path(os.environ.get(
    "WORKBUDDY_EXPERTS_DIR",
    str(Path.home() / ".workbuddy" / "plugins" / "marketplaces" / "experts" / "plugins"),
))


def unquote(s: str) -> str:
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] and s[0] in ("'", '"'):
        return s[1:-1]
    return s


def parse_scalar(v: str):
    v = v.strip()
    if not v:
        return ""
    if v.startswith("[") and v.endswith("]"):
        return [unquote(x) for x in v[1:-1].split(",") if x.strip()]
    return unquote(v)


def parse_frontmatter(text: str):
    """解析 YAML frontmatter 的轻量子集：标量 / 引号字符串 / 二级映射 / 行内或块列表。"""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, text
    end = None
    for i in range(1, len(lines)):
        if lines[i].strip() == "---":
            end = i
            break
    if end is None:
        return {}, text
    meta, i = {}, 1
    while i < end:
        line = lines[i]
        if not line.strip() or line.lstrip().startswith("#"):
            i += 1
            continue
        m = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", line)
        if not m:
            i += 1
            continue
        key, val = m.group(1), m.group(2)
        if val.strip():
            meta[key] = parse_scalar(val)
            i += 1
        else:
            # 块：可能是二级映射（en:/zh:）或列表（- xxx）
            block = []
            j = i + 1
            while j < end and (line_indent(lines[j]) > 0 or not lines[j].strip()):
                if lines[j].strip():
                    block.append(lines[j].strip())
                j += 1
            if block and all(b.startswith("- ") for b in block):
                meta[key] = [unquote(b[2:]) for b in block]
            elif block:
                sub = {}
                for b in block:
                    sm = re.match(r"^([A-Za-z0-9_-]+):\s*(.*)$", b)
                    if sm:
                        sub[sm.group(1)] = parse_scalar(sm.group(2))
                meta[key] = sub
            else:
                meta[key] = ""
            i = j
    body = "\n".join(lines[end + 1:]).strip()
    return meta, body


def line_indent(s: str) -> int:
    return len(s) - len(s.lstrip(" "))


def zh(obj, fallback=""):
    if isinstance(obj, dict):
        return obj.get("zh") or obj.get("en") or fallback
    if isinstance(obj, str):
        return obj or fallback
    return fallback


def main():
    experts = []
    if not PKGS.is_dir():
        print(f"[warn] 专家包目录不存在：{PKGS}")
    for d in sorted(PKGS.iterdir()):
        if not d.is_dir():
            continue
        eid = d.name
        agent = d / "agents" / f"{eid}.md"
        if not agent.is_file():
            cands = list((d / "agents").glob("*.md")) if (d / "agents").is_dir() else []
            if not cands:
                continue
            agent = cands[0]
        text = agent.read_text(encoding="utf-8", errors="replace")
        meta, body = parse_frontmatter(text)
        display = meta.get("displayName", {})
        profession = meta.get("profession", {})
        desc = meta.get("description", "")
        if isinstance(desc, dict):
            desc = zh(desc)
        avatar = ""
        av = d / "assets" / "avatar.png"
        if av.is_file():
            import base64
            avatar = "data:image/png;base64," + base64.b64encode(av.read_bytes()).decode()
        experts.append({
            "id": eid,
            "name": meta.get("name", eid),
            "displayName": zh(display, eid),
            "displayNameEn": display.get("en", "") if isinstance(display, dict) else "",
            "profession": zh(profession, "专家"),
            "description": str(desc)[:300],
            "emoji": meta.get("emoji", ""),
            "avatar": avatar,
            "prompt": body,
            "source": str(agent),
        })
    payload = {"generated": True, "count": len(experts), "dir": str(PKGS), "experts": experts}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    js = "window.STARTWORLD_EXPERTS=" + json.dumps(payload, ensure_ascii=False) + ";\n"
    OUT.write_text(js, encoding="utf-8")
    print(f"[ok] {len(experts)} 位专家 -> {OUT} ({len(js):,} 字节)")
    for e in experts:
        print(f"  - {e['displayName']} / {e['profession']}  ({e['id']}, {len(e['prompt']):,} 字)")


if __name__ == "__main__":
    main()
