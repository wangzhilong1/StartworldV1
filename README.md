# startWorld

<p align="center"><b>在个人电脑上运行大模型 · 中文聊天工作台 · 可选云端引擎</b></p>

startWorld 是一个本地大模型工作台。它基于 [PolyStrata](https://github.com/wangzhilong1/StartworldV1)（源自 [Strata](https://github.com/Niko1221/Strata)）的引擎与服务器，在其之上改造出豆包风格的中文聊天界面、工作任务页、电脑控制与文件夹工作区，并支持把对话请求透明转发到云端大模型（DeepSeek V4.1-Flash-1214）。

- 仓库：<https://github.com/wangzhilong1/StartworldV1.git>
- 许可：MIT（见 [LICENSE](LICENSE)）

## 主要功能

### 聊天与工作

页面顶部有「对话 / 工作」两种模式，两套会话互不干扰：

- **对话**：Markdown 渲染、多会话侧边栏、复制 / 重新生成、智能滚动、上下文自动压缩（256K 窗口，用到约 85% 时自动摘要压到约 16K）。
- **工作**：办公任务首页，提供「做 PPT、写文档、分析数据、视觉创作、金融服务、营销推广、专题研究、搭应用」等快捷入口，发送后复用同一套 AI 会话。
- **附件**：图片（视觉识别）、txt / 代码等文本、docx / pdf / xlsx（自动提取文字）。
- **导出**：整段对话可导出为 Word（`.docx`，纯前端生成）或 Markdown。
- **会话保存**：多会话存浏览器 localStorage；并同步落盘到服务端 `terminal/chat-backup.json`（`/api/chat-backup`），换浏览器或清缓存后可恢复。

### 电脑控制与工具

AI 可调用以下工具（在对话中开启「电脑控制」后）：

| 工具 | 作用 | 接口 |
| --- | --- | --- |
| `exec` | 执行 PowerShell 命令 | `/api/exec` |
| `screen` | 查看屏幕截图 | `/api/screen` |
| `mouse` | 鼠标移动 / 点击 / 拖动 | `/api/mouse` |
| `key` | 键盘输入 | `/api/key` |
| `window` | 窗口列表 / 激活 | `/api/window` |
| `ls` | 列出目录 | `/api/ls` |
| `browser` | 浏览器沙盒中运行 js/html 代码块 | 客户端沙盒 iframe |
| `fs_*` | 读写所选工作区文件夹 | 浏览器 File System Access API |

- **工作目录**：默认服务端当前目录，可在「📁 工作目录」面板修改。
- **文件夹工作区**：点「📂 文件夹」选择一个本地文件夹，可递归导入文件；授权后 AI 可通过 `fs_list / fs_read / fs_write / fs_append / fs_mkdir / fs_remove` 或沙盒内 `window.fs.*` 直接读写该文件夹（路径越界 `..` 会被拦截）。
- **专家召唤**：内置 21 个专家提示词（`terminal/serve/web/experts-data.js`），可注入为系统角色，也支持自定义专家。
- **浏览器沙盒**：AI 输出的 js/html 代码块带「▶ 运行」，可在浏览器沙盒中直接执行。

### 监控与诊断

页面标签页：

- **Monitor**：模型状态、GPU / CPU / 内存 / 显存、上下文占用、最近请求、会话缓存、TTRACE 瓶颈分析。
- **TTRACE**：慢 prefill / decode 请求排查。
- **Requests**：API 请求监视器（需开启 `--api-monitor`）。
- **Experts**：专家使用热度（默认隐藏）。
- **About**：模型与引擎信息、本机信息、API 地址、语言与主题设置。

### 引擎

- **本地引擎**：`engine/` 下的 C++/CUDA 引擎，构建产物为 `strata.exe`（Qwen3.8-Flash-Next 系列）和 `strata-poly.exe`（Qwen4 等模型）。
- **云端引擎**：`terminal/serve/cloud_bridge.py` 把对话请求透明转发到 OpenAI 兼容的云端 API，默认关闭；开启后前端、工具协议、电脑控制全部不变。详见 [docs/云端引擎-DeepSeek接入说明.md](docs/云端引擎-DeepSeek接入说明.md)。
- **后端守护**：`terminal/backend_guard.py` 每 5 秒检测 8095 端口，不通则拉起后端；`terminal/启动后端守护.vbs` 可无窗口后台运行（可放进开机启动）。

## 目录结构

```
engine/                 C++/CUDA/HIP/SYCL/Metal 引擎源码与构建
  build/cuda/           本地 CUDA 构建产物（strata.exe、strata-poly.exe）
terminal/               Python 服务端、网页前端、配置与启动脚本
  serve/server.py       主服务：OpenAI/Anthropic 兼容 API + 电脑控制 API + 静态页
  serve/cloud_bridge.py 云端引擎转发适配器
  serve/web/            前端页面与模块（index.html、chat-*.js、app.js、样式等）
  backend_guard.py      8095 后端守护
  strata-*.json         各模型的 run config
  run-*.bat             启动脚本
  .venv/                Python 虚拟环境
docs/                   文档（含中文的云端引擎接入说明）
tools/                  基准测试与工具脚本
skills/                 技能目录
```

## 快速开始

### 环境要求

- Windows（本仓库当前配置面向 Windows；Linux / macOS 的原始支持见 `docs/`）
- NVIDIA GeForce RTX 4090 Laptop GPU（16 GB 显存，16376 MiB，驱动 621.24）；当前构建为 CUDA 12.8、`sm_89`
- Python 3.10+（当前 `.venv` 为 3.12）
- 已装好的 Python 依赖见 `terminal/requirements.txt`（numpy、jinja2、regex、pyyaml、tqdm、requests、pillow、psutil 等）
- 模型数据默认位于 `D:\Strata\PolyStrata-data`（packs、models、mtp）

> 说明：`terminal/strata-*.json` 和 `terminal/run-*.bat` 里的路径目前仍指向旧目录 `D:\Strata\polystrata\...`。如果本机目录不同，请把 `exe`、`args`、`cwd`、`log`、`lib_dirs` 和 bat 里的路径改成实际位置。

### 当前部署（8095 已运行）

本机已在 8095 端口部署并运行：

- **服务**：`serve\server.py --engine strata --config terminal\strata-gyro-gyro-s.json --host 0.0.0.0 --port 8095`
- **模型**：`qwen3.8-flash-next-gyro-gyro-s`（Qwen3.8-Flash-Next Gyro-S，TQ1_0 量化，262144 上下文，支持图片）
- **引擎**：`strata.exe`（`--kv int8`、`--vision`、`--draft dflash2`、`--spec 6`）
- **守护**：`terminal/backend_guard.py` 后台运行，每 5 秒检测 8095，不通时自动拉起
- **访问**：<http://127.0.0.1:8095>，健康检查 `GET /health`（返回 `"model": "qwen3.8-flash-next-gyro-gyro-s"`、`"loaded": true`）

> 注意：当前服务监听 `0.0.0.0:8095` 且未设置 `--api-key`，局域网内其他设备也能访问；不需要时请改为 `--host 127.0.0.1`，或加 `--api-key <密钥>`。

### 当前显卡实测性能（RTX 4090 Laptop 16 GB）

测试环境：NVIDIA GeForce RTX 4090 Laptop GPU，16 GB 显存，驱动 621.24，Windows，CUDA 12.8，`sm_89` 构建。
数值来自本机引擎日志 `terminal/strata-*.log` 中 `prompt ... read ... / generated ...` 记录的中位数与范围，随上下文长度、prompt 复用与负载波动。

| 模型 / 配置 | 生成速度（tok/s）中位数（范围） | 读提示速度（tok/s）中位数（范围） | 日志样本数 |
| --- | ---: | ---: | ---: |
| **Qwen3.8-Flash-Next Gyro-S**（当前 8095 部署） | **58.0**（6.7–156.2） | **279**（2–2,958） | 2,420 |
| Qwen3.8-Flash-Next Gyro-S（旧配置 `strata-qwen3.8-gyro-s`） | 50.4（7.6–124.8） | 306（4–2,618） | 2,267 |
| Qwen4-35B-A3B UD-IQ2_XS | 226.9（0–452.8） | 362（0–2,285） | 583 |
| Qwen4-35B-A3B UD-Q3_K_XL | 115.8（15.4–436.7） | 122（13–2,228） | 398 |
| Qwen4-35B-A3B UD-Q4_K_XL | 83.1（45.8–392.3） | 117（31–1,282） | 29 |

累计统计（`terminal/token-ledger.json`）：1,009 次请求，prompt 25.2M tokens（其中复用 21.6M），输出 538K tokens，平均生成 51.8 tok/s，投机解码接受率 66.4%（320,266 / 482,323）。

### 启动本地引擎

以默认的 Qwen3.8-Flash-Next Gyro-S 配置为例（端口 8095）：

```bat
cd /d "D:\Strata\start World"
terminal\.venv\Scripts\python.exe terminal\serve\server.py ^
  --engine strata ^
  --config terminal\strata-gyro-gyro-s.json ^
  --port 8095
```

Qwen4-35B-A3B 的配置有 `strata-qwen4-ud-iq2_xs.json`、`strata-qwen4-ud-q3_k_xl.json`、`strata-qwen4-ud-q4_k_xl.json`（262144 上下文，`--basinkv`），端口 8096：

```bat
terminal\.venv\Scripts\python.exe terminal\serve\server.py ^
  --engine strata ^
  --config terminal\strata-qwen4-ud-iq2_xs.json ^
  --port 8096
```

启动后浏览器打开 <http://127.0.0.1:8095>（或你指定的端口）。

### 启动云端引擎（DeepSeek）

1. 到 platform.deepseek.com 申请 API Key。
2. 设置环境变量 `DEEPSEEK_API_KEY=sk-...`（推荐，不落盘）。
3. 启用云端：

```bat
set STARTWORLD_CLOUD_ENABLED=1
set STARTWORLD_CLOUD_BASE_URL=https://api.deepseek.com/v1
set STARTWORLD_CLOUD_MODEL=deepseek-flash
terminal\.venv\Scripts\python.exe terminal\serve\server.py --engine mock --config terminal\strata-gyro-gyro-s.json --port 8096
```

也可以在 run config 里加 `"cloud"` 段（字段见 `terminal/cloud-deepseek.example.json`）。未启用或没有 Key 时，服务行为与本地模式完全一致。

自检（不需要 Key）：

```bat
cd terminal
.venv\Scripts\python.exe -m serve.cloud_bridge
```

### 自编译引擎（可选）

需要 Visual Studio 2022 C++ 工具链、CUDA Toolkit 12.8、CMake、Ninja。在加载了 `vcvars64.bat` 的终端里：

```bat
cd /d "D:\Strata\start World\engine"
cmake -G Ninja -B build\cuda -DCMAKE_BUILD_TYPE=Release ^
  -DSTRATA_ENABLE_CUDA=ON -DSTRATA_BUILD_TESTS=ON -DCMAKE_CUDA_ARCHITECTURES=89
cmake --build build\cuda --target strata strata-poly -j
```

> 注意：本机 VS 自带的 CUDA 13.3 BuildCustomizations 与 CUDA 12.8 toolkit 不兼容，请使用 Ninja 生成器（在 `vcvars64.bat` 环境里运行），不要用 Visual Studio 生成器。

产物：`engine\build\cuda\strata.exe`、`engine\build\cuda\strata-poly.exe`。

## 配置说明

- **run config**：`terminal/strata-<model>.json`，包含 `exe`（引擎路径）、`args`（引擎参数）、`cwd`、`tokenizer`、`model_name`、`log`、`lib_dirs`，以及可选的 `cloud` 段。
- **端口**：`server.py` 默认 `--port 8095`；`--host` 默认 `127.0.0.1`（仅本机）。对局域网开放时请务必加 `--api-key <密钥>`。
- **云端环境变量**：`STARTWORLD_CLOUD_ENABLED`、`STARTWORLD_CLOUD_BASE_URL`、`STARTWORLD_CLOUD_MODEL`、`STARTWORLD_CLOUD_TIMEOUT`、`DEEPSEEK_API_KEY`（或 `cloud.api_key_env` 指定的变量）。
- **token 账本**：`terminal/token-ledger.json`（自部署起累计）。

## API

默认地址 `http://127.0.0.1:8095`：

- OpenAI 兼容：`POST /v1/chat/completions`（流式 / 非流式）
- Anthropic 兼容：`POST /v1/messages`
- OpenAI Responses：`POST /v1/responses`
- 模型列表：`GET /v1/models`、`GET /api/models`
- 健康检查：`GET /health`、`GET /api/health`
- 电脑控制：`POST /api/exec`、`/api/screen`、`/api/mouse`、`/api/key`、`/api/window`、`/api/ls`、`/api/extract`
- 聊天记录备份：`GET/POST /api/chat-backup`

任何 OpenAI 兼容客户端把 base URL 设为 `http://127.0.0.1:8095/v1` 即可使用；未设置 `--api-key` 时 API key 可随便填。

## 文档

- [docs/云端引擎-DeepSeek接入说明.md](docs/云端引擎-DeepSeek接入说明.md)：云端转发原理、启用步骤、安全说明
- [docs/INSTALL.md](docs/INSTALL.md)：安装、数据位置与所有选项
- [docs/DETAILS.md](docs/DETAILS.md)：引擎原理、API 与设置
- [docs/BACKENDS.md](docs/BACKENDS.md)：各后端与模型支持
- [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)：常见问题
- [AGENTS.md](AGENTS.md)：给开发者的工程约定

## 安全说明

- 电脑控制接口（`exec` / `screen` / `mouse` / `key` / `window` / `ls`）只放行本机来源，或同源（Origin 与 Host 一致）的聊天页请求；第三方网页无法调用。
- `exec` 会在本机执行命令，请只让可信的人访问你的服务，并对局域网/公网暴露时设置 `--api-key`。
- 云端 API Key 只从环境变量或 run config 读取，日志与启动信息中脱敏显示（`sk-***后四位`）；`.gitignore` 已排除本地云端配置与密钥文件。
- 文件夹工作区只操作你明确授权的文件夹，路径中的 `..` 越界会被拒绝。

## 致谢与许可

startWorld 基于 PolyStrata（作者 VecSzn）与 [Strata](https://github.com/Niko1221/Strata)（作者 Niko1221），并使用了 [llama.cpp / ggml](https://github.com/ggml-org/llama.cpp) 的部分代码。完整致谢见 [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md#credits)。

本项目以 [MIT 许可证](LICENSE)开源；少数第三方部分和各个模型有各自的许可证（见 [docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md#license)）。
