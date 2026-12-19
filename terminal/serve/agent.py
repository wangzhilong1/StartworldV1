#!/usr/bin/env python3
"""serve/agent.py - PolyStrata 本机控制服务

聊天页（8096/chat）的「电脑控制」后端：接收模型产生的 PowerShell 命令并在本机执行，
返回 stdout/stderr。只监听 127.0.0.1，不对局域网开放。

    python serve/agent.py --port 8097

端点:
    GET  /health              存活检查
    POST /api/exec            {"command": "...", "timeout": 60, "cwd": "可选工作目录"}
                              -> {"ok": true, "exit": 0, "output": "..."}
    POST /api/extract         {"filename": "a.docx", "content_b64": "..."}（聊天页上传文档的文本提取）
                              -> {"ok": true, "text": "..."} 支持 docx/pdf/xlsx/纯文本
    POST /api/screen          {} 截取屏幕（缩放到最宽 1440px）
                              -> {"ok": true, "image": "data:image/png;base64,...", "w","h","scale"}
    POST /api/mouse           {"action":"click|dblclick|rclick|move|drag", "x","y"(截图像素,自动换算)}
    POST /api/key             {"keys":"ctrl+s"} 或 {"text":"要键入的文字"}（SendKeys）
    POST /api/window          {"action":"list|activate|min|max|close","title":"标题关键字"}
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOST = "127.0.0.1"
MAX_OUTPUT_CHARS = 12000
MAX_EXTRACT_CHARS = 100000
PS = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"),
                  "System32", "WindowsPowerShell", "v1.0", "powershell.exe")

POST_ROUTES = ("/api/exec", "/api/extract", "/api/screen", "/api/mouse",
               "/api/key", "/api/window", "/api/ls")

PRELUDE = (
    "$ErrorActionPreference='Continue';"
    "[Console]::InputEncoding=[System.Text.Encoding]::UTF8;"
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;"
)


def _clean_ps_err(s: str) -> str:
    """PowerShell 的错误流有时是 CLIXML（#< CLIXML <Objs...>），解析成纯文本。"""
    import re
    if s.lstrip().startswith("#< CLIXML"):
        msgs = re.findall(r'<S S="Error">(.*?)</S>', s)
        if msgs:
            s = "\n".join(
                m.replace("_x000D__x000A_", "").replace("_x000D_", "").replace("_x000A_", "")
                for m in msgs
            ).strip()
    return s


def run_command(command: str, timeout: int, cwd: str | None) -> dict:
    # 模型常把命令写成 "powershell try { ... }"：这里已经用 powershell.exe -Command 包裹，
    # 再嵌一层 powershell 会报「已指定 command 参数」(ParameterSpecifiedAlready) 并 exit 1。
    # 剥掉开头的重复解释器名（含 pwsh / powershell.exe，大小写不敏感），保留其余命令原样。
    import re
    command = re.sub(r"^\s*(?:powershell(?:\.exe)?|pwsh(?:\.exe)?)\s+", "", command,
                     flags=re.IGNORECASE)
    cmd = [PS, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
           "-Command", PRELUDE + command]
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout, cwd=cwd,
                           encoding="utf-8", errors="replace", creationflags=flags)
        out = p.stdout or ""
        if p.stderr:
            err = _clean_ps_err(p.stderr)
            if err:
                out += ("\n" if out and not out.endswith("\n") else "") + "[stderr]\n" + err
        return {"ok": True, "exit": p.returncode, "output": _clip(out)}
    except subprocess.TimeoutExpired as e:
        out = e.stdout or ""
        if isinstance(out, bytes):
            out = out.decode("utf-8", "replace")
        if e.stderr:
            err = e.stderr if isinstance(e.stderr, str) else e.stderr.decode("utf-8", "replace")
            out += "\n[stderr]\n" + err
        return {"ok": False, "exit": None, "output": _clip(out),
                "error": f"命令超时（>{timeout}s），已终止"}
    except FileNotFoundError:
        return {"ok": False, "exit": None, "output": "", "error": "找不到 powershell.exe"}


def _clip(text: str, limit: int = MAX_OUTPUT_CHARS) -> str:
    if len(text) <= limit:
        return text
    head, tail = limit * 2 // 3, limit // 3
    return text[:head] + f"\n…[内容过长，已截断 {len(text)} 字符]…\n" + text[-tail:]


# ---------------------------------------------------------------------------
# GUI 控制：截图 / 鼠标 / 键盘 / 窗口（PowerShell + .NET P/Invoke，用
# -EncodedCommand 传脚本避免所有引号转义问题）
# ---------------------------------------------------------------------------

NP_TYPEDEF = (
    "Add-Type -TypeDefinition 'using System;using System.Runtime.InteropServices;"
    "public class NP{"
    "[DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();"
    "[DllImport(\"user32.dll\")] public static extern bool SetCursorPos(int x,int y);"
    "[DllImport(\"user32.dll\")] public static extern void mouse_event(uint f,uint dx,uint dy,uint d,int e);"
    "[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h);"
    "[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h,int cmd);"
    "}';"
    "[NP]::SetProcessDPIAware() | Out-Null;"
)

_mouse_lock = threading.Lock()
LAST_SCALE = 1.0   # 最近一次截图的 缩放系数 = 物理像素 / 截图像素
LAST_OX = 0        # 虚拟屏幕原点偏移（SetCursorPos 以主屏原点为 (0,0)）
LAST_OY = 0


def run_ps_encoded(script: str, timeout: int = 30) -> dict:
    # 强制 stdout/stderr 走 UTF-8（默认 GBK，中文会乱码）；然后等待 200ms 让设置生效
    script = ("[Console]::InputEncoding=[System.Text.Encoding]::UTF8;"
              "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8;" + script)
    enc = base64.b64encode(script.encode("utf-16-le")).decode("ascii")
    cmd = [PS, "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
           "-EncodedCommand", enc]
    flags = subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout,
                           encoding="utf-8", errors="replace", creationflags=flags)
        out = (p.stdout or "").strip()
        if p.returncode != 0 and not out:
            return {"ok": False, "exit": p.returncode, "output": "",
                    "error": _clip((p.stderr or "").strip()[:500]) or f"PS 退出码 {p.returncode}"}
        return {"ok": True, "exit": p.returncode, "output": out}
    except subprocess.TimeoutExpired:
        return {"ok": False, "exit": None, "output": "", "error": f"操作超时（>{timeout}s）"}
    except FileNotFoundError:
        return {"ok": False, "exit": None, "output": "", "error": "找不到 powershell.exe"}


def gui_screen() -> dict:
    """用 Pillow 截取整个虚拟屏幕（PowerShell 版会被 Defender AMSI 拦截：
    "ScriptContainedMaliciousContent"），缩放到最宽 1440px。"""
    import ctypes
    from PIL import ImageGrab
    try:
        user32 = ctypes.windll.user32
        user32.SetProcessDPIAware()
        ox = user32.GetSystemMetrics(76)          # SM_XVIRTUALSCREEN
        oy = user32.GetSystemMetrics(77)          # SM_YVIRTUALSCREEN
        vw = user32.GetSystemMetrics(78)          # SM_CXVIRTUALSCREEN
        vh = user32.GetSystemMetrics(79)          # SM_CYVIRTUALSCREEN
        img = ImageGrab.grab(bbox=(ox, oy, ox + vw, oy + vh), all_screens=True)
    except Exception as e:
        return {"ok": False, "exit": None, "output": "", "error": f"截屏失败: {type(e).__name__}: {e}"}
    w, h = img.size
    if w > 1440:
        img = img.resize((1440, max(1, round(h * 1440 / w))))
    import io as _io
    buf = _io.BytesIO()
    img.save(buf, "PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    global LAST_SCALE, LAST_OX, LAST_OY
    with _mouse_lock:
        LAST_SCALE, LAST_OX, LAST_OY = vw / max(1, w), ox, oy
    return {"ok": True, "exit": 0, "image": "data:image/png;base64," + b64,
            "virtual": f"{vw}x{vh}", "w": w, "h": h, "scale": round(LAST_SCALE, 4)}


def gui_mouse(action: str, x: int, y: int, x2: int | None, y2: int | None) -> dict:
    with _mouse_lock:
        scale, ox, oy = LAST_SCALE, LAST_OX, LAST_OY
    px, py = int(x * scale) + ox, int(y * scale) + oy
    body = f"[NP]::SetCursorPos({px},{py}) | Out-Null;"
    if action == "move":
        pass
    elif action == "click":
        body += "Start-Sleep -m 60;[NP]::mouse_event(2,0,0,0,0);Start-Sleep -m 30;[NP]::mouse_event(4,0,0,0,0);"
    elif action == "dblclick":
        body += ("Start-Sleep -m 60;" +
                 "[NP]::mouse_event(2,0,0,0,0);Start-Sleep -m 30;[NP]::mouse_event(4,0,0,0,0);" +
                 "Start-Sleep -m 60;" +
                 "[NP]::mouse_event(2,0,0,0,0);Start-Sleep -m 30;[NP]::mouse_event(4,0,0,0,0);")
    elif action == "rclick":
        body += "Start-Sleep -m 60;[NP]::mouse_event(8,0,0,0,0);Start-Sleep -m 30;[NP]::mouse_event(16,0,0,0,0);"
    elif action == "mdown":
        body += "Start-Sleep -m 60;[NP]::mouse_event(2,0,0,0,0);"
    elif action == "mup":
        body += "[NP]::mouse_event(4,0,0,0,0);"
    elif action == "drag":
        if x2 is None or y2 is None:
            return {"ok": False, "exit": None, "output": "", "error": "drag 需要 x,y（起点）与 x2,y2（终点）"}
        tx, ty = int(x2 * scale) + ox, int(y2 * scale) + oy
        body += ("Start-Sleep -m 60;[NP]::mouse_event(2,0,0,0,0);Start-Sleep -m 80;"
                 f"[NP]::SetCursorPos({tx},{ty}) | Out-Null;Start-Sleep -m 80;"
                 "[NP]::mouse_event(4,0,0,0,0);")
    else:
        return {"ok": False, "exit": None, "output": "", "error": f"未知鼠标动作: {action}"}
    script = ("Add-Type -AssemblyName System.Windows.Forms;" + NP_TYPEDEF + body +
              f"Write-Output \"physical=({px},{py}) screenshot=({x},{y}) scale={round(scale,4)}\"")
    r = run_ps_encoded(script, timeout=20)
    return r


_SENDKEY_SPECIAL = {
    "enter": "{ENTER}", "tab": "{TAB}", "esc": "{ESC}", "escape": "{ESC}",
    "backspace": "{BS}", "bs": "{BS}", "delete": "{DEL}", "del": "{DEL}",
    "up": "{UP}", "down": "{DOWN}", "left": "{LEFT}", "right": "{RIGHT}",
    "home": "{HOME}", "end": "{END}", "pageup": "{PGUP}", "pgup": "{PGUP}",
    "pagedown": "{PGDN}", "pgdn": "{PGDN}", "space": " ",
    "insert": "{INS}", "ins": "{INS}",
    **{f"f{i}": f"{{F{i}}}" for i in range(1, 13)},
}
_SENDKEY_MOD = {"ctrl": "^", "alt": "%", "shift": "+"}
_SENDKEY_ESCAPES = "+^%~(){}[]"


def build_sendkeys(keys: str, text: str) -> tuple[str | None, str | None]:
    """keys 为组合键（如 ctrl+shift+s / enter / tab），text 为整段文字。返回 (sendkeys, err)。"""
    if keys and text:
        return None, "keys 与 text 只能二选一"
    if keys:
        parts = [p.strip().lower() for p in keys.split("+") if p.strip()]
        if not parts:
            return None, "keys 为空"
        mods, key = "", parts[-1]
        for m in parts[:-1]:
            if m not in _SENDKEY_MOD:
                return None, f"未知修饰键: {m}"
            mods += _SENDKEY_MOD[m]
        if key in _SENDKEY_SPECIAL:
            return mods + _SENDKEY_SPECIAL[key], None
        if len(key) == 1:
            return (mods + ("{" + key + "}" if key in _SENDKEY_ESCAPES else key)), None
        return None, f"未知按键: {key}（组合键只支持单字符/enter/tab/f1-f12 等）"
    if text:
        out = []
        for ch in text:
            if ch in _SENDKEY_ESCAPES:
                out.append("{" + ch + "}")
            elif ch == "\n":
                out.append("{ENTER}")
            elif ch == "\t":
                out.append("{TAB}")
            else:
                out.append(ch)
        return "".join(out), None
    return None, "keys 与 text 均为空"


def gui_key(keys: str, text: str) -> dict:
    sk, err = build_sendkeys(keys, text)
    if err:
        return {"ok": False, "exit": None, "output": "", "error": err}
    sk = sk.replace("'", "''")
    script = ("Add-Type -AssemblyName System.Windows.Forms;"
              "[System.Windows.Forms.SendKeys]::SendWait('" + sk + "');"
              "Start-Sleep -m 100;Write-Output 'done'")
    return run_ps_encoded(script, timeout=20)


def gui_window(action: str, title: str) -> dict:
    if action == "list":
        script = ("Get-Process | Where-Object { $_.MainWindowTitle } | Sort-Object Name | "
                  "ForEach-Object { '{0}|{1}|{2}' -f $_.Id,$_.MainWindowHandle,$_.MainWindowTitle }")
        r = run_ps_encoded(script, timeout=25)
        return r
    if not title:
        return {"ok": False, "exit": None, "output": "",
                "error": f"{action} 需要 title 参数（窗口标题关键字，不区分大小写）"}
    t = title.replace("'", "''")
    find = (f"$p=Get-Process | Where-Object {{ $_.MainWindowTitle -and "
            f"$_.MainWindowTitle.ToLower().Contains('{t.lower()}') }} | Select-Object -First 1;"
            "if(-not $p){Write-Output ('NOTFOUND ' + '" + t + "');exit 1};")
    if action == "activate":
        body = ("[NP]::ShowWindow($p.MainWindowHandle,9) | Out-Null;Start-Sleep -m 120;"
                "[NP]::SetForegroundWindow($p.MainWindowHandle) | Out-Null;"
                "Write-Output ('ACTIVATED ' + $p.MainWindowTitle)")
    elif action == "min":
        body = "[NP]::ShowWindow($p.MainWindowHandle,6) | Out-Null;Write-Output ('MINIMIZED ' + $p.MainWindowTitle)"
    elif action == "max":
        body = "[NP]::ShowWindow($p.MainWindowHandle,3) | Out-Null;Write-Output ('MAXIMIZED ' + $p.MainWindowTitle)"
    elif action == "close":
        body = "$null=$p.CloseMainWindow();Start-Sleep -m 400;Write-Output ('CLOSE-REQUESTED ' + $p.MainWindowTitle)"
    else:
        return {"ok": False, "exit": None, "output": "", "error": f"未知窗口动作: {action}"}
    script = ("Add-Type -AssemblyName System.Windows.Forms;" + NP_TYPEDEF + find + body)
    r = run_ps_encoded(script, timeout=25)
    if r["ok"] and r["output"].startswith("NOTFOUND"):
        r = {"ok": False, "exit": 1, "output": r["output"], "error": "没找到匹配的窗口"}
    return r


def extract_text(filename: str, data: bytes) -> str:
    """按扩展名提取文档文本；不支持/失败时抛 ValueError（信息进 error 字段）。"""
    ext = os.path.splitext(filename)[1].lower()

    if ext == ".docx":
        try:
            from docx import Document
            from docx.oxml.ns import qn
            from docx.table import Table
            from docx.text.paragraph import Paragraph
        except ImportError:
            raise ValueError("服务端缺少 python-docx")
        doc = Document(io.BytesIO(data))
        parts = []
        for child in doc.element.body.iterchildren():  # 按文档顺序段落+表格
            if child.tag == qn("w:p"):
                t = Paragraph(child, doc).text.strip()
                if t:
                    parts.append(t)
            elif child.tag == qn("w:tbl"):
                for row in Table(child, doc).rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    if any(cells):
                        parts.append(" | ".join(cells))
        if not parts:
            raise ValueError("docx 中没有可提取的文本")
        return "\n".join(parts)

    if ext == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            raise ValueError("服务端缺少 pypdf")
        reader = PdfReader(io.BytesIO(data))
        parts = []
        for i, page in enumerate(reader.pages, 1):
            t = (page.extract_text() or "").strip()
            if t:
                parts.append(f"[第 {i} 页]\n{t}")
        if not parts:
            raise ValueError("PDF 中没有可提取的文本（可能是扫描件，需要 OCR）")
        return "\n\n".join(parts)

    if ext in (".xlsx", ".xlsm"):
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise ValueError("服务端缺少 openpyxl")
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        parts = []
        for ws in wb.worksheets:
            parts.append(f"[工作表 {ws.title}]")
            for row in ws.iter_rows(values_only=True):
                cells = ["" if v is None else str(v) for v in row]
                if any(cells):
                    parts.append(" | ".join(cells).rstrip(" |"))
        if len(parts) == len(wb.worksheets):
            raise ValueError("表格中没有数据")
        return "\n".join(parts)

    if ext in (".doc", ".xls", ".ppt", ".pptx"):
        raise ValueError(f"暂不支持旧版 {ext}，请先另存为 {'.docx' if ext=='.doc' else ext+'x' if ext!='.ppt' else '.pptx'} 或 txt/pdf")

    if ext in (".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp", ".ico"):
        raise ValueError("图片请直接作为图片上传（走视觉识别），不走文本提取")

    # 其余一律按纯文本尝试（txt/md/csv/代码/日志…），utf-8 失败退 gbk
    for enc in ("utf-8", "gbk"):
        try:
            t = data.decode(enc)
            if t.strip():
                return t
            raise ValueError("文件是空的")
        except UnicodeDecodeError:
            continue
    raise ValueError("无法按文本解码，且不是支持的文档格式")


def api_ls(path: str) -> dict:
    """目录浏览：path 为空时列出盘符；否则列出该目录下的子目录。"""
    if not path or not path.strip():
        drives = [f"{d}:\\" for d in "CDEFGHIJ"
                  if os.path.exists(f"{d}:\\")]
        return {"ok": True, "path": "", "dirs": drives, "parent": None}
    try:
        p = os.path.abspath(os.path.expanduser(path.strip().strip('"')))
    except Exception as e:
        return {"ok": False, "error": f"路径无效: {e}"}
    if not os.path.isdir(p):
        return {"ok": False, "error": "目录不存在: " + p}
    try:
        names = os.listdir(p)
    except OSError as e:
        return {"ok": False, "error": f"无法读取目录: {e}"}
    dirs = sorted((n for n in names if os.path.isdir(os.path.join(p, n))
                   and not n.startswith(".")), key=str.lower)
    parent = os.path.dirname(p)
    return {"ok": True, "path": p, "dirs": dirs[:300],
            "parent": None if parent == p else parent}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):  # 安静模式
        pass

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.send_header("Access-Control-Max-Age", "86400")
        self.end_headers()

    def do_GET(self):
        if self.path == "/health":
            self._send({"ok": True, "service": "polystrata-agent", "host": HOST})
        else:
            self._send({"ok": False, "error": "not found"}, 404)

    def do_POST(self):
        if self.path not in POST_ROUTES:
            self._send({"ok": False, "error": "not found"}, 404)
            return
        try:
            n = int(self.headers.get("Content-Length", 0))
            if n > 64 * 1024 * 1024:
                self._send({"ok": False, "error": "文件过大（>64MB）"}, 413)
                return
            data = json.loads(self.rfile.read(n).decode("utf-8"))
            if self.path == "/api/exec":
                command = str(data.get("command", "")).strip()
                if not command:
                    self._send({"ok": False, "error": "command 为空"}, 400)
                    return
                timeout = min(max(int(data.get("timeout", 60)), 1), 600)
                cwd = data.get("cwd") or None
                self._send(run_command(command, timeout, cwd))
            elif self.path == "/api/screen":
                self._send(gui_screen())
            elif self.path == "/api/mouse":
                action = str(data.get("action", "click")).lower()
                try:
                    x, y = int(data.get("x", 0)), int(data.get("y", 0))
                except (TypeError, ValueError):
                    self._send({"ok": False, "error": "x/y 必须是数字（截图像素坐标）"}, 400)
                    return
                x2 = data.get("x2"); y2 = data.get("y2")
                self._send(gui_mouse(action, x, y,
                                     int(x2) if x2 is not None else None,
                                     int(y2) if y2 is not None else None))
            elif self.path == "/api/key":
                self._send(gui_key(str(data.get("keys", "")).strip(),
                                   str(data.get("text", ""))))
            elif self.path == "/api/window":
                self._send(gui_window(str(data.get("action", "list")).lower(),
                                      str(data.get("title", "")).strip()))
            elif self.path == "/api/ls":
                self._send(api_ls(str(data.get("path", ""))))
            else:  # /api/extract
                filename = str(data.get("filename", "file"))
                try:
                    raw = base64.b64decode(data.get("content_b64", ""))
                except Exception:
                    self._send({"ok": False, "error": "content_b64 解码失败"}, 400)
                    return
                if not raw:
                    self._send({"ok": False, "error": "文件内容为空"}, 400)
                    return
                try:
                    self._send({"ok": True, "text": _clip(extract_text(filename, raw), MAX_EXTRACT_CHARS)})
                except ValueError as e:
                    self._send({"ok": False, "error": str(e)})
                except Exception as e:
                    self._send({"ok": False, "error": f"提取失败: {type(e).__name__}: {e}"})
        except Exception as e:  # 兜底，服务不崩
            self._send({"ok": False, "error": f"agent 服务内部错误: {e}"}, 500)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8097)
    ap.add_argument("--host", default=HOST)
    args = ap.parse_args()
    srv = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"PolyStrata 本机控制服务: http://{args.host}:{args.port}  (仅本机可访问, Ctrl+C 停止)")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
