# start World 云端引擎接入说明（DeepSeek V4.1-Flash-1214）

## 背景与结论

`DeepSeek-V4.1-Flash-1214`（2026-12-14 发布，748B 参数，MIT 协议）**无法在本地运行**：

- 官方原始权重约 340GB，最小 GGUF 量化版也要 233GB，官方要求 64GB+ 内存；
- 本机是 RTX 4090 Laptop（16GB 显存，且基本占满），项目按 ≤15GB 内存约束设计；
- start World 的 Gyro-S 引擎是私有 token-id 架构（Qwen3.8 + pack + expert + MTP），与 deepseek41 架构完全不兼容，转 GGUF 也加载不了；
- Hugging Face 当前不可达，只有 ModelScope 能访问。

**可行方案**：让 start World 直接调用云端 DeepSeek API（`deepseek-flash` 即 V4.1-Flash-1214），零本地算力、无需下载权重，界面和工具调用（exec / 浏览器沙盒）全部保留。

## 已交付的适配器框架

| 文件 | 作用 |
|---|---|
| `terminal/serve/cloud_bridge.py` | 云端转发核心模块（零第三方依赖，标准库实现）。默认关闭，无 Key 时不影响任何行为。 |
| `terminal/serve/server.py` | 加了两处最小 hook：请求转发分支 + 启动时的 cloud 初始化。未启用时走原路径。 |
| `terminal/run-cloud-deepseek.bat` | 一键启动脚本（设置环境变量 + mock 引擎，不加载本地模型）。 |
| `terminal/cloud-deepseek.example.json` | 配置示例（不含密钥）。 |
| `.gitignore` | 已排除真实密钥 / 本地 cloud 配置，防止误提交。 |

密钥只从环境变量或配置读取，**不硬编码在代码里**。

## 如何使用

### 第 1 步：申请 API Key

到 `platform.deepseek.com` 注册并充值，创建 API Key（`sk-` 开头）。按量付费，很便宜：缓存命中输入低至 0.02 元/百万 token，未命中 1 元，输出 4 元。

### 第 2 步：设置密钥（二选一）

- **推荐（不落盘）**：在系统环境变量里设置 `DEEPSEEK_API_KEY=sk-你的密钥`。
- 或编辑 `run-cloud-deepseek.bat`，把 `sk-在这里填入你的DeepSeek密钥` 换成真实 Key（注意别提交到 git，已加忽略规则）。

### 第 3 步：启动

双击 `terminal/run-cloud-deepseek.bat`，看到下面这行就说明成功：

```
[strata] 云端引擎已启用：enabled=True status=ON base_url=https://api.deepseek.com/v1 model=deepseek-flash key=sk-***xxxx timeout=300s
```

（Key 会脱敏显示，不会泄露完整密钥。）

### 第 4 步：使用

浏览器打开 `http://localhost:8096`，就是熟悉的 start World 界面，对话会走云端 DeepSeek V4.1-Flash-1214。工具调用、工作模式、浏览器沙盒等全部照常可用。

## 自检（不需要 Key）

```bash
cd terminal
.venv\Scripts\python.exe -m serve.cloud_bridge
```

会打印当前配置状态（脱敏），未启用时给出原因和启用方法。

## 想换其他云端模型 / 其他厂商

`cloud_bridge.py` 走的是 OpenAI 兼容协议，任何提供 OpenAI 兼容端点的服务都能接。改环境变量即可：

```
STARTWORLD_CLOUD_BASE_URL=https://你的服务端点/v1
STARTWORLD_CLOUD_MODEL=模型名
DEEPSEEK_API_KEY=对应服务的密钥
```

或在 run config 的 `cloud` 段里配置（字段含义见 `cloud-deepseek.example.json` 和模块头注释）。

## 安全说明

- 密钥绝不写入代码或日志（日志只显示 `sk-***后四位`）。
- `.gitignore` 已排除 `cloud-deepseek.json`、`*.env`、`*cloud*key*.txt` 等，防止误提交。
- 云端模式仅转发对话请求；exec / 屏幕 / 鼠标等本机控制接口仍走原有的本机放行逻辑，不受影响。
- 未设置 Key / 未启用时，服务行为与改动前完全一致（已实测验证）。
