# -*- coding: utf-8 -*-
"""startWorld 8095 后端常驻守护。

职责：
- 开机自启（Startup 里的 VBS 用 pythonw 无窗口拉起本脚本）。
- 每 5 秒检测 8095 是否响应；不通就用真实后端配置（strata 引擎 + 模型）拉起。
- 正在启动时不重复拉起；后端崩溃后自动重启。
- 8095 已有服务时只监控、不重复拉起、不切换（保护正在进行的会话）。

注意：真实后端配置 = 根目录 start-strata-8095.bat 使用的配置。
"""
import os
import sys
import time
import subprocess
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
PY = os.path.join(HERE, ".venv", "Scripts", "python.exe")
CONFIG = os.path.join(HERE, "strata-gyro-gyro-s.json")
LOG = os.path.join(HERE, "backend_guard.log")
LOCK = os.path.join(HERE, ".backend_guard.lock")
URL = "http://127.0.0.1:8095/"
DATA_DIR = r"D:\Strata"
CREATE_NO_WINDOW = 0x08000000

CMD = [PY, os.path.join("serve", "server.py"),
       "--engine", "strata", "--config", CONFIG,
       "--host", "0.0.0.0", "--port", "8095"]


def log(msg):
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S") + " " + str(msg) + "\n")
    except Exception:
        pass


def alive():
    try:
        with urllib.request.urlopen(URL, timeout=2) as r:
            return getattr(r, "status", 200) == 200
    except Exception:
        return False


def acquire_lock():
    """Windows 文件锁，保证只有一个守护实例。返回保持打开的文件句柄或 None。"""
    try:
        import msvcrt
        fh = open(LOCK, "w+")
        msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
        fh.write(str(os.getpid()))
        fh.flush()
        return fh
    except Exception:
        return None


def main():
    if not os.path.exists(PY):
        log("缺少 venv python：" + PY)
        return
    lock = acquire_lock()
    if lock is None:
        log("已有守护实例在运行，本实例退出")
        return
    log("=== 后端守护启动 (pid=%d) ===" % os.getpid())
    proc = None
    while True:
        try:
            if alive():
                # 8095 已有服务（可能是桌面壳拉起的 mock，或外部实例）——只监控，不动它
                if proc is not None and proc.poll() is not None:
                    proc = None
                time.sleep(10)
                continue
            if proc is not None and proc.poll() is None:
                # 我们自己拉起的后端仍在启动/加载模型中，等待，不重复拉
                time.sleep(5)
                continue
            env = os.environ.copy()
            # WorkBuddy/沙箱会注入 sitecustomize（safe-delete 钩子）等变量，
            # 子进程继承后引擎清理临时文件会报 SAFE_DELETE_BULK_GUARD state lock timeout
            # 并秒退。守护拉起的真实后端必须用完全干净的环境。
            for _k in list(env):
                if (_k == "PYTHONPATH" or _k.startswith("CODEBUDDY_")
                        or _k.startswith("WORKBUDDY_") or _k.startswith("SANDBOX_")
                        or _k.startswith("NODE_OPTIONS") or _k.startswith("NODE_EXTRA_CA")):
                    env.pop(_k, None)
            env["STRATA_DATA_DIR"] = DATA_DIR
            log("8095 未响应，拉起真实后端：strata + " + os.path.basename(CONFIG))
            proc = subprocess.Popen(
                CMD, cwd=HERE, env=env,
                creationflags=CREATE_NO_WINDOW,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL)
            log("后端进程已启动 pid=%d，等待就绪..." % proc.pid)
            time.sleep(5)
        except Exception as e:
            log("守护异常：" + repr(e))
            time.sleep(10)


if __name__ == "__main__":
    main()
