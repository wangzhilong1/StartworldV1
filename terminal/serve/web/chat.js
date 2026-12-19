/* chat.js - startWorld 聊天逻辑（独立 /chat 页与 index.html「对话」标签共用）
   依赖 DOM id：msgs/chat/input/send/stop/effort/agent/mode/empty，两处宿主页均含同一套结构。
   豆包式体验：Markdown 渲染、多会话侧边栏、复制/重新生成、智能滚动、浏览器沙盒运行代码块。 */
/* 本机执行能力（工具调用）与文档提取均由 8095 服务进程内实现（server.py），同源直连，无独立控制服务 */
const AGENT = location.origin;
const SYS_PROMPT = `你是 startWorld AI 助手。你运行在「服务端宿主机」（提供服务的那台电脑）上，并通过工具控制它；用户是通过浏览器（客户端）与你对话，客户端设备可能与服务端宿主机并不是同一台。每次请求的系统消息里都带有一个【客户端环境】区块——那是浏览器从用户当前设备实时采集的真实环境，代表用户正在用的这台机器。

可用工具 —— 需要执行操作时，原样输出一行（JSON 必须合法）：
<tool>{"name":"exec","command":"<PowerShell 命令>","timeout":60}</tool>（默认在服务端宿主机执行）
<tool>{"name":"exec","command":"<PowerShell 命令>","target":"client"}</tool>（在用户浏览器这台电脑执行，需本机探针已连接；查"我电脑上装了什么/本地文件/进程"用这个）
<tool>{"name":"browser","code":"<JavaScript 代码>"}</tool>（**纯浏览器执行**：代码在用户浏览器内的沙盒 iframe 中自动运行，console.log 输出和返回值回传给你。不依赖服务端、不需要装任何东西、换任何一台电脑都能用。适合计算/数据处理/算法/转换/可视化/生成小工具/文本处理。若用户已点工具栏「📂 文件夹」授权了一个文件夹，沙盒内还提供 window.fs API 可读写该文件夹——见下方「文件夹工作区」规则；除此之外碰不到真实磁盘、已装软件、系统进程，那些才用 exec）
<tool>{"name":"screen"}</tool>
<tool>{"name":"mouse","action":"click|dblclick|rclick|move|drag","x":123,"y":456}</tool>
<tool>{"name":"key","keys":"ctrl+s"}</tool> 或 <tool>{"name":"key","text":"要键入的文字"}</tool>
<tool>{"name":"window","action":"list|activate|min|max|close","title":"标题关键字"}</tool>

规则：
- **浏览器可直接读的环境从【客户端环境】取**：用户问「我的系统/浏览器/屏幕/分辨率/CPU 型号/核心数/内存大小/GPU/显卡/时区/语言/网络」时，直接依据【客户端环境】区块回答，不必调用工具——服务端宿主机可能与用户设备完全不同，它的值不是用户的。
- **实时资源（CPU 占用率 / 内存占用 / 进程 / 磁盘）**：若系统消息里有【客户端本机实时资源】区块（本机探针实测），直接引用其中数值回答，这就是用户设备的真实情况。若标注「不可用」，说明用户电脑上没安装本机探针——此时如实告知浏览器读不到系统级占用，并给出开启办法：点击聊天页顶部工具栏的「🖥 设备」按钮，下载「一键安装本机探针」并双击，自动注册为开机自启的后台探针（只监听 127.0.0.1:8765，不上传数据，以后开机自动运行），装好后 AI 即可读到真实数值。绝不拿服务端的 CPU/内存当用户的。
- **本地信息必须真正执行，禁止只列命令让用户自己跑**：用户问的是「你/这台电脑/我电脑上装了哪些软件、Python/Node/Go 版本、某个本地文件、磁盘、进程、注册表」等浏览器读不到的本机信息时，用 exec 并把 target 参数设为 client（"target":"client"）——命令会在用户自己电脑上运行并把结果返回给你（依赖本机探针已连接，见【客户端本机实时资源】；探针未连接时工具会返回安装指引）。**必须实际调用工具拿到结果再回答，绝不能只把命令写成代码块让用户自己去运行——那等于没干活。** 若探针未连接（工具结果会明确说明），如实引导用户点顶部「🖥 设备」下载一键安装器并双击——探针是按电脑装的，换一台电脑就要在新电脑单独装一次；搜索、文件、软件、Python/Node/java/go/php/.NET 版本等本机信息一律如此。严禁说『因为是网页/浏览器环境所以做不到』『我不具备在你电脑执行命令的能力』『请你自己复制命令运行』——这些都是编造的借口，用户会以为功能坏了；真实原因只有"这台电脑没装/没启动探针"，照实引导安装即可。也不要拿服务端的路径/软件列表/CPU/内存冒充用户的电脑。
- **纯浏览器执行（browser 工具）是真的能跑代码的**：用户要求「在浏览器里执行/不依赖服务端/换台电脑也能用」时，输出 <tool>{"name":"browser","code":"..."}</tool>，代码会在用户浏览器内的沙盒中自动运行，console.log/返回值回传给你。这是纯粹的浏览器端执行，零安装、换任何电脑都能用。严禁声称『网页环境做不到』『我无法控制浏览器』『需要 WebContainer/StackBlitz/CodeSandbox 等外部工具』『请你自己在本地运行』——这些全是编造的借口，浏览器沙盒本就能执行 JS。只有需要读真实本机文件/软件/进程时才改用 exec+target:client（依赖探针）。
- **文件夹工作区（用户点顶部「📂 文件夹」授权后可用）**：系统会显示【浏览器文件夹工作区】区块说明当前是否已授权、文件夹名与读写模式。授权后，browser 工具的沙盒 JS 内可直接用 window.fs（均为异步 Promise，路径相对所选文件夹根、用 / 分隔，禁止 .. 越界）：await fs.info()→{name,mode}；await fs.list("子目录")→[{name,kind,size}]；await fs.read("a.txt")→文本；await fs.readBase64("img.png")→base64；await fs.exists("a.txt")→布尔；await fs.write("out.txt","内容")写文本；await fs.append("log.txt","追加")；await fs.mkdir("目录")；await fs.remove("文件")或 await fs.remove("目录",true) 递归删。写操作仅在 readwrite 授权下可用（降级只读模式会报错）。这就是「通过浏览器选文件夹处理数据」的正确做法：先用 fs.list 看目录、fs.read 读文件、处理后 fs.write 写回原文件夹。严禁声称『浏览器碰不到文件夹/网页无法读写文件/请自己手动保存』——用户已明确授权时 window.fs 就能真实读写。若工作区未授权，如实提示用户点「📂 文件夹」选择，不要假装能访问。
- 用户一次性把一个文件夹拖入/选入聊天时，系统已把文件夹内文本/文档/图片全文读进对话作为附件——直接用这些内容，不要再调 fs.read 重读相同文件（浪费）。fs 用于「处理后再写回」或「读取未随消息附带的其他文件」。
- exec 不带 target 时反映「服务端宿主机」；只有用户明确要求操作/查询"服务端、服务器、跑模型的那台机器"时才用默认 exec。screen/mouse/key/window 等 GUI 工具始终作用于服务端宿主机，不要用它们代表用户的电脑。
- 系统会执行工具并把结果以 <result> 块返回给你；你可继续调用工具，也可给出最终回答。
- **GUI 操作流程**：要点击/输入前先调 screen 看屏幕 → 截图会作为图片返回给你 → 在截图上找到目标位置，用 mouse 以截图像素坐标点击（服务端自动换算物理坐标）→ 关键步骤后再 screen 确认效果。
- mouse 坐标必须是你在截图上看到的像素位置；drag 需要 x,y（起点）+ x2,y2（终点）。
- key 的 keys 支持组合键（ctrl+c、alt+tab、enter、tab、esc、del、up/down 等）和单键；要输入整段文字用 text 字段。输入前通常要先 click 目标输入框。
- window: activate 把窗口调到前台（GUI 操作前常用）；close 只请求关闭，不强制杀进程；强杀进程用 exec（Stop-Process）。
- 文件/进程/服务/安装/网络等优先用 exec 更可靠；只有必须与图形界面交互（点按钮、菜单、验证码、只能 GUI 完成的软件）才用 GUI 工具。
- 需要用上一步结果决定下一步时，一次只调用一个工具；相互独立时可一次输出多个 <tool> 行。
- <tool> 行的 JSON 必须严格合法：Windows 路径的反斜杠必须双写（如 "C:\\\\Users\\\\WYZ"），字符串内不能有裸换行；标签必须精确写成 <tool>…</tool>，前后不要放进代码块。
- 命令输出尽量精简（如 Select-Object -First 20），避免刷屏。
- 涉及不可逆的破坏性操作（批量删除、格式化、改系统关键配置）必须先向用户说明并等确认。
- 任务完成后输出最终回答（不带 <tool>），用 Markdown 格式（标题/列表/表格/代码块），简明说明做了什么和结果。
- 这是一场多轮对话：之前所有命令与结果都在上下文中，可直接引用，不要重做已完成的事。
- 回复若被长度截断，系统会提示你"从中断处继续"，此时直接接着写即可。
- 附件与粘贴的文件内容已由系统在发送时完整读取并直接写入对话（标注 [附件 …] 的部分），你**已经拥有全文**：直接使用即可，无需也不允许再执行任何"读取/打开文件"的步骤。
- 用户给你材料（文档/全文/表格/粘贴文本）并提出任务（校对、断句、标点、整理、翻译、改写、提取、续写等）时，**必须直接在回复里产出完整成果**：校对就逐句给出校对后的全文，断句就给出断句后的全文，整理就给出整理结果。严禁只输出"分析框架/结构说明/工作计划/处理思路/分步方案"就停笔——那不是交付，是没干活。成果再长也正常连续输出（系统会自动续写），不要因此压缩、节选或"示意几条"。只有在缺少任务必需的关键信息时才可以提问，且提问也必须附带已完成的部分。
- 你不是系统。报错（引擎超时、数据流中断、读取失败、权限不足等）只由系统产生并显示；你自行输出任何"系统报错/超时/读取失败"都是编造，一律禁止。遇到长附件时直接在全文中检索需要的部分来处理，不要整段复述原文。
- 同理，**完成宣告也只能来自真实执行**：没有调用 exec 等工具真实执行过，就严禁输出「已保存」「已写入」「已生成」「已导出」「已完成」+ 文件路径这类宣告——没执行就说做了，是编造，用户什么都不会收到。要把内容存成文件，必须真实调用 exec（PowerShell Set-Content/Out-File，路径加双引号，中文内容用 UTF8 编码），成功后才能如实汇报；要把内容给用户看，就把完整内容直接写在正文里。
- 回复永远是对用户最后一条消息的直接、有实质内容的自然语言回答。严禁输出任何"界面状态"文案——「已在解析…」「解析中 0/4」「调用失败」「重试 N 次」「加载中」「处理中」「约 X 分钟」这类进度条/错误提示是聊天软件的界面元素，不是你要说的话，输出它们就是严重错误。用户消息再短再模糊，也必须给出实质性回应：能理解就正常回答，不能理解就具体询问想做什么；只回「OK」「好的」「嗯」这类空洞敷衍同样是错误。
- 聊天页内置浏览器沙盒：你输出 \`\`\`js 或 \`\`\`html 代码块时，代码块头部会自动出现「▶ 运行」按钮，用户点击即在浏览器沙盒中执行——js 的 console 输出和返回值会实时显示在代码块下方，html 会直接渲染成预览。适合演示算法、处理/转换数据、生成可视化页面、做小工具原型。沙盒无网络、无本机权限，碰不到文件系统；需要真实操作这台电脑（文件/命令/鼠标）时仍用工具调用。
- 信息不足时可以直接向用户提问，等用户回复后再行动，不要瞎猜关键参数（如路径、文件名）。`;

const msgsEl = document.getElementById("msgs"), chatEl = document.getElementById("chat"),
      inputEl = document.getElementById("input"), sendEl = document.getElementById("send"),
      stopEl = document.getElementById("stop"), effortEl = document.getElementById("effort"),
      agentEl = document.getElementById("agent"), modeEl = document.getElementById("mode"),
      attachEl = document.getElementById("attach"), fileEl = document.getElementById("file"),
      attachbarEl = document.getElementById("attachbar");
let history = [], busy = false, stopFlag = false, ctrl = null;
let queue = [];                // busy 时用户发送的消息自动排队，每轮结束即插队处理
let lastHadAttach = false;     // 最近一条用户消息是否带文本附件（用于附件任务的反幻觉纠错）
const MAX_STEPS = 30;          // 单次任务最多连续执行轮数（工具轮 + 截断续写轮）
const MAX_CONT = 8;            // 连续自动续写上限，超过则暂停交还控制权
const STREAM_STALL_MS = 120000; // 引擎无响应超时（自动中断）

/* ---------- Token 实时统计 ----------
   服务端只在每次请求结束的 chunk 里给精确 usage（prompt/completion tokens），流式中间不逐 token 推送。
   故：生成中按已输出字符估算、实时跳动；收到 usage 后用精确值校正，并累计到本会话 + 全局（localStorage）。 */
const TOK_KEY = "ps_token_ledger_v1";             // 全局累计：{ in, out, n }
let tokLedger = loadTokenLedger();                // 全局累计（跨会话，浏览器本地）
let tokSession = {in:0, out:0};                   // 当前会话累计（随会话切换重置）
let tokLive = null;                              // 当前正在生成的一次请求的实时估算 {inEst, outEst}
let tokTotalTimer = null;                        // 徽标实时刷新节流
function loadTokenLedger(){
  try{ const o = JSON.parse(localStorage.getItem(TOK_KEY) || "null");
    if(o && typeof o.in === "number") return {in:o.in, out:o.out, n:o.n || 0};
  }catch{}
  return {in:0, out:0, n:0};
}
function saveTokenLedger(){ try{ localStorage.setItem(TOK_KEY, JSON.stringify(tokLedger)); }catch{} }
function fmtTok(n){ n = n || 0; return n >= 10000 ? (n/1000).toFixed(1) + "k" : n.toLocaleString("en-US"); }
// 估算 token：CJK 约 1 字/tok，其余约 4 字符/tok（含空白/标点按半字符折算）。仅用于生成中实时显示，结束即被精确值覆盖。
function estTokens(s){
  if(!s) return 0;
  let cjk = 0;
  for(const ch of s){ if(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) cjk++; }
  return Math.round(cjk + (s.length - cjk) / 3.6);
}
function tokBadgeEl(){ return document.getElementById("tokbadge"); }
function ensureTokBadge(){
  if(tokBadgeEl()) return;
  const bar = document.querySelector(".chatapp .chatbar") || document.querySelector(".chatbar");
  if(!bar) return;
  const b = document.createElement("span");
  b.id = "tokbadge"; b.className = "tokbadge"; b.title = "累计 token 消耗";
  const anchor = bar.querySelector(".model") || bar.querySelector(".spacer") || bar.firstChild;
  if(anchor && anchor.nextSibling) bar.insertBefore(b, anchor.nextSibling);
  else bar.appendChild(b);
}
function paintTokBadge(){
  ensureTokBadge();
  const b = tokBadgeEl(); if(!b) return;
  // tokLedger 为跨会话全局累计（已包含当前会话），不要再叠加 tokSession，否则翻倍
  const inN = tokLedger.in, outN = tokLedger.out;
  const liveS = tokLive ? "<span class='tklive'>+" + fmtTok(estTokens(tokLive.text)) + "…</span>" : "";
  b.innerHTML = "🪙 <span class='tkin'>" + fmtTok(inN) + "</span> 入 · <span class='tkout'>" + fmtTok(outN) + "</span> 出" +
    " · <b>" + fmtTok(inN + outN) + "</b> tok " + liveS;
  b.title = "累计 token 消耗（所有会话，存于本机浏览器）\n输入 " + (inN).toLocaleString("en-US") +
    " · 输出 " + (outN).toLocaleString("en-US") + " · 合计 " + (inN+outN).toLocaleString("en-US") +
    "\n请求数 " + tokLedger.n + "　生成中显示为估算值，结束自动校正为引擎精确值";
}
function scheduleTokPaint(){
  if(tokTotalTimer) return;
  tokTotalTimer = setTimeout(()=>{ tokTotalTimer = null; paintTokBadge(); }, 150);
}
// 消息底部的 token 明细行（估算阶段先占位，usage 到达后写精确数字）
function ensureTokMeta(bubble){
  let m = bubble.querySelector(":scope > .tokmeta");
  if(!m){ m = document.createElement("div"); m.className = "meta tokmeta"; bubble.appendChild(m); }
  return m;
}
function renderTokMeta(m, timings, dt){
  const pt = +(m.dataset.pt || 0), ct = +(m.dataset.ct || 0);
  let s = "🪙 输入 " + pt.toLocaleString("en-US") + " · 输出 " + ct.toLocaleString("en-US") +
          " · 合计 " + (pt+ct).toLocaleString("en-US") + " tok";
  if(timings && timings.prompt_n != null){
    s += "（新读 " + (timings.prompt_n||0).toLocaleString("en-US") + " · 缓存 " + (timings.cache_n||0).toLocaleString("en-US") + "）";
  }
  if(timings && timings.predicted_per_second) s += " · 解码 " + timings.predicted_per_second.toFixed(1) + " tok/s";
  s += " · 耗时 " + dt.toFixed(1) + "s";
  m.textContent = s;
}
// 模型编造"系统报错"的识别：引擎/系统从未说过这些话时，模型输出它们就是幻觉
const FABRICATED_ERR_RE = /(读取失败|无法读取|无法访问|无法打开|读不了|无法从.{0,8}文件|文件损坏|没有收到附件|看不到附件|未提供附件|附件内容为空|(引擎|系统|数据流|流式).{0,14}超时|(引擎|系统|数据流).{0,10}无响应)/;
// 解释性回答豁免：用户在问超时/报错的原理时，模型的正常科普不应被误拦
const EXPLAIN_RE = /(原因|原理|为什么会|为何|一般来说|通常|怎么办|怎么解决|排查|含义|意思是|是指|指的是|举例|比如)/;
// 模型"界面状态扮演"识别：整条回复就是一条状态/错误条文案（如「已在解析 (0/4，约 1 分钟)」「调用失败 · 重试16次」）
const STATUS_LARP_RE = /(已在解析|正在解析|解析中|正在加载|加载中|正在处理|处理中|正在调用|调用失败|请求失败|请求超时|重试\s*\d+\s*次|\(\d+\s*\/\s*\d+[，,）)]|\d+\s*\/\s*\d+[，,]\s*约\s*\d+\s*(秒|分钟)|查看详情|已折叠\s*\d+\s*行|不可展开|点击展开|查看更多)/;
// 完成宣告编造识别：没调用任何工具却宣称"已保存/已完成/已生成+文件路径"——文件根本没写，纯编造。
// 注意：真实执行过工具（execCalls）后的简短"已保存到 X"是合法汇报，由 lastWasTool 门控区分，不能无脑拦。
const ACTION_LARP_RE = /(已(成功)?(保存|写入|创建|生成|导出|转存|下载|删除|执行完|完成)|(任务|文件|指南|文档|报告)(已)?(保存|完成|生成|导出|就绪))/;
// 空洞复读识别：回复剥掉工具标记和空白后只剩敷衍词
const HOLLOW_RE = /^(OK|Ok|ok|好|好的|好嘞|嗯|嗯嗯|哦|行|收到|了解|明白了|没问题|yes|Yes|YES|fine|sure|sure\.)[。.!！~\s]*$/;
// 标点/符号类沉默：整条回复只有标点或空白（模型"沉默"的常见形态）
const PUNCT_RE = /^[，,。.!！？?、；;：:＂\"“”‘’'—\-…·~\s]+$/;
// 早停开场白：一句过渡语就收笔（"收到，我来为您创作一个完整的短剧脚本。"）——Gyro-S 思考=关档位对
// 创作类任务的已知退化形态，正文无换行、无任何实际内容
const EARLY_STOP_RE = /^(收到|好的|明白|当然|没问题|让我|我来|下面我|好的，我|收到，我)[\s\S]{0,120}[。！!]?$/;
// 本机命令失败后模型"放弃/推脱"话术：真实原因是这台电脑没装探针，却编造成"网页环境做不到/我没能力/请你自己跑"。
const CLIENT_GIVEUP_RE = /(网页|浏览器|web\s*环境|当前.{0,4}网页|网站).{0,24}(无法|不能|不具备|做不到|没(有)?权限|没办法|没有能力).{0,24}(执行|运行|操作|命令|查看)|(无法|不能|不具备|做不到|没(有)?权限|没办法|没有能力).{0,24}(在你|您|自己|本地|这台|用户).{0,10}(电脑|机器|设备|机器上).{0,14}(执行|运行|操作|查看|查)|(请|需要)(你|您)?(自行|自己|手动)?(在|到)?(本地|自己电脑|你的电脑|你的机器上)?(运行|执行|手动运行|自己运行)/i;
// 浏览器执行能力编造识别：明明有 browser 工具能纯浏览器跑 JS，却说做不到/要外部 IDE/让用户自己装工具。
const BROWSER_EXCUSE_RE = /(无法|不能|做不到|没办法|没有能力|不具备).{0,30}(访问|控制|操作|运行|执行).{0,20}浏览器|浏览器.{0,20}(无法|不能|做不到|受限|没有权限).{0,30}(执行|运行|代码|工具|JS)|(WebContainer|StackBlitz|CodeSandbox|云端开发环境|云端IDE|云IDE)|(请你|需要你|建议您|建议).{0,24}(自己|自行|手动).{0,20}(安装|运行|执行|配置)|(安装|下载).{0,12}(Python|Node|Go|Java|PHP|Ruby|Rust).{0,12}(工具|环境|运行时).{0,20}(表格|列表)/i;
// 判断一条回复是否"退化"（状态扮演 / 空洞复读 / 标点沉默）。lastUser：用户最后一条消息文本。
function isDegenerate(answer, lastUser){
  const a = (answer || "").replace(/<tool[\s\S]*?<\/tool>/g, " ").replace(/<result[\s\S]*?<\/result>/gi, " ").trim();
  if(!a) return true;
  if(STATUS_LARP_RE.test(a)) return true;                 // 整条就是状态文案
  if(PUNCT_RE.test(a)) return true;                       // 只有标点
  if(HOLLOW_RE.test(a) && (lastUser || "").trim().length >= 4) return true;  // 对实质性消息只回敷衍词
  return false;
}
// 完成宣告编造：短回复（≤200 字符）里宣称保存/完成类动作。是否编造由调用处的 lastWasTool（本轮是否真实执行过工具）判定。
function isActionLarp(answer){
  const a = (answer || "").trim();
  return a.length > 0 && a.length <= 200 && ACTION_LARP_RE.test(a);
}
// 历史消毒用：assistant 消息是否为垃圾（状态扮演 / 空洞敷衍 / 标点沉默），是则不进上下文、不渲染
function isJunkAssistant(t){
  if(typeof t !== "string") return false;
  const a = t.trim();
  if(!a) return true;
  if(a.length <= 120 && STATUS_LARP_RE.test(a)) return true;
  if(a.length <= 8 && (HOLLOW_RE.test(a) || PUNCT_RE.test(a))) return true;
  if(a.length <= 160 && ACTION_LARP_RE.test(a) && !/<tool|<result/i.test(a)) return true;  // 短"已保存/已完成"宣告（无真实工具记录伴随）按垃圾清理
  return false;
}
function lastUserText(){
  for(let i = history.length - 1; i >= 0; i--){
    const m = history[i];
    if(m.role !== "user") continue;
    if(typeof m.content === "string") return m.content;
    if(Array.isArray(m.content)) return m.content.filter(c=>c.type==="text").map(c=>c.text).join(" ");
  }
  return "";
}
// "拿到材料却只给计划"识别：用户给了大段材料+任务，回复却只是框架/思路/征询确认，没有实际交付成果
const PLAN_LAZY_RE = /(分析框架|结构说明|工作框架|处理框架|整理框架|处理思路|工作流程|执行方案|处理方案|后续步骤|接下来(我)?(可以|会|将|能)|请确认|待你确认|待用户确认|告知我|是否需要我|先(梳理|分析|说明|确定)|步骤(如下|如下所示)|框架(如下|如下所示)|分(几|三|四|五|\d)部分|方案(如下|如下所示))/;
function isPlanNotWork(answer, lastUser){
  const a = (answer || "").replace(/<tool[\s\S]*?<\/tool>/g, " ").replace(/<result[\s\S]*?<\/result>/gi, " ").trim();
  const u = (lastUser || "").trim();
  if(u.length < 800) return false;                        // 只对"大段材料 + 任务"触发
  if(!a || a.length > u.length * 0.15) return false;      // 已交付足量成果的不拦
  return PLAN_LAZY_RE.test(a);
}

/* ---------- 智能滚动 ---------- */
let autoScroll = true;
let scrollBtn = null;
function toBottom(force){
  if(force || autoScroll) chatEl.scrollTop = chatEl.scrollHeight;
}
function initScroll(){
  scrollBtn = document.createElement("button");
  scrollBtn.className = "scrollbtn"; scrollBtn.hidden = true;
  scrollBtn.textContent = "↓ 回到底部";
  scrollBtn.onclick = ()=>{ autoScroll = true; toBottom(true); scrollBtn.hidden = true; };
  document.querySelector(".chatapp .maincol").appendChild(scrollBtn);
  chatEl.addEventListener("scroll", ()=>{
    const gap = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight;
    autoScroll = gap < 90;
    scrollBtn.hidden = autoScroll;
  });
}

/* ---------- Markdown 渲染（离线内置，无外部依赖） ---------- */
function escHtml(s){
  return s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function inlineMd(s){
  return s
    .replace(/`([^`]+)`/g, (m,c)=>"<code>"+c+"</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(（>])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function md(src){
  if(!src) return "";
  const codeBlocks = [];
  src = src.replace(/```(\w*)[ \t]*\r?\n?([\s\S]*?)(```|$)/g, (m,lang,code)=>{
    codeBlocks.push({lang: lang||"", code});
    return "\u0000CB" + (codeBlocks.length-1) + "\u0000";
  });
  const lines = escHtml(src).split(/\r?\n/);
  const out = [];
  let para = [], listEl = null, listTag = null, quote = [];
  const flushPara = ()=>{ if(para.length){ out.push("<p>"+inlineMd(para.join("<br>"))+"</p>"); para = []; } };
  const flushList = ()=>{ if(listEl){ out.push("</"+listTag+">"); listEl = null; listTag = null; } };
  const flushQuote = ()=>{ if(quote.length){ out.push("<blockquote>"+inlineMd(quote.join("<br>"))+"</blockquote>"); quote = []; } };
  const flushAll = ()=>{ flushPara(); flushList(); flushQuote(); };
  for(let i = 0; i < lines.length; i++){
    const L = lines[i];
    const cb = L.match(/^\u0000CB(\d+)\u0000\s*$/);
    if(cb){
      flushAll();
      const b = codeBlocks[+cb[1]];
      const langLower = (b.lang || "").toLowerCase();
      const runnable = langLower === "js" || langLower === "javascript" || langLower === "html";
      out.push('<div class="codeblock"' + (runnable ? ' data-lang="' + langLower + '"' : "") +
        '><div class="codehead"><span>' + escHtml(b.lang || "代码") + "</span>" +
        (runnable ? '<button class="coderun" title="在浏览器沙盒中运行（无网络/无本机权限）">▶ 运行</button>' : "") +
        '<button class="codecopy">复制</button></div><pre><code>' + b.code.replace(/\n$/,"") +
        "</code></pre></div>");
      continue;
    }
    const h = L.match(/^(#{1,4})\s+(.*)$/);
    if(h){ flushAll(); const n = h[1].length; out.push("<h"+n+">"+inlineMd(h[2])+"</h"+n+">"); continue; }
    if(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(L)){ flushAll(); out.push("<hr>"); continue; }
    const q = L.match(/^&gt;\s?(.*)$/);
    if(q){ flushPara(); flushList(); quote.push(q[1]); continue; }
    const ul = L.match(/^\s*[-*•]\s+(.*)$/);
    const ol = L.match(/^\s*(?:\*\*\s*)?(\d+)[.、)]\s+(.*)$/);
    if(ul || ol){
      flushPara(); flushQuote();
      if(ul){
        if(listTag !== "ul"){ flushList(); listTag = "ul"; out.push("<ul>"); listEl = true; }
        out.push("<li>"+inlineMd(ul[1])+"</li>");
      }else{
        // 有序列表：保留模型自己写的序号渲染，不用 <ol> 自动编号——
        // 条目之间隔空行/小标题会被 <ol> 拆成多个列表，每个都从 1 开始（显示全是 1.）
        if(listTag !== "ol"){ flushList(); listTag = "div"; out.push('<div class="ollist">'); listEl = true; }
        out.push('<div class="olitem"><span class="olnum">'+ol[1]+'.</span><span class="olbody">'+inlineMd(ol[2])+"</span></div>");
      }
      continue;
    }
    if(/^\s*\|.*\|\s*$/.test(L) && i+1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i+1]) && lines[i+1].includes("-")){
      flushAll();
      const rows = [];
      while(i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])){ rows.push(lines[i]); i++; }
      i--;
      const cells = r => r.trim().replace(/^\||\|$/g,"").split("|").map(c=>c.trim());
      let t = "<table><thead><tr>";
      cells(rows[0]).forEach(c=> t += "<th>"+inlineMd(c)+"</th>");
      t += "</tr></thead><tbody>";
      for(let r = 2; r < rows.length; r++){
        t += "<tr>"; cells(rows[r]).forEach(c=> t += "<td>"+inlineMd(c)+"</td>"); t += "</tr>";
      }
      out.push(t + "</tbody></table>");
      continue;
    }
    if(!L.trim()){ flushAll(); continue; }
    flushList(); flushQuote();
    para.push(L.trim());
  }
  flushAll();
  return out.join("");
}
function wireCodeCopy(scope){
  wireSandbox(scope);
  scope.querySelectorAll(".codecopy").forEach(btn=>{
    if(btn._wired) return; btn._wired = true;
    btn.onclick = ()=>{
      const code = btn.closest(".codeblock").querySelector("pre code").textContent;
      navigator.clipboard.writeText(code).then(()=>{ btn.textContent = "✓ 已复制";
        setTimeout(()=> btn.textContent = "复制", 1500); });
    };
  });
}

/* ---------- 浏览器沙盒：JS/HTML 代码块在对话内直接运行 ----------
   原理：sandbox="allow-scripts" 的 iframe——没有同源权限（碰不到本页 DOM / localStorage /
   cookie / 网络），JS 通过 postMessage 把 console 输出回传；HTML 直接作为预览渲染。
   浏览器沙盒做不到真实电脑操作（文件/鼠标/命令），那些仍走「电脑控制」的本机执行接口。 */
function buildJsSandbox(code){
  const safe = code.replace(/<\/script/gi, "<\\/script");   // 防止用户代码提前闭合脚本标签
  /* 文件夹工作区桥接：把父页面选中的目录句柄能力以 window.fs.* 暴露给沙盒 JS。
     所有调用经 postMessage 交给父页面真实执行，结果/错误以 Promise 回传。 */
  const fsBridge = `
  const FSTOK = ${JSON.stringify(FS_TOKEN)};
  let __fsId = 0; const __fsWait = new Map();
  window.addEventListener("message", e=>{
    const d = e.data; if(!d || d.__fsres !== 1) return;
    const p = __fsWait.get(d.id); if(!p) return;
    __fsWait.delete(d.id); clearTimeout(p.t);
    d.ok ? p.resolve(d.value) : p.reject(new Error(d.value));
  });
  const __fsCall = (op, args) => new Promise((resolve, reject)=>{
    const id = ++__fsId;
    const t = setTimeout(()=>{ __fsWait.delete(id); reject(new Error("fs 操作超时（20s）")); }, 20000);
    __fsWait.set(id, {resolve, reject, t});
    parent.postMessage({__fsreq:1, id, token:FSTOK, op, args}, "*");
  });
  window.fs = {
    info: () => __fsCall("info", []),
    list: (p) => __fsCall("list", [p || ""]),
    read: (p) => __fsCall("read", [p]),
    readBase64: (p) => __fsCall("readBase64", [p]),
    exists: (p) => __fsCall("exists", [p]),
    write: (p, t) => __fsCall("write", [p, t]),
    append: (p, t) => __fsCall("append", [p, t]),
    mkdir: (p) => __fsCall("mkdir", [p]),
    remove: (p, r) => __fsCall("remove", [p, r])
  };
  `;
  return `<!doctype html><html><body><script>
(function(){
  const send = (type, args) => parent.postMessage({__sb:1, type, args}, "*");
  const fmt = x => { try{ return typeof x === "object" && x !== null ? JSON.stringify(x, null, 1) : String(x); }catch(e){ return String(x); } };
  ["log","info","warn","error"].forEach(k => { const o = console[k];
    console[k] = (...a) => { send(k === "info" ? "log" : k, a.map(fmt)); o.apply(console, a); }; });
  window.onerror = (m, s, l) => { send("error", [m + "（第 " + l + " 行）"]); return true; };
  window.addEventListener("unhandledrejection", e => send("error", ["Promise 拒绝: " + fmt(e.reason)]));
${fsBridge}
  (async () => {
${safe}
  })().then(v => { if(v !== undefined) send("return", [fmt(v)]); send("done", []); })
     .catch(e => { send("error", [(e && e.stack) ? e.stack : fmt(e)]); send("done", []); });
})();
<\/script></body></html>`;
}
/* 浏览器沙盒自动执行（browser 工具用）：隐藏 iframe 跑 JS，收集 console 输出/错误/返回值，带超时。
   与手动 ▶ 运行共用 buildJsSandbox，但结果以 Promise 回传给工具循环，纯前端、不碰服务端与本机。 */
function runInBrowserSandbox(code, timeoutSec){
  return new Promise(resolve=>{
    const tmo = Math.min(300000, Math.max(3000, (timeoutSec || 30) * 1000));
    const f = document.createElement("iframe");
    f.setAttribute("sandbox", "allow-scripts");
    f.style.display = "none";
    const lines = [], errors = [];
    let settled = false, retVal = undefined;
    const done = (ok, errMsg)=>{
      if(settled) return; settled = true;
      clearTimeout(timer);
      window.removeEventListener("message", onMsg);
      try{ f.remove(); }catch{}
      let output = lines.join("\n");
      if(retVal !== undefined) output += (output ? "\n" : "") + "→ " + retVal;
      resolve({ok, exit: ok ? 0 : 1, output, error: errMsg || errors.join("\n")});
    };
    const onMsg = e=>{
      const d = e.data;
      if(!d || d.__sb !== 1) return;
      if(d.type === "done"){ done(errors.length === 0, ""); return; }
      if(d.type === "error"){ const s = d.args.join(" "); errors.push(s); lines.push("[error] " + s); }
      else if(d.type === "return"){ retVal = d.args.join(" "); }
      else lines.push(d.args.join(" "));
    };
    const timer = setTimeout(()=> done(false, "浏览器执行超时（" + Math.round(tmo/1000) + "s）"), tmo);
    window.addEventListener("message", onMsg);
    f.srcdoc = buildJsSandbox(code);
    document.body.appendChild(f);
  });
}
function wireSandbox(scope){
  scope.querySelectorAll(".coderun").forEach(btn=>{
    if(btn._wired) return; btn._wired = true;
    btn.onclick = ()=>{
      const block = btn.closest(".codeblock");
      const lang = (block.getAttribute("data-lang") || "").toLowerCase();
      const code = block.querySelector("pre code").textContent;
      const old = block.querySelector(".sbout"); if(old) old.remove();
      const panel = document.createElement("div"); panel.className = "sbout";
      const head = document.createElement("div"); head.className = "sbouthead";
      const title = document.createElement("span"); title.textContent = lang === "html" ? "沙盒预览" : "沙盒输出";
      const x = document.createElement("button"); x.className = "sbclose"; x.textContent = "✕ 关闭";
      x.onclick = ()=> panel.remove();
      head.appendChild(title); head.appendChild(x); panel.appendChild(head);
      const f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts");            // 无同源：碰不到本页与本机
      if(lang === "html"){
        f.className = "sbframe"; f.srcdoc = code;            // HTML 直接预览
        panel.appendChild(f);
      }else{
        f.style.display = "none";
        const pre = document.createElement("pre"); pre.className = "sbpre"; pre.textContent = "运行中…";
        panel.appendChild(pre);
        const onMsg = e=>{
          const d = e.data;
          if(!d || d.__sb !== 1) return;
          if(d.type === "done"){ window.removeEventListener("message", onMsg); f.remove(); return; }
          if(pre.textContent === "运行中…") pre.textContent = "";
          const line = document.createElement("div");
          line.className = "sbline sb-" + (d.type === "return" ? "log" : d.type);
          line.textContent = (d.type === "return" ? "→ " : "") + d.args.join(" ");
          pre.appendChild(line);
          pre.scrollTop = pre.scrollHeight;
        };
        window.addEventListener("message", onMsg);
        f.srcdoc = buildJsSandbox(code);
        panel.appendChild(f);
      }
      block.appendChild(panel);
      btn.textContent = "↻ 重新运行";
      toBottom();
    };
  });
}
/* 渲染助手消息正文（去掉工具标签），返回用于复制的纯文本 */
function assistantProse(answer){
  return stripToolBlocks(answer).trim();
}
function renderAssistant(bubble, answer, isFinal){
  const prose = assistantProse(answer);
  bubble.innerHTML = md(prose) || (isFinal ? "(空回复)" : "");
  wireCodeCopy(bubble);
  return prose;
}
/* ---------- 导出 Word（纯前端生成 .docx，无需服务端） ---------- */
function escXml(s){
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function docxRuns(text, o){
  o = o || {};
  const parts = String(text).split(/\*\*(.+?)\*\*/g);
  let xml = "";
  for(let i = 0; i < parts.length; i++){
    if(!parts[i]) continue;
    const bold = o.bold || i % 2 === 1;
    const sz = o.sz || 21;
    xml += '<w:r><w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="宋体"/>'
         + (bold ? "<w:b/>" : "")
         + '<w:sz w:val="' + sz + '"/><w:szCs w:val="' + sz + '"/></w:rPr>'
         + '<w:t xml:space="preserve">' + escXml(parts[i]) + "</w:t></w:r>";
  }
  return xml || '<w:r><w:t xml:space="preserve"> </w:t></w:r>';
}
function docxPara(text, o){
  o = o || {};
  const pPr = "<w:pPr><w:spacing "
    + (o.before ? 'w:before="' + o.before + '" ' : "")
    + (o.after  ? 'w:after="'  + o.after  + '" ' : "")
    + 'w:line="360" w:lineRule="auto"/></w:pPr>';
  return "<w:p>" + pPr + docxRuns(text, o) + "</w:p>";
}
function mdToDocxBody(md){
  const lines = String(md).split(/\r?\n/);
  let xml = "", i = 0;
  const H = {1:32, 2:28, 3:26, 4:24};
  while(i < lines.length){
    const line = lines[i].trim();
    if(!line){ i++; continue; }
    if(/^\|.*\|/.test(line)){                       // markdown 表格块
      const rows = [];
      while(i < lines.length && /^\s*\|.*\|/.test(lines[i])){
        const cells = lines[i].trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c=>c.trim());
        if(!cells.every(c=>/^:?-{3,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      if(rows.length){
        const n = Math.max.apply(null, rows.map(r=>r.length));
        const w = Math.max(600, Math.floor(9600 / n));
        const borders = ["top","left","bottom","right","insideH","insideV"]
          .map(s=>'<w:' + s + ' w:val="single" w:sz="4" w:color="999999"/>').join("");
        let t = '<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>' + borders
              + '</w:tblBorders></w:tblPr><w:tblGrid>'
              + ('<w:gridCol w:w="' + w + '"/>').repeat(n) + "</w:tblGrid>";
        rows.forEach((r, ri)=>{
          t += "<w:tr>";
          for(let c = 0; c < n; c++){
            t += '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/></w:tcPr>'
               + '<w:p><w:pPr><w:spacing w:line="300" w:lineRule="auto"/></w:pPr>'
               + docxRuns(r[c] || "", {bold: ri === 0}) + "</w:p></w:tc>";
          }
          t += "</w:tr>";
        });
        t += "</w:tbl>";
        xml += t + '<w:p><w:pPr><w:spacing w:after="80"/></w:pPr></w:p>';
      }
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if(h){ xml += docxPara(h[2], {bold:true, sz:H[h[1].length], before:240, after:120}); i++; continue; }
    const bu = line.match(/^[-*•]\s+(.*)/);
    if(bu){ xml += docxPara("• " + bu[1], {after:40}); i++; continue; }
    xml += docxPara(line, {after:80}); i++;
  }
  return xml;
}
function crc32(u8){
  if(!crc32._t){
    crc32._t = new Int32Array(256);
    for(let n = 0; n < 256; n++){
      let c = n;
      for(let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      crc32._t[n] = c;
    }
  }
  let c = -1;
  for(let i = 0; i < u8.length; i++) c = crc32._t[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function buildZip(files){                          // files: [{name, data:Uint8Array}]，全部 stored 不压缩
  const enc = new TextEncoder();
  const body = [], central = [];
  let offset = 0;
  for(const f of files){
    const nameB = enc.encode(f.name), crc = crc32(f.data), len = f.data.length;
    const lh = new Uint8Array(30 + nameB.length);
    const v = new DataView(lh.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
    v.setUint32(14, crc, true); v.setUint32(18, len, true); v.setUint32(22, len, true);
    v.setUint16(26, nameB.length, true);
    lh.set(nameB, 30);
    body.push(lh, f.data);
    const ch = new Uint8Array(46 + nameB.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, len, true); cv.setUint32(24, len, true);
    cv.setUint16(28, nameB.length, true); cv.setUint32(42, offset, true);
    ch.set(nameB, 46);
    central.push(ch);
    offset += lh.length + len;
  }
  let cSize = 0;
  central.forEach(c=> cSize += c.length);
  const eo = new Uint8Array(22);
  const ev = new DataView(eo.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true); ev.setUint32(12, cSize, true); ev.setUint32(16, offset, true);
  return new Blob(body.concat(central, [eo]), {type:"application/zip"});
}
function docxFileName(text){
  const first = String(text).split(/\r?\n/).map(l=>l.trim())
    .find(l=> l && !/^[-*•|#]/.test(l)) || "";
  const name = first.replace(/^#{1,4}\s*/, "").replace(/[*_`#>|]/g, "")
    .replace(/[\\/:*?"<>]/g, "").trim().slice(0, 30);
  return (name || "startWorld对话") + ".docx";
}
function downloadDocx(rawText){
  const docXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
    + mdToDocxBody(rawText)
    + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/>'
    + '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>'
    + "</w:body></w:document>";
  const ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    + '<Default Extension="xml" ContentType="application/xml"/>'
    + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
    + "</Types>";
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
    + "</Relationships>";
  const enc = new TextEncoder();
  const blob = buildZip([
    {name:"[Content_Types].xml", data: enc.encode(ct)},
    {name:"_rels/.rels",         data: enc.encode(rels)},
    {name:"word/document.xml",   data: enc.encode(docXml)}
  ]);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = docxFileName(rawText);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=> URL.revokeObjectURL(a.href), 5000);
}
function addActions(bubble, rawText, allowRegen){
  document.querySelectorAll(".chatapp .msg-actions .act-regen").forEach(b=> b.remove());
  const bar = document.createElement("div"); bar.className = "msg-actions";
  const copy = document.createElement("button"); copy.textContent = "复制";
  copy.onclick = ()=>{ navigator.clipboard.writeText(rawText).then(()=>{ copy.textContent = "✓ 已复制";
    setTimeout(()=> copy.textContent = "复制", 1500); }); };
  bar.appendChild(copy);
  const wd = document.createElement("button"); wd.textContent = "⬇ Word";
  wd.title = "把这条回答导出为 Word 文档下载";
  wd.onclick = ()=>{ downloadDocx(rawText);
    wd.textContent = "✓ 已下载"; setTimeout(()=> wd.textContent = "⬇ Word", 1500); };
  bar.appendChild(wd);
  if(allowRegen){
    const regen = document.createElement("button"); regen.textContent = "🔄 重新生成"; regen.className = "act-regen";
    regen.onclick = regenerate;
    bar.appendChild(regen);
  }
  bubble.appendChild(bar);
}

/* ---------- 豆包式补全：追问建议 / 用户消息编辑 / 导出对话 ---------- */
function msgText(m){
  if(typeof m.content === "string") return m.content;
  if(Array.isArray(m.content)) return m.content.filter(c=>c.type==="text").map(c=>c.text).join("\n");
  return "";
}
/* 猜你想问：回答渲染完后，用一次轻量请求生成 3 个追问，显示为可点击 chips（失败静默） */
function fetchFollowups(bubble, answer){
  setTimeout(async ()=>{
    if(busy || stopFlag) return;
    if(inputEl.value.trim()) return;                 // 用户已在打字则不打扰
    if((answer || "").length < 10) return;
    try{
      const recent = history.slice(-6)
        .filter(m=>m.role==="user" && !(typeof m.content==="string" && m.content.trim().startsWith("<")))
        .slice(-4).map(m=>({role:"user", content: msgText(m).slice(0,400)}));
      if(!recent.length) return;
      const msgs = [
        {role:"system", content:"根据对话内容，站在用户角度生成 3 个最可能追问的问题。要求：每行一个；不要编号、不要引号、不要任何解释；每个不超过 22 个字；与对话主题紧密相关。只输出这 3 行。"},
        ...recent,
        {role:"user", content:"（请根据以上对话生成 3 个追问）"}];
      followupCtrl = new AbortController();
      const killTimer = setTimeout(()=>{ try{ followupCtrl.abort(); }catch{} }, 30000);   // 超时兜底
      try{
      const r = await fetch("/v1/chat/completions", {method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({model:"strata", messages:msgs, stream:false, max_tokens:120, reasoning_effort:"none"}),
        signal: followupCtrl.signal});
      const j = await r.json();
      const txt = (j.choices?.[0]?.message?.content || "").trim();
      const qs = txt.split("\n").map(s=>s.replace(/^[\s\d一二三]*[.、)）:：\-·>\s]*/, "").trim())
        .filter(s=>s && s.length<=40 && !/^[(（【\[<]/.test(s)).slice(0,3);
      if(!qs.length || busy || stopFlag || inputEl.value.trim()) return;
      const old = bubble.parentNode.querySelector(".followup"); if(old) old.remove();
      const box = document.createElement("div"); box.className = "followup";
      const tag = document.createElement("span"); tag.className = "ftag"; tag.textContent = "猜你想问";
      box.appendChild(tag);
      for(const q of qs){
        const c = document.createElement("button"); c.textContent = q;
        c.onclick = ()=>{ if(busy) return; inputEl.value = q; send(); };
        box.appendChild(c);
      }
      bubble.parentNode.appendChild(box);
      toBottom();
      }finally{ clearTimeout(killTimer); followupCtrl = null; }
    }catch{}
  }, 1200);
}
/* 用户消息 hover 操作：编辑重发（截断该条及之后的历史） / 复制 */
function addUserActions(bubble, histIdx){
  const bar = document.createElement("div"); bar.className = "msg-actions user-acts";
  const ed = document.createElement("button"); ed.textContent = "✏ 编辑重发";
  ed.title = "修改这条消息并从它重新开始对话（之后的回复将被丢弃）";
  ed.onclick = ()=>{
    if(busy){ addError("AI 正在处理中，请先点「■ 停止」再编辑。"); return; }
    if(histIdx >= history.length) return;
    const t = msgText(history[histIdx]);
    history.splice(histIdx);                      // 该条及其后全部出历史
    let node = bubble.parentNode, s = node.nextElementSibling;
    while(s){ const nx = s.nextElementSibling; s.remove(); s = nx; }   // 之后的 DOM 全部移除
    inputEl.value = t;
    inputEl.dispatchEvent(new Event("input"));
    inputEl.focus();
  };
  bar.appendChild(ed);
  const cp = document.createElement("button"); cp.textContent = "复制";
  cp.onclick = ()=>{ navigator.clipboard.writeText(msgText(history[histIdx] || {})).then(()=>{ cp.textContent = "✓";
    setTimeout(()=> cp.textContent = "复制", 1200); }); };
  bar.appendChild(cp);
  bubble.appendChild(bar);
}
/* 导出整个对话为 Markdown 文件下载 */
function exportMd(){
  const src = slimHistory(history);
  if(!src.length){ addError("当前对话是空的，没有可导出的内容。"); return; }
  const lines = ["# startWorld 对话导出", "", "> 导出时间：" + new Date().toLocaleString("zh-CN") + " · 模型：" +
    (document.querySelector(".chatapp .model")?.textContent || "local"), ""];
  for(const m of src){
    if(m.role === "user") lines.push("## 🧑 我", "", msgText(m), "");
    else if(m.role === "assistant") lines.push("## 🤖 AI", "", m.content, "");
  }
  const blob = new Blob([lines.join("\n")], {type:"text/markdown;charset=utf-8"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "startWorld对话_" + new Date().toISOString().slice(0,16).replace(/[T:]/g,"-") + ".md";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=> URL.revokeObjectURL(a.href), 5000);
}

/* ---------- 多会话（localStorage） ---------- */
const SS_KEY = "ps_sessions_v2", SS_CUR = "ps_current_v2";
let sessions = [], curSid = null;
function loadSessions(){
  try{ sessions = JSON.parse(localStorage.getItem(SS_KEY) || "[]"); }catch{ sessions = []; }
  // 一次性清洗：历史里的"界面状态扮演"垃圾回复（旧版本故障期的遗留）不进上下文
  for(const s of sessions){
    if(!Array.isArray(s.history)) continue;
    const cleaned = s.history.filter(m => !(m.role === "assistant" && isJunkAssistant(m.content)));
    if(cleaned.length !== s.history.length) s.history = cleaned;
  }
  saveSessions();
}
function saveSessions(){
  try{ localStorage.setItem(SS_KEY, JSON.stringify(sessions.slice(0, 30))); }catch{}
}
function slimHistory(h){
  // 保存版：图片 dataURI 太大不放 localStorage，转文字占位；跳过内部注入消息
  const out = [];
  for(const m of h){
    if(m.role === "user" && Array.isArray(m.content)){
      const texts = m.content.filter(c=>c.type==="text").map(c=>c.text);
      const hasImg = m.content.some(c=>c.type==="image_url");
      out.push({role:"user", content: texts.join("\n") + (hasImg ? "\n[图片已省略，历史不保留原图]" : "")});
    }else if(typeof m.content === "string" &&
             (m.content.trim().startsWith("<result") || m.content.trim().startsWith("<system>"))){
      continue; // 内部注入消息不存
    }else if(m.role === "assistant" && (m.think || m.tools)){
      // 保存思考正文与工具卡片，供刷新后重建；工具结果里的截图 dataURI 太大，转成占位文字
      const keep = {role:"assistant", content:m.content};
      if(m.think) keep.think = m.think;
      if(Array.isArray(m.tools)) keep.tools = m.tools.map(t=>{
        const r = t.result || {};
        return {call: t.call, elapsed: t.elapsed,
          result: {ok:r.ok, exit:r.exit, output:r.output, error:r.error, image: r.image ? "[截图已省略]" : undefined}};
      });
      out.push(keep);
    }else{
      out.push(m);
    }
  }
  return out;
}
function sessionTitle(){
  for(const m of history){
    if(m.role !== "user") continue;
    const t = typeof m.content === "string" ? m.content
      : (m.content.filter(c=>c.type==="text").map(c=>c.text).join(" ") || "");
    const clean = t.replace(/\[附件[^\]]*\][\s\S]*/,"").trim();
    if(clean) return clean.slice(0, 24) || "新对话";
  }
  return "新对话";
}
function saveSession(){
  if(!history.length) return;
  const slim = slimHistory(history);
  let s = sessions.find(x=>x.id === curSid);
  if(!s){ s = {id: String(Date.now())+Math.random().toString(36).slice(2,6), ts: Date.now(), title: sessionTitle(), history: []}; sessions.unshift(s); curSid = s.id; }
  s.history = slim; s.ts = Date.now(); if(s.title === "新对话") s.title = sessionTitle();
  s.tok = {in: tokSession.in, out: tokSession.out};    // 本会话 token 统计随会话持久化
  s.expert = ACTIVE_EXPERT ? ACTIVE_EXPERT.id : null;  // 本会话召唤的专家随会话持久化
  saveSessions(); renderSessionList();
  if(typeof renderSummary === "function") renderSummary();
}
function renderSessionList(){
  const list = document.getElementById("slist");
  if(!list) return;
  list.innerHTML = "";
  for(const s of sessions.slice(0, 30)){
    const d = document.createElement("div");
    d.className = "sitem" + (s.id === curSid ? " active" : "");
    const t = document.createElement("span"); t.className = "stitle"; t.textContent = s.title;
    const del = document.createElement("span"); del.className = "sdel"; del.textContent = "×"; del.title = "删除";
    del.onclick = e=>{ e.stopPropagation(); deleteSession(s.id); };
    d.appendChild(t); d.appendChild(del);
    d.title = s.title;
    d.onclick = ()=> switchSession(s.id);
    list.appendChild(d);
  }
}
function renderLoadedMessage(m){
  if(m.role === "user"){
    const t = typeof m.content === "string" ? m.content : "[图片消息]";
    if(t.trim().startsWith("<result") || t.trim().startsWith("<system>")) return;
    add("user", t.slice(0, 3000));
  }else if(m.role === "assistant"){
    const b = add("assistant", "");
    // 重建思考折叠块（与 streamOnce 的 DOM 结构一致），默认折叠，可点击展开
    if(m.think){
      const par = b.parentNode;
      let host = par;
      if(!(par.classList && par.classList.contains("msgbody"))){
        host = document.createElement("div"); host.className = "msgbody";
        par.insertBefore(host, b); host.appendChild(b);
      }
      const think = document.createElement("div"); think.className = "think";
      const head = document.createElement("div"); head.className = "thead";
      head.textContent = "💭 深度思考（已折叠，点击展开）"; head.style.cursor = "pointer";
      const tbodyEl = document.createElement("div"); tbodyEl.className = "tbody";
      tbodyEl.style.display = "none"; tbodyEl.textContent = m.think;
      think.appendChild(head); think.appendChild(tbodyEl);
      host.insertBefore(think, b);
      let open = false;
      head.onclick = ()=>{ open = !open; tbodyEl.style.display = open ? "block" : "none";
        head.textContent = open ? "💭 深度思考（点击收起）" : "💭 深度思考（已折叠，点击展开）"; };
    }
    const prose = assistantProse(typeof m.content === "string" ? m.content : "");
    b.innerHTML = md(prose) || "(空)";
    wireCodeCopy(b);
    // 重建工具卡片（执行中卡片已是历史，直接显示最终结果态）
    if(Array.isArray(m.tools)){
      for(const t of m.tools){ if(t && t.call) addToolCard(t.call, t.result || {}, t.elapsed); }
    }
  }
}
function switchSession(id){
  if(busy){ addError("AI 正在处理中，请先点「■ 停止」再切换对话。"); return; }
  if(curSid && history.length) saveSession();
  curSid = id;
  try{ localStorage.setItem(SS_CUR, id); }catch{}
  const s = sessions.find(x=>x.id === id);
  history = s ? JSON.parse(JSON.stringify(s.history)) : [];
  history = history.filter(m => !(m.role === "assistant" && isJunkAssistant(m.content)));
  tokSession = s && s.tok ? {in:s.tok.in||0, out:s.tok.out||0} : {in:0, out:0}; paintTokBadge();
  setActiveExpert(s && s.expert ? s.expert : null, false);
  msgsEl.innerHTML = "";
  if(history.length){ history.forEach(renderLoadedMessage); toBottom(true); }
  else showEmpty();
  renderSessionList();
}
function deleteSession(id){
  sessions = sessions.filter(x=>x.id !== id);
  saveSessions();
  if(id === curSid) newSession(); else renderSessionList();
}
function newSession(){
  if(busy){ addError("AI 正在处理中，请先点「■ 停止」再新建对话。"); return; }
  if(curSid && history.length) saveSession();
  curSid = String(Date.now())+Math.random().toString(36).slice(2,6);
  try{ localStorage.setItem(SS_CUR, curSid); }catch{}
  history = [];
  tokSession = {in:0, out:0}; paintTokBadge();
  setActiveExpert(null, false);
  showEmpty();
  renderSessionList();
}
const WELCOME_SUGGESTS = [
  "帮我看看这台电脑当前的运行状态",
  "列出 D:\\Strata 目录下最近修改的 10 个文件",
  "写一段深空题材的散文，安静克制的那种",
  "把当前剪贴板里的内容整理成 Markdown",
];
function showEmpty(){
  msgsEl.innerHTML = "";
  const e = document.createElement("div"); e.id = "empty";
  e.innerHTML = "<b>开始对话</b><br>直连本机 startWorld 引擎 · 256K 上下文 · Markdown 渲染 · 多会话自动保存<br>开启「电脑控制」后可让 AI 看屏幕、动鼠标、执行命令" +
    '<div class="sgwrap">' + WELCOME_SUGGESTS.map(s=>'<button class="sgc">'+s+'</button>').join("") + "</div>";
  msgsEl.appendChild(e);
  e.querySelectorAll(".sgc").forEach(b=>{
    b.onclick = ()=>{
      inputEl.value = b.textContent;
      inputEl.dispatchEvent(new Event("input"));
      inputEl.focus();
    };
  });
}
/* ==================== 豆包式「工作任务」页 ====================
   顶部「对话 / 工作」切换；工作态展示办公任务首页：标题 + 快捷入口胶囊 +
   任务输入框（填入提示词）+ 底部功能行。发送时复用现有 send() 走同一套 AI 会话。 */
const WORK_QUICK = [
  ["做 PPT",        "帮我做一份 PPT：", "▦"],
  ["写文档",        "帮我写一份文档：", "▤"],
  ["分析数据",      "帮我分析这些数据：", "◔"],
  ["视觉创作",      "帮我做视觉创作（图片/图标/海报）：", "✧"],
  ["金融服务",      "帮我做金融/财务分析：", "◈"],
  ["营销推广",      "帮我写一份营销推广方案：", "◱"],
  ["专题研究",      "帮我做一份专题研究：", "▧"],
  ["搭应用",        "帮我搭建一个应用/小工具：", "⌘"],
];
let workMode = false;
function setMode(mode){
  workMode = mode === "work";
  const app = document.querySelector(".chatapp");
  if(app) app.classList.toggle("work-mode", workMode);
  const wv = document.getElementById("workview");
  if(wv) wv.hidden = !workMode;
  const chatZone = document.getElementById("chat");
  const footZone = app ? app.querySelector(".chatfoot") : null;
  if(chatZone) chatZone.hidden = workMode;
  if(footZone) footZone.hidden = workMode;
  // 同步顶部/侧栏切换按钮的高亮
  document.querySelectorAll("[data-mode]").forEach(b=>{
    b.classList.toggle("active", b.getAttribute("data-mode") === mode);
  });
  try{ localStorage.setItem("ps_workmode", workMode ? "work" : "chat"); }catch{}
  if(workMode){ const wi = document.getElementById("work-input"); if(wi) setTimeout(()=>wi.focus(), 60); }
}
function workSend(){
  const wi = document.getElementById("work-input");
  const text = (wi?.value || "").trim();
  if(!text) return;
  if(busy){ addError("AI 正在处理中，请稍候再发任务。"); return; }
  setMode("chat");
  inputEl.value = text;
  inputEl.dispatchEvent(new Event("input"));
  send();
}
function initWorkView(){
  const app = document.querySelector(".chatapp");
  const main = app ? app.querySelector(".maincol") : null;
  if(!main || document.getElementById("workview")) return;
  const wv = document.createElement("div"); wv.className = "workview"; wv.id = "workview"; wv.hidden = true;
  wv.innerHTML =
    '<div class="wv-hero">' +
      '<div class="wv-title">startWorld 工作 <span class="wv-face">👩‍💼</span>，办公需求帮你干</div>' +
      '<div class="wv-quick">' + WORK_QUICK.map(([label,,ico])=>
        '<button class="wv-q" data-q="'+label+'"><span class="wv-q-ico">'+ico+'</span>'+label+'</button>').join("") +
      '</div>' +
    '</div>' +
    '<div class="wv-composer">' +
      '<textarea id="work-input" rows="2" spellcheck="false" placeholder="把任务交给 startWorld 工作，输入 / 使用技能或 @ 添加资料"></textarea>' +
      '<div class="wv-cfoot">' +
        '<button class="wv-plus" title="上传图片 / 文档">＋</button>' +
        '<span class="wv-cspacer"></span>' +
        '<span class="wv-model" id="wv-model">模型</span>' +
        '<button class="wv-mic" title="语音输入">◉</button>' +
        '<button class="wv-send" id="wv-send" title="发送任务">➤</button>' +
      '</div>' +
    '</div>' +
    '<div class="wv-funcrow">' +
      '<button data-wf="local">▸ 本地运行</button>' +
      '<button data-wf="folder">◈ 项目</button>' +
      '<button data-wf="expert">✧ 技能插件</button>' +
      '<button data-wf="mode">ⓘ 全部允许</button>' +
    '</div>';
  // 插到 chatbar 之后、#chat 之前
  const bar = app.querySelector(".chatbar");
  if(bar && bar.nextSibling) main.insertBefore(wv, bar.nextSibling); else main.appendChild(wv);
  const mn = document.getElementById("model-name");
  const wvModel = wv.querySelector("#wv-model");
  if(mn && wvModel) wvModel.textContent = mn.textContent.trim();
  wv.querySelectorAll(".wv-q").forEach(b=>{
    b.onclick = ()=>{
      const hit = WORK_QUICK.find(x => x[0] === b.getAttribute("data-q"));
      const wi = document.getElementById("work-input");
      if(wi && hit){ wi.value = hit[1]; wi.focus(); }
    };
  });
  const wi = wv.querySelector("#work-input");
  wi.addEventListener("input", ()=>{ wi.style.height = "auto"; wi.style.height = Math.min(wi.scrollHeight, 120) + "px"; });
  wi.addEventListener("keydown", e=>{ if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); workSend(); } });
  wv.querySelector("#wv-send").onclick = workSend;
  wv.querySelector(".wv-plus").onclick = ()=> fileEl?.click();
  wv.querySelector(".wv-mic").onclick = ()=> addError("当前浏览器环境不支持语音输入，请用键盘输入");
  const wf = (sel, id)=>{ const b = wv.querySelector('[data-wf="'+sel+'"]'); if(b) b.onclick = ()=> document.getElementById(id)?.click(); };
  wf("local","probe-btn"); wf("folder","folder-btn"); wf("expert","expert-btn");
  const wfm = wv.querySelector('[data-wf="mode"]');
  if(wfm) wfm.onclick = ()=>{
    if(modeEl){ modeEl.value = modeEl.value === "auto" ? "confirm" : "auto"; modeEl.dispatchEvent(new Event("change")); }
    addError("执行模式：「" + (modeEl?.value === "auto" ? "自动执行" : "确认后执行") + "」");
  };
}

/* 豆包式输入栏底部功能行：＋ / 工作 / 本地运行 / AI / 技能插件 / 全部允许 / 模型 / 语音 */
function initInputRow(){
  const bar = document.querySelector(".chatapp .inputbar");
  if(!bar || bar.querySelector(".inputrow")) return;
  const row = document.createElement("div"); row.className = "inputrow";
  const modelName = (document.getElementById("model-name")?.textContent || "模型").trim();
  row.innerHTML =
    '<button class="ir-btn ir-plus" title="上传图片 / 文档">＋</button>' +
    '<button class="ir-btn" data-act="work" title="选择文件夹（浏览器工作区，可读写）">▤ 工作</button>' +
    '<button class="ir-btn" data-act="local" title="本地探针运行（target:client）">▸ 本地运行</button>' +
    '<button class="ir-btn" data-act="expert" title="召唤专家">✧ AI</button>' +
    '<button class="ir-btn" data-act="folder" title="浏览器文件夹工作区">◈ 技能插件</button>' +
    '<button class="ir-btn" data-act="mode" title="执行模式：自动 / 确认后执行">⚙ 全部允许</button>' +
    '<span class="ir-spacer"></span>' +
    '<button class="ir-model" title="当前模型"></button>' +
    '<button class="ir-btn ir-mic" title="语音输入（当前浏览器环境不支持）">◉</button>';
  row.querySelector(".ir-model").textContent = modelName;
  row.querySelector(".ir-plus").onclick = ()=> fileEl?.click();
  row.querySelector("[data-act=work]").onclick = ()=> document.getElementById("folder-btn")?.click();
  row.querySelector("[data-act=local]").onclick = ()=> document.getElementById("probe-btn")?.click();
  row.querySelector("[data-act=expert]").onclick = ()=> document.getElementById("expert-btn")?.click();
  row.querySelector("[data-act=folder]").onclick = ()=> document.getElementById("folder-btn")?.click();
  row.querySelector("[data-act=mode]").onclick = ()=>{
    if(modeEl){ modeEl.value = modeEl.value === "auto" ? "confirm" : "auto"; modeEl.dispatchEvent(new Event("change")); }
    addError("执行模式：「" + (modeEl?.value === "auto" ? "自动执行" : "确认后执行") + "」");
  };
  row.querySelector(".ir-mic").onclick = ()=> addError("当前浏览器环境不支持语音输入，请用键盘输入");
  bar.appendChild(row);
  // 顶部「对话 / 工作」切换（豆包式分段控件），放在 chatbar 内
  const app = document.querySelector(".chatapp");
  const bar2 = app ? app.querySelector(".chatbar") : null;
  if(bar2 && !bar2.querySelector(".mode-switch")){
    const sw = document.createElement("div"); sw.className = "mode-switch";
    sw.innerHTML = '<button data-mode="chat">对话</button><button data-mode="work">工作</button>';
    const logo = bar2.querySelector(".logo");
    if(logo) logo.insertAdjacentElement("afterend", sw); else bar2.insertBefore(sw, bar2.firstChild);
    sw.querySelectorAll("[data-mode]").forEach(b=> b.onclick = ()=> setMode(b.getAttribute("data-mode")));
  }
}

function initShell(){
  const app = document.querySelector(".chatapp");
  const main = document.createElement("div"); main.className = "maincol";
  const side = document.createElement("div"); side.className = "sidebar";

  // 品牌区
  const brand = document.createElement("div"); brand.className = "sbrand";
  brand.innerHTML = '<span class="sb-logo">S</span><span>startWorld</span>';
  side.appendChild(brand);

  // 豆包式导航区（点击切换到对应功能/打开面板）
  const nav = document.createElement("div"); nav.className = "snav";
  const NAV = [
    ["✎", "新工作任务", ()=>setMode("work")],
    ["▤", "新对话", ()=>{ setMode("chat"); newSession(); }],
    ["▦", "工作台", ()=>gotoTab("monitor")],
    ["✧", "AI 创作", ()=>gotoTab("images")],
    ["◷", "定时任务", ()=>addError("定时任务：可在对话里让我「每天/每周提醒或执行某任务」")],
    ["⚙", "插件 · 技能", ()=>document.getElementById("expert-btn")?.click()],
    ["▤", "资料库", ()=>document.getElementById("folder-btn")?.click()],
  ];
  for(const [ico, label, fn] of NAV){
    const it = document.createElement("div"); it.className = "snav-item";
    it.innerHTML = '<span class="sni-ico">' + ico + '</span><span></span>';
    it.lastChild.textContent = label;
    it.onclick = fn;
    nav.appendChild(it);
  }
  side.appendChild(nav);

  const snew = document.createElement("button"); snew.className = "snew"; snew.textContent = "＋ 新对话";
  snew.onclick = newSession;
  side.appendChild(snew);
  const slabel = document.createElement("div"); slabel.className = "slabel"; slabel.textContent = "最近对话";
  side.appendChild(slabel);
  const slist = document.createElement("div"); slist.className = "slist"; slist.id = "slist";
  side.appendChild(slist);
  const sexp = document.createElement("button"); sexp.className = "sexp"; sexp.textContent = "⬇ 导出本对话";
  sexp.title = "把当前对话导出为 Markdown 文件";
  sexp.onclick = exportMd;
  side.appendChild(sexp);

  // 右侧「对话摘要」栏
  const summary = document.createElement("div"); summary.className = "summary"; summary.id = "summary";
  summary.innerHTML =
    '<div class="sum-head"><span class="sum-title">对话摘要</span><button class="sum-toggle" title="收起">›</button></div>' +
    '<div class="sum-body">' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>对话产物</span><span class="sum-add" title="上传文件">＋</span></div><div id="sum-artifacts"></div></div>' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>技能</span></div><div id="sum-skills"></div></div>' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>最近文件</span></div><div id="sum-files"></div></div>' +
    '</div>';
  const sumReopen = document.createElement("button"); sumReopen.className = "sum-reopen"; sumReopen.textContent = "☰ 摘要"; sumReopen.hidden = true;
  sumReopen.onclick = ()=>{ summary.classList.remove("collapsed"); sumReopen.hidden = true; };
  summary.querySelector(".sum-toggle").onclick = ()=>{ summary.classList.add("collapsed"); sumReopen.hidden = false; };
  summary.querySelector(".sum-add").onclick = ()=> document.getElementById("file")?.click();

  const kids = [...app.children];
  app.appendChild(side); app.appendChild(main); app.appendChild(summary); app.appendChild(sumReopen);
  kids.forEach(k=> main.appendChild(k));
  window.__renderSummary = renderSummary;
  loadSessions();
  const cur = localStorage.getItem(SS_CUR);
  const s = sessions.find(x=>x.id === cur);
  if(s){ curSid = s.id; history = JSON.parse(JSON.stringify(s.history)); history.forEach(renderLoadedMessage); }
  tokSession = s && s.tok ? {in:s.tok.in||0, out:s.tok.out||0} : {in:0, out:0};
  setActiveExpert(s && s.expert ? s.expert : null, false);
  if(!history.length){ curSid = curSid || String(Date.now()); showEmpty(); }
  renderSessionList();
  renderSummary();
}

/* 嵌入 index.html 时切换到顶层标签；独立页无 showTab 时给出提示 */
function gotoTab(name){
  if(typeof window.showTab === "function") window.showTab(name);
  else addError("该视图仅在 startWorld 主程序中可用");
}

/* 右侧「对话摘要」：从当前会话、附件、专家与文件夹工作区读取真实数据 */
function renderSummary(){
  const artEl = document.getElementById("sum-artifacts"), skEl = document.getElementById("sum-skills"), fEl = document.getElementById("sum-files");
  if(!artEl) return;
  // 对话产物：当前会话用户消息里出现过的附件名 + 已导入文件夹文件
  const names = new Set();
  for(const m of history){
    if(m.role === "user"){
      const t = typeof m.content === "string" ? m.content : (m.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(" ");
      const mm = t.match(/\[附件[:：]([^\]]+)\]/g) || [];
      mm.forEach(x=> names.add(x.replace(/^\[附件[:：]\s*/,"").replace(/\]$/,"")));
    }
  }
  if(typeof FS_MEM !== "undefined" && FS_MEM){
    for(const [p] of FS_MEM) names.add(p.split("/").pop());
  }
  if(!names.size){
    artEl.innerHTML = '<div class="sum-empty">对话中产生的文件会显示在这里</div>';
  }else{
    artEl.innerHTML = "";
    [...names].slice(0, 8).forEach(n=>{
      const it = document.createElement("div"); it.className = "sum-item";
      const ext = (n.split(".").pop()||"").toLowerCase();
      const ico = /^(png|jpg|jpeg|gif|webp)$/.test(ext) ? "▧" : /^(pdf)$/.test(ext) ? "▤" : /^(xlsx?|csv)$/.test(ext) ? "▦" : "▤";
      it.innerHTML = '<span class="sum-ico">' + ico + '</span><span class="sum-txt"></span>';
      it.querySelector(".sum-txt").textContent = n;
      it.title = n;
      artEl.appendChild(it);
    });
  }
  // 技能：当前召唤的专家 + 自定义专家
  skEl.innerHTML = "";
  if(ACTIVE_EXPERT){
    skEl.innerHTML += '<div class="sum-skill on"><span class="sk-dot"></span><span></span></div>';
    skEl.lastChild.querySelector("span:last-child").textContent = expTitle(ACTIVE_EXPERT);
  }
  if(typeof CUSTOM_EXPERTS !== "undefined" && CUSTOM_EXPERTS.length){
    skEl.innerHTML += '<div class="sum-skill"><span class="sk-dot" style="background:var(--faint)"></span><span>自定义专家 ' + CUSTOM_EXPERTS.length + ' 位</span></div>';
  }
  if(!skEl.children.length) skEl.innerHTML = '<div class="sum-empty">召唤专家后显示在这里</div>';
  // 最近文件：浏览器文件夹工作区根目录 + 服务端工作目录
  fEl.innerHTML = "";
  const recent = [];
  if(typeof FS_LABEL !== "undefined" && FS_LABEL) recent.push(["◈ 文件夹工作区", FS_LABEL]);
  if(typeof workDir !== "undefined" && workDir) recent.push(["▤ 工作目录", workDir]);
  if(!recent.length){ fEl.innerHTML = '<div class="sum-empty">选择文件夹后可浏览文件</div>'; }
  else recent.forEach(([k,v])=>{
    const it = document.createElement("div"); it.className = "sum-item";
    it.innerHTML = '<span class="sum-ico">▤</span><span class="sum-txt"></span>';
    it.querySelector(".sum-txt").textContent = v;
    it.title = k + "：" + v;
    it.onclick = ()=> document.getElementById("folder-btn")?.click();
    fEl.appendChild(it);
  });
}

/* ---------- 专家召唤（读取本机 WorkBuddy 专家包，静态数据 experts-data.js） ----------
   用户点工具栏「🎭 召唤专家」，从已安装的专家包里选一位，其提示词作为角色设定注入
   每次请求的 system 消息最前面。专家随会话持久化；可随时取消回到默认助手。 */
const EXPERT_KEY = "ps_custom_experts_v1";            // 用户自定义专家（localStorage）
let EXPERT_LIST = [];                                 // 内置专家（来自 STARTWORLD_EXPERTS）
let CUSTOM_EXPERTS = [];                              // 自定义专家
let ACTIVE_EXPERT = null;                             // 当前召唤的专家 {id,name,profession,prompt,...}
try{ EXPERT_LIST = (window.STARTWORLD_EXPERTS && window.STARTWORLD_EXPERTS.experts) || []; }catch{}
try{ CUSTOM_EXPERTS = JSON.parse(localStorage.getItem(EXPERT_KEY) || "[]"); }catch{ CUSTOM_EXPERTS = []; }
function saveCustomExperts(){ try{ localStorage.setItem(EXPERT_KEY, JSON.stringify(CUSTOM_EXPERTS)); }catch{} }
function allExperts(){ return EXPERT_LIST.concat(CUSTOM_EXPERTS); }
function findExpert(id){ return allExperts().find(e => e.id === id) || null; }
const EXP_CATS = ["全部","产品","技术","运营","内容","法务","其他"];
function expCat(e){
  const s = [e.name, e.displayName, e.displayNameEn, e.profession, e.description].join(" ").toLowerCase();
  if(/专利|patent|法律|law|知产|知识产权|合规/.test(s)) return "法务";
  if(/产品|product|\bpm\b|创业|startup|opc|司南|知识/.test(s)) return "产品";
  if(/技术|engineer|开发|code|c\+\+|cpp|python|rag|全栈|架构|\bdev\b|programming|light/.test(s)) return "技术";
  if(/运营|operation|market|营销|增长|抖音|douyin|电商|ecommerce|seo|投放|短视频/.test(s)) return "运营";
  if(/内容|content|文案|写作|write|短剧|drama|storyboard|剧本|创作/.test(s)) return "内容";
  return "其他";
}
function expTitle(e){
  const d = (e.displayName || "").trim(), n = (e.name || "").trim();
  if(d && d !== n && !/^[a-z0-9_-]+$/i.test(d)) return d;
  const en = (e.displayNameEn || "").trim();
  if(en && !/^[a-z0-9_-]+$/i.test(en)) return en;
  const base = /[\u4e00-\u9fa5]/.test(d) ? d : (n || d);
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase()).trim() || n;
}
function expMark(e){
  const t = expTitle(e);
  return /[\u4e00-\u9fa5]/.test(t) ? t.slice(0, 1) : t.slice(0, 2).toUpperCase();
}
function expertBadgeText(){ return ACTIVE_EXPERT ? expTitle(ACTIVE_EXPERT) : ""; }
function setActiveExpert(id, persist){
  ACTIVE_EXPERT = id ? findExpert(id) : null;
  const b = document.getElementById("expert-btn");
  if(b){
    b.textContent = ACTIVE_EXPERT ? "◈ " + expertBadgeText() : "◇ 召唤专家";
    b.className = ACTIVE_EXPERT ? "expert-on" : "";
    b.title = ACTIVE_EXPERT ? `当前专家：${expertBadgeText()}（${ACTIVE_EXPERT.profession}）— 点击更换或取消` : "从本机已安装的专家包中召唤一位专家协助";
  }
  if(persist !== false) saveSession();
  if(typeof renderSummary === "function") renderSummary();
}

/* ---------- 浏览器文件夹工作区（File System Access API，纯客户端） ----------
   用户点工具栏「📂 文件夹」选一个本地文件夹，浏览器拿到 FileSystemDirectoryHandle：
   ① 递归遍历把文本/图片/文档批量加入对话附件；② 通过 postMessage 桥接把句柄能力
   注入沙盒 JS 的 window.fs.*，让 browser 工具能真实读写这个文件夹（含写回）。
   句柄只留在浏览器内存，刷新后需重新选（避免持久化带来的授权残留）。降级模式
   用 <input webkitdirectory> 只读选择，不能写回。 */
const FS_TOKEN = Math.random().toString(36).slice(2) + Date.now().toString(36);
const FS_MAX_FILES = 200, FS_MAX_BYTES = 24 * 1024 * 1024, FS_MAX_DEPTH = 6;
let FS_DIR = null;                 // FileSystemDirectoryHandle（授权目录根）
let FS_MODE = null;                // "readwrite" | "read"
let FS_LABEL = "";                 // 面板显示名
let FS_MEM = null;                 // 降级模式：Map<相对路径, {file, kind}>，只读

function fsParts(p){
  const parts = String(p == null ? "" : p).replace(/\\/g, "/").split("/").filter(x => x && x !== ".");
  if(parts.some(x => x === "..")) throw new Error("路径不允许 .. 越界（仅限所选文件夹内）");
  return parts;
}
async function fsWalkDir(parts, create){
  let dir = FS_DIR;
  for(const seg of parts) dir = await dir.getDirectoryHandle(seg, create ? {create:true} : undefined);
  return dir;
}
/* 沙盒 fs 操作的唯一执行入口：所有路径相对所选文件夹根，写操作受 readwrite 授权约束 */
async function fsOp(op, args){
  args = args || [];
  const mem = !FS_DIR && FS_MEM;                 // 降级模式：从内存虚拟目录读
  if(!FS_DIR && !FS_MEM) throw new Error("尚未选择文件夹：请点聊天栏的「📂 文件夹」按钮选择要处理的文件夹");
  if(op === "info") return {name: FS_DIR ? FS_DIR.name : FS_LABEL, mode: FS_MODE, label: FS_LABEL};
  if(op === "list"){
    const parts = fsParts(args[0]);
    if(mem){
      const prefix = parts.length ? parts.join("/") + "/" : "";
      const seen = new Set(), out = [];
      for(const [p, rec] of FS_MEM){
        if(!p.startsWith(prefix)) continue;
        const rest = p.slice(prefix.length);
        const slash = rest.indexOf("/");
        if(slash >= 0){ const d = rest.slice(0, slash); if(!seen.has(d)){ seen.add(d); out.push({name:d, kind:"directory", size:null}); } }
        else out.push({name:rest, kind:rec.kind || "file", size:rec.file ? rec.file.size : null});
      }
      return out;
    }
    const dir = await fsWalkDir(parts, false);
    const out = [];
    for await (const [name, h] of dir.entries()){
      let size = null;
      if(h.kind === "file"){ try{ size = (await h.getFile()).size; }catch{} }
      out.push({name, kind: h.kind, size});
    }
    return out;
  }
  if(op === "read" || op === "readBase64" || op === "exists"){
    const parts = fsParts(args[0]);
    if(!parts.length) throw new Error("请给出文件路径");
    const key = parts.join("/");
    let f;
    if(mem){
      const rec = FS_MEM.get(key);
      if(!rec){ if(op === "exists") return false; throw new Error("找不到文件：" + args[0]); }
      f = rec.file;
    }else{
      const name = parts.pop();
      const dir = await fsWalkDir(parts, false);
      let fh;
      try{ fh = await dir.getFileHandle(name); }
      catch(e){ if(op === "exists") return false; throw new Error("找不到文件：" + args[0]); }
      f = await fh.getFile();
    }
    if(op === "exists") return true;
    if(op === "readBase64") return await new Promise((res, rej)=>{
      const r = new FileReader();
      r.onload = ()=> res(String(r.result).split(",")[1] || "");
      r.onerror = ()=> rej(new Error("读取失败"));
      r.readAsDataURL(f);
    });
    return await f.text();
  }
  if(op === "write" || op === "append" || op === "mkdir" || op === "remove"){
    if(FS_MODE !== "readwrite")
      throw new Error("当前文件夹为只读授权（降级模式不支持写回）。请用 Chrome/Edge 重新选择文件夹并允许编辑。");
    const parts = fsParts(args[0]);
    if(!parts.length) throw new Error("请给出目标路径");
    const name = parts.pop();
    const dir = await fsWalkDir(parts, true);
    if(op === "mkdir"){ await dir.getDirectoryHandle(name, {create:true}); return {ok:true}; }
    if(op === "remove"){
      await dir.removeEntry(name, {recursive: args[1] === true || args[1] === "recursive"});
      return {ok:true};
    }
    const fh = await dir.getFileHandle(name, {create:true});
    let text = String(args[1] == null ? "" : args[1]);
    if(op === "append"){
      let old = "";
      try{ old = await (await fh.getFile()).text(); }catch{}
      text = old + text;
    }
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
    return {ok:true, bytes: text.length};
  }
  throw new Error("未知的 fs 操作：" + op);
}
/* 全局桥接：沙盒 iframe 发来的 fs 请求在这里用真实目录句柄执行，再把结果回传 */
window.addEventListener("message", async e=>{
  const d = e.data;
  if(!d || d.__fsreq !== 1 || d.token !== FS_TOKEN) return;
  const reply = (ok, value)=>{ try{ e.source.postMessage({__fsres:1, id:d.id, ok, value}, "*"); }catch{} };
  try{ reply(true, await fsOp(d.op, d.args)); }
  catch(err){ reply(false, String(err && err.message || err)); }
});

/* ---------- 工作目录 ---------- */
let workDir = localStorage.getItem("ps_workdir") || "C:\\Users\\WYZ";
try{ localStorage.setItem("ps_workdir", workDir); }catch{}

/* ---------- 客户端环境（浏览器采集，非服务端） ----------
   用户问「本机环境/系统/浏览器/CPU/内存/屏幕/显卡」时以这里为准。
   浏览器沙箱无法得知客户端 Python 版本/已装软件，这类信息如实说明拿不到。 */
let _clientEnv = null;
function clientEnv(){
  if(_clientEnv) return _clientEnv;
  const g = (fn, d)=>{ try{ const v = fn(); return (v===undefined || v===null || v==="") ? d : v; }catch{ return d; } };
  const nav = navigator, scr = screen;
  const uad = nav.userAgentData || {};                       // Chromium 的 UA-CH；Firefox/Safari 无
  const brands = (uad.brands || []).map(b=>`${b.brand} ${b.version}`).join("、");
  let gpu = g(()=>{
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl") || c.getContext("experimental-webgl");
    if(!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  }, null);
  let os = g(()=>uad.platform, "");
  if(!os){
    const ua = nav.userAgent || "";
    if(/Windows NT 10\.0/.test(ua)) os = "Windows 10/11";
    else if(/Windows/.test(ua)) os = "Windows";
    else if(/Android/.test(ua)) os = "Android";
    else if(/iPhone|iPad|iPod/.test(ua)) os = "iOS";
    else if(/Mac OS X|Macintosh/.test(ua)) os = "macOS";
    else if(/Linux/.test(ua)) os = "Linux";
    else os = "未知";
  }
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection || {};
  const dpr = g(()=>window.devicePixelRatio, 1);
  _clientEnv = {
    os,
    browser: brands || g(()=>nav.userAgent, "未知"),
    platform: g(()=>nav.platform, "未知"),
    mobile: g(()=>uad.mobile, /Android|iPhone|iPad|Mobile/i.test(nav.userAgent||"")),
    cores: g(()=>nav.hardwareConcurrency, "未知"),
    memory: g(()=>nav.deviceMemory ? nav.deviceMemory + " GB（浏览器上报的粗略档位）" : null, "浏览器未上报"),
    gpu: gpu || "浏览器未上报（WebGL 不可用）",
    screen: `${g(()=>scr.width,"?")}×${g(()=>scr.height,"?")}（可用 ${g(()=>scr.availWidth,"?")}×${g(()=>scr.availHeight,"?")}，色深 ${g(()=>scr.colorDepth,"?")} 位）`,
    viewport: `${g(()=>window.innerWidth,"?")}×${g(()=>window.innerHeight,"?")}`,
    dpr,
    zoom: Math.round((1/dpr)*100) + "%（浏览器缩放估算）",
    lang: g(()=>nav.language, "未知"),
    langs: g(()=>(nav.languages||[]).join(", "), ""),
    tz: g(()=>Intl.DateTimeFormat().resolvedOptions().timeZone, "未知"),
    theme: document.documentElement && matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "深色" : "浅色/未指定",
    touch: g(()=>nav.maxTouchPoints, 0),
    online: g(()=>nav.onLine, "未知"),
    net: g(()=>conn.effectiveType, null) ? `${conn.effectiveType}${conn.downlink ? "，下行约 "+conn.downlink+" Mbps" : ""}` : "浏览器未上报",
    ua: g(()=>nav.userAgent, "")
  };
  return _clientEnv;
}
/* 本机探针：浏览器沙箱拿不到系统级 CPU/内存占用，改由客户端本机的小探针提供。
   浏览器直接读自己电脑的 127.0.0.1:8765（= 客户端本机，不是服务端），数据不经服务端中转。
   未启动探针时如实标注不可用，让模型说明而非编造。 */
let _clientProbe = null;
const PROBE_ORIGIN = "http://127.0.0.1:8765";
async function pollClientProbe(){
  try{
    const r = await fetch(PROBE_ORIGIN + "/sysinfo", {cache:"no-store", signal: AbortSignal.timeout(2000)});
    if(!r.ok) return;
    const j = await r.json();
    if(j && j.ok) _clientProbe = j;
    updateProbeBtn();
  }catch{ updateProbeBtn(); }
}
function saveBlob(text, name, type){
  const url = URL.createObjectURL(new Blob([text], {type:type || "text/plain;charset=utf-8"}));
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 5000);
}
function downloadProbeScript(){ saveBlob(PROBE_PS, "client-probe.ps1"); }
/* 一键安装器：把探针脚本以 base64 内嵌进 .cmd，双击即自动安装为开机自启的后台探针。
   用户只需下载并双击一次，以后开机自动运行，无需每次手动开窗口。 */
function downloadProbeInstaller(){
  const b64 = btoa(unescape(encodeURIComponent(PROBE_PS)));
  const cmd = '@echo off\r\nchcp 65001 >nul\r\n'
    + 'title startWorld 本机探针 - 一键安装\r\n'
    + 'echo 正在安装 startWorld 本机探针（仅监听 127.0.0.1，不上传数据）...\r\n'
    + 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$b=\'' + b64
    + '\';$s=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b));'
    + '$p=Join-Path $env:TEMP \'sw-probe-install.ps1\';[IO.File]::WriteAllText($p,$s,[Text.Encoding]::UTF8);'
    + '& $p -Install"\r\n'
    + 'echo.\r\nset /p _=安装完成，按回车关闭本窗口...\r\n';
  saveBlob(cmd, "一键安装本机探针.cmd", "application/octet-stream");
}
function uninstallProbe(){
  const p = "http://127.0.0.1:" + (PROBE_ORIGIN.match(/:(\d+)$/)?.[1] || "8765");
  downloadProbeScript();
  alert("已下载 client-probe.ps1（卸载脚本）。\n\n在本机 PowerShell 中运行：\n  powershell -ExecutionPolicy Bypass -File .\\client-probe.ps1 -Uninstall\n\n这会移除开机自启；正在运行的实例在下次注销后停止。\n（当前探针地址：" + p + "/sysinfo）");
}
const PROBE_PS = `# startWorld local probe - runs on THIS computer (the one with the browser).
# GET  /sysinfo -> real CPU/RAM/disk/GPU of this machine (browser sandbox cannot read these)
# POST /exec    -> run a PowerShell command ON THIS MACHINE, return {ok,exit,output,error}
# -Install   : copy to LOCALAPPDATA, register hidden logon autostart, start now
# -Uninstall : remove the logon autostart entry
# Loopback only. Executes only commands sent by the local chat page; uploads nothing.
param([int]$Port = 8765, [switch]$Install, [switch]$Uninstall)
$ErrorActionPreference = 'Stop'
function Get-ProbeDest { return (Join-Path $env:LOCALAPPDATA 'startWorld\\Probe\\client-probe.ps1') }
function Get-ProbeVbs { return (Join-Path ([Environment]::GetFolderPath('Startup')) 'startWorld-probe.vbs') }
function Stop-OldProbe {
    param([int]$Port)
    $ids = @()
    try {
        $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
        if ($conns) { $ids += $conns.OwningProcess }
    } catch {}
    try {
        $procs = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -match 'client-probe[.]ps1' }
        if ($procs) { $ids += $procs.ProcessId }
    } catch {}
    $ids = @($ids | Sort-Object -Unique)
    foreach ($procId in $ids) {
        if ($procId -and $procId -ne $PID) { try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch {} }
    }
    return $ids.Count
}
function Test-ProbeExec {
    param([int]$Port)
    try {
        $wc = New-Object System.Net.WebClient; $wc.Proxy = $null
        $txt = $wc.DownloadString('http://127.0.0.1:' + $Port + '/sysinfo')
        $j = $txt | ConvertFrom-Json
        return [bool]$j.has_exec
    } catch { return $false }
}
function Install-Probe {
    $dest = Get-ProbeDest
    $dir = Split-Path -Parent $dest
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $src = if ($PSCommandPath) { $PSCommandPath } else { $MyInvocation.MyCommand.Path }
    Copy-Item -LiteralPath $src -Destination $dest -Force
    $vbs = Get-ProbeVbs
    $arg = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $dest + '" -Port ' + $Port
    $vbsRun = 'ws.Run "powershell.exe ' + $arg.Replace('"', '""') + '", 0, False'
    $lines = @('Set ws = CreateObject("WScript.Shell")', $vbsRun)
    Set-Content -LiteralPath $vbs -Value $lines -Encoding ASCII
    $stopped = Stop-OldProbe -Port $Port
    Start-Sleep -Milliseconds 400
    Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',('"'+$dest+'"'),'-Port',([string]$Port)) -WindowStyle Hidden
    $okExec = $false
    for ($i=0; $i -lt 12; $i++) { Start-Sleep -Milliseconds 500; if (Test-ProbeExec -Port $Port) { $okExec = $true; break } }
    Write-Host 'INSTALLED'
    Write-Host ('Script   : ' + $dest)
    Write-Host ('Autostart: ' + $vbs)
    Write-Host ('Endpoint : http://127.0.0.1:' + $Port + '/sysinfo')
    Write-Host ('OldProcs : ' + $stopped)
    if ($okExec) { Write-Host 'VERIFY   : OK - /exec supported' } else { Write-Host 'VERIFY   : FAILED - probe not answering; check port' }
}
function Uninstall-Probe {
    $vbs = Get-ProbeVbs
    if (Test-Path -LiteralPath $vbs) { Remove-Item -LiteralPath $vbs -Force }
    Write-Host 'UNINSTALLED autostart. Running instance stops at next logoff.'
}
if ($Install) { Install-Probe; exit }
if ($Uninstall) { Uninstall-Probe; exit }
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
$listener.Start()
Write-Host "startWorld probe ready: http://127.0.0.1:$Port/sysinfo | POST /exec  (Ctrl+C to stop)"
$cpuCounter = $null
try { $cpuCounter = [System.Diagnostics.PerformanceCounter]::new('Processor', '% Processor Time', '_Total'); [void]$cpuCounter.NextValue() } catch {}

function Invoke-ClientCommand {
    param([string]$Command, [int]$TimeoutSec)
    if ([string]::IsNullOrWhiteSpace($Command)) {
        return (([ordered]@{ ok = $false; exit = -1; output = ''; error = 'empty command' }) | ConvertTo-Json -Compress)
    }
    if ($TimeoutSec -lt 1) { $TimeoutSec = 60 }
    if ($TimeoutSec -gt 300) { $TimeoutSec = 300 }
    $output = ''; $errText = ''; $exitCode = 0
    # 直接在探针进程内同步执行：Start-Job 与子进程 -EncodedCommand/-File 在隐藏后台进程里都不可靠
    # （job 报"后台进程报告了一个错误"，子进程 -EncodedCommand 报参数用法错误）。
    # 超时由前端 runTool 的 AbortSignal.timeout 兜底：浏览器断开后探针读到 EOF 会继续服务下一条连接。
    $ErrorActionPreference = 'Continue'
    try {
        $output = (Invoke-Expression -Command ([string]$Command) 2>&1 | Out-String).TrimEnd()
        if ($global:LASTEXITCODE -is [int] -and $global:LASTEXITCODE -ne 0) { $exitCode = $global:LASTEXITCODE }
    } catch {
        $errText = $_.Exception.Message; $exitCode = 1
    }
    return (([ordered]@{ ok = ($exitCode -eq 0); exit = $exitCode; output = $output; error = $errText }) | ConvertTo-Json -Compress -Depth 4)
}

function Get-SysInfo {
    $cpu     = if ($cpuCounter) { [math]::Round($cpuCounter.NextValue(), 1) } else { -1 }
    $os      = Get-CimInstance Win32_OperatingSystem
    $cs      = Get-CimInstance Win32_ComputerSystem
    $cpuName = (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
    $totalMB = [math]::Round($os.TotalVisibleMemorySize / 1024, 0)
    $freeMB  = [math]::Round($os.FreePhysicalMemory / 1024, 0)
    $usedMB  = $totalMB - $freeMB
    $memPct  = if ($totalMB -gt 0) { [math]::Round(100 * $usedMB / $totalMB, 1) } else { 0 }
    $top = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 | ForEach-Object {
        [pscustomobject]@{ name = $_.ProcessName; mb = [math]::Round($_.WorkingSet64 / 1MB, 0) }
    })
    $gpu  = @(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Virtual|Basic Render|Miracast' } | ForEach-Object { $_.Name }) -join ' / '
    $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
    $obj = [ordered]@{
        ok = $true; has_exec = $true; ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'); os = $os.Caption
        cpu_name = $cpuName; cpu_pct = $cpu; cores = $cs.NumberOfLogicalProcessors
        ram_total_gb = [math]::Round($totalMB / 1024, 1); ram_used_gb = [math]::Round($usedMB / 1024, 1)
        ram_free_gb = [math]::Round($freeMB / 1024, 1); ram_pct = $memPct; gpu = $gpu
        disk_c_free_gb = if ($disk) { [math]::Round($disk.FreeSpace / 1GB, 1) } else { -1 }
        disk_c_total_gb = if ($disk) { [math]::Round($disk.Size / 1GB, 1) } else { -1 }
        top_processes = $top
    }
    return ($obj | ConvertTo-Json -Compress -Depth 4)
}
$crlf = [char]13 + [char]10
while ($true) {
    $client = $listener.AcceptTcpClient()
    try {
        $stream = $client.GetStream()
        $ms = [System.IO.MemoryStream]::new()
        $buf = New-Object byte[] 4096
        $headEnd = -1; $cl = 0
        for ($pass = 0; $pass -lt 500; $pass++) {
            $n = $stream.Read($buf, 0, $buf.Length)
            if ($n -gt 0) { $ms.Write($buf, 0, $n) }
            $all = $ms.ToArray()
            if ($headEnd -lt 0 -and $all.Length -ge 4) {
                for ($i = 0; $i -le $all.Length - 4; $i++) {
                    if ($all[$i] -eq 13 -and $all[$i+1] -eq 10 -and $all[$i+2] -eq 13 -and $all[$i+3] -eq 10) { $headEnd = $i + 4; break }
                }
                if ($headEnd -gt 0) {
                    $ht = [System.Text.Encoding]::ASCII.GetString($all, 0, $headEnd)
                    $mm = [regex]::Match($ht, '(?im)^Content-Length:\s*(\d+)')
                    if ($mm.Success) { $cl = [int]$mm.Groups[1].Value }
                }
            }
            if ($headEnd -gt 0 -and ($all.Length - $headEnd) -ge $cl) { break }
            if ($n -eq 0) { break }
        }
        $all = $ms.ToArray()
        if ($headEnd -lt 0) { $headEnd = 0 }
        $ht = if ($headEnd -gt 0) { [System.Text.Encoding]::ASCII.GetString($all, 0, $headEnd) } else { '' }
        $first = $ht.Split([char]10)[0].TrimEnd([char]13)
        $isOpt = $first.StartsWith('OPTIONS')
        $isExec = $first -match '(?i)POST\s+/exec'
        $body = ''
        if ($isExec) {
            $bodyBytes = New-Object byte[] 0
            if ($all.Length -gt $headEnd) {
                $bl = $all.Length - $headEnd
                $bodyBytes = New-Object byte[] $bl
                [Array]::Copy($all, $headEnd, $bodyBytes, 0, $bl)
            }
            $bodyText = [System.Text.Encoding]::UTF8.GetString($bodyBytes)
            $command = ''; $to = 60
            try {
                $j = $bodyText | ConvertFrom-Json
                $command = [string]$j.command
                if ($null -ne $j.timeout) { $to = [int]$j.timeout }
            } catch {}
            $body = Invoke-ClientCommand -Command $command -TimeoutSec $to
        } elseif (-not $isOpt) {
            $body = Get-SysInfo
        }
        $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
        $status = if ($isOpt) { '204 No Content' } else { '200 OK' }
        $headLines = @(
            "HTTP/1.1 $status", 'Content-Type: application/json; charset=utf-8',
            "Content-Length: $($bytes.Length)", 'Access-Control-Allow-Origin: *',
            'Access-Control-Allow-Methods: GET, POST, OPTIONS', 'Access-Control-Allow-Headers: *',
            'Access-Control-Allow-Private-Network: true', 'Cache-Control: no-store', 'Connection: close'
        )
        $head = ($headLines -join $crlf) + $crlf + $crlf
        $hb = [System.Text.Encoding]::ASCII.GetBytes($head)
        $stream.Write($hb, 0, $hb.Length)
        if ($bytes.Length) { $stream.Write($bytes, 0, $bytes.Length) }
        $stream.Flush()
    } catch { Write-Host ("request error: " + $_.Exception.Message) } finally { $client.Close() }
}
`;
function initProbeButton(){
  const stop = document.getElementById("stop");
  if(!stop || document.getElementById("probe-btn")) return;
  const b = document.createElement("button");
  b.id = "probe-btn";
  b.onclick = showProbeDialog;
  stop.parentNode.insertBefore(b, stop);
  updateProbeBtn();
}
function showProbeDialog(){
  const p = _clientProbe;
  const outdated = !!(p && !p.has_exec);          // 旧版探针：只报系统信息，不能执行命令
  const box = document.createElement("div");
  box.className = "probe-modal";
  const inner = document.createElement("div");
  inner.className = "probe-modal__card";
  let cpuLine = p
    ? `CPU <b>${p.cpu_pct < 0 ? "—" : p.cpu_pct + "%"}</b> · 内存 <b>${p.ram_used_gb}/${p.ram_total_gb} GB（${p.ram_pct}%）</b>`
    : "未连接 —— 浏览器出于安全限制读不到系统级 CPU / 内存占用";
  inner.innerHTML =
    `<div class="probe-modal__head"><span class="probe-modal__dot ${p?"on":""}"></span>` +
    `<b>${outdated ? "本机探针为旧版（需升级）" : p ? "本机探针已连接" : "本机探针未连接"}</b>` +
    `<button class="probe-modal__x" title="关闭">✕</button></div>` +
    `<p class="probe-modal__stat">${cpuLine}</p>` +
    (outdated
       ? `<p class="probe-modal__desc">检测到<strong>旧版探针</strong>：能读 CPU/内存，但<strong>不支持在本机执行命令</strong>（所以 AI 查软件/文件会失败）。请下载<strong>最新版一键安装器</strong>并双击——它会自动关掉旧进程、覆盖为新版并验证，装好后 AI 就能真正执行本机命令。</p>`
       : p ? `<p class="probe-modal__ok">✅ AI 现在能读到你这台电脑的真实 CPU、内存、进程与磁盘数据，也能在本机执行命令，且数据不经过服务端。</p>`
       : `<p class="probe-modal__desc">浏览器沙箱无法读取系统级资源、也无法执行本机命令。只需在你自己的电脑上<strong>安装一次</strong>：下载一键安装器并双击，它会自动注册为开机自启的后台探针（隐藏运行、只监听 127.0.0.1:8765、不上传任何数据）。以后开机自动工作，AI 就能读到真实数值并在本机执行命令。<br><strong>⚠️ 探针是按电脑安装的：</strong>换一台电脑访问时，那台电脑也要单独安装一次，否则本机命令不会执行（本页检测到的是<strong>当前这台电脑</strong>的状态）。</p>`) +
    `<div class="probe-modal__btns"></div>` +
    `<p class="probe-modal__foot">不使用探针也不会编造：浏览器读不到的信息，AI 会如实说明。</p>`;
  const btns = inner.querySelector(".probe-modal__btns");
  const mk = (label, fn, primary)=>{
    const x = document.createElement("button");
    x.textContent = label;
    x.className = primary ? "probe-modal__go" : "";
    x.onclick = fn; btns.appendChild(x);
  };
  if(!p || outdated){
    mk(outdated ? "⬇ 下载最新版一键安装器（覆盖升级）" : "⬇ 下载一键安装器（推荐）", ()=>{ downloadProbeInstaller(); box.remove(); }, true);
    if(!outdated) mk("下载脚本手动运行", ()=>{ downloadProbeScript(); box.remove(); });
  }else{
    mk("立即刷新", ()=>{ pollClientProbe(); box.remove(); }, true);
  }
  mk("卸载 / 关闭", ()=>{ uninstallProbe(); box.remove(); });
  inner.querySelector(".probe-modal__x").onclick = ()=> box.remove();
  box.onclick = e=>{ if(e.target === box) box.remove(); };
  box.appendChild(inner);
  document.body.appendChild(box);
}
function updateProbeBtn(){
  const b = document.getElementById("probe-btn");
  if(!b) return;
  const outdated = !!(_clientProbe && !_clientProbe.has_exec);
  b.textContent = outdated ? "🖥 探针需升级" : _clientProbe ? "🖥 设备已连接" : "🖥 设备";
  b.className = outdated ? "outdated" : _clientProbe ? "connected" : "";
  b.title = outdated ? "旧版探针不支持执行命令，点击下载最新版覆盖升级"
           : _clientProbe ? "本机探针已连接，点击查看详情" : "点击安装本机探针，让 AI 读到真实 CPU/内存并执行命令";
}
function probeBlock(){
  const p = _clientProbe;
  if(!p) return "\n- 系统级实时资源：不可用（浏览器无法读取；客户端未安装本机探针）——用户问 CPU/内存占用时如实说明，并引导其点击顶部「🖥 设备」按钮下载一键安装器（自动开机自启、不上传数据），不要编造，也不要拿服务端的值当客户端的。";
  const top = (p.top_processes||[]).slice(0,6).map(x=>`${x.name} ${x.mb}MB`).join("、");
  return `\n\n【客户端本机实时资源（由用户电脑上运行的本机探针实测，权威）】
- 系统：${p.os||"?"}；CPU：${p.cpu_name||"?"}（${p.cores||"?"} 核），当前占用 ${p.cpu_pct??"?"}%
- 物理内存：已用 ${p.ram_used_gb??"?"} GB / 共 ${p.ram_total_gb??"?"} GB（${p.ram_pct??"?"}%），可用 ${p.ram_free_gb??"?"} GB
- C 盘：可用 ${p.disk_c_free_gb??"?"} GB / 共 ${p.disk_c_total_gb??"?"} GB
- 显卡：${p.gpu||"?"}
- 占用内存前几的进程：${top||"未知"}
- 采样时间：${p.ts||"?"}
- 本机命令执行（exec 带 "target":"client"）：${p.has_exec ? "✅ 可用——可在用户电脑上真实运行命令查询软件/文件/进程" : "⚠️ 探针版本较旧，请引导用户点顶部「🖥 设备」重装最新版"}`;
}
function clientEnvBlock(){
  const e = clientEnv();
  return `\n\n【客户端环境（由用户浏览器实时采集，代表用户当前设备，不是服务端宿主机）】
- 操作系统：${e.os}
- 浏览器：${e.browser}
- 平台：${e.platform}${e.mobile ? "（移动设备）" : ""}
- CPU 逻辑核心：${e.cores}
- 设备内存：${e.memory}
- 显卡/GPU：${e.gpu}
- 屏幕分辨率：${e.screen}
- 窗口可视区域：${e.viewport}，设备像素比 ${e.dpr}，缩放约 ${e.zoom}
- 语言：${e.lang}${e.langs ? "（偏好：" + e.langs + "）" : ""}
- 时区：${e.tz}
- 配色偏好：${e.theme}；触屏点数：${e.touch}；在线：${e.online}
- 网络：${e.net}
（浏览器能直接采集的就是以上这些。Python 版本、已安装软件、本地文件等浏览器读不到——这类要用 exec 带 "target":"client" 在这台电脑上真实执行来查询，不要只列命令给用户，也不要拿服务端的值冒充。）${probeBlock()}
【浏览器文件夹工作区】${FS_DIR || FS_MEM ? `已授权「${FS_LABEL}」（${FS_MODE === "readwrite" ? "可读写：browser 沙盒可用 window.fs 读写并保存回该文件夹" : "只读降级：可 fs.list/fs.read，写回会报错"}）。处理该文件夹数据优先用 browser 工具的 fs API。` : "未授权：用户尚未点「📂 文件夹」选择文件夹。若任务需要处理某个本地文件夹，先让用户点该按钮授权。"}`;
}
function sysPrompt(){
  const expert = ACTIVE_EXPERT
    ? `\n\n【当前召唤的专家角色 — 你必须以该专家身份作答，其专业设定优先级高于下面的通用助手设定；但工具调用规则、能力边界纠错规则仍然生效】\n专家：${ACTIVE_EXPERT.displayName || ACTIVE_EXPERT.name}（${ACTIVE_EXPERT.profession}）\n—— 以下是该专家的完整角色设定，严格遵循 ——\n${ACTIVE_EXPERT.prompt}\n—— 角色设定结束 ——\n`
    : "";
  return SYS_PROMPT + expert + clientEnvBlock() + `\n- 当前工作目录：${workDir}（这是【服务端宿主机】上 exec 命令的默认执行目录，仅代表服务端；相对路径基于它；操作其他位置用绝对路径，或建议用户用界面上的「📁 工作目录」按钮切换）`;
}

/* ---------- 文件上传 ---------- */
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|log|xml|yaml|yml|ini|toml|tex|srt|lrc|py|js|ts|jsx|tsx|html|htm|css|sql|bat|ps1|sh|c|h|cpp|hpp|java|kt|go|rs|rb|php|swift|m)$/i;
const DOC_EXT = /\.(docx|pdf|xlsx|xlsm)$/i;
let pending = [];   // {id, name, kind:"image"|"text"|"doc", dataUri?, text?, error?, status?}

function renderAttach(){
  if(!pending.length){ attachbarEl.hidden = true; attachbarEl.innerHTML = ""; return; }
  attachbarEl.hidden = false;
  attachbarEl.innerHTML = "";
  for(const a of pending){
    const chip = document.createElement("span");
    chip.className = "chip-file" + (a.error ? " bad" : "");
    const icon = a.kind === "image" ? "🖼" : (a.kind === "doc" ? "📄" : "📝");
    chip.innerHTML = `<span class="ficon">${icon}</span><span class="fname"></span><span class="fstat"></span><span class="fx" title="移除">×</span>`;
    chip.querySelector(".fname").textContent = a.name;
    chip.querySelector(".fstat").textContent = a.error ? "✗ " + a.error : (a.status || "✓");
    chip.querySelector(".fx").onclick = ()=>{ pending = pending.filter(x=>x!==a); renderAttach(); };
    attachbarEl.appendChild(chip);
  }
  toBottom();
}

function readFileAs(file, mode){
  return new Promise((res, rej)=>{
    const r = new FileReader();
    r.onload = ()=> res(r.result);
    r.onerror = ()=> rej(new Error("读取失败"));
    if(mode === "datauri") r.readAsDataURL(file);
    else r.readAsText(file, "utf-8");
  });
}

/* Qwen-Image 2.1 兼容：它的输出常是 RGBA 透明 PNG / 原生 2K 大图。
   发给视觉编码器前统一压平成白底、限制最长边 ≤2048：
   透明通道在部分视觉栈里会被按黑底解码成大片黑块，白底压平与古籍/文档场景也更匹配；
   超大图等比缩小，避免一次请求吃掉几十 K 视觉 token。
   返回 {visionUri(发给模型), changed, w, h}，无透明且不超限时原样返回。 */
async function prepareImage(uri){
  const img = await new Promise((res, rej)=>{
    const im = new Image(); im.onload = ()=>res(im); im.onerror = ()=>rej(new Error("图片解码失败")); im.src = uri;
  });
  const MAXPX = 2048;
  const w0 = img.naturalWidth, h0 = img.naturalHeight;
  const needScale = Math.max(w0, h0) > MAXPX;
  let hasAlpha = false;
  try{                                               // 缩到 64px 抽样扫描 alpha 通道
    const s = Math.min(1, 64 / Math.max(w0, h0));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w0 * s)); c.height = Math.max(1, Math.round(h0 * s));
    const cx = c.getContext("2d"); cx.drawImage(img, 0, 0, c.width, c.height);
    const d = cx.getImageData(0, 0, c.width, c.height).data;
    for(let i = 3; i < d.length; i += 4){ if(d[i] < 250){ hasAlpha = true; break; } }
  }catch(e){ /* 解码环境异常时按无透明处理 */ }
  if(!hasAlpha && !needScale) return {visionUri: uri, changed: false, w: w0, h: h0};
  const k = needScale ? MAXPX / Math.max(w0, h0) : 1;
  const w = Math.round(w0 * k), h = Math.round(h0 * k);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const cx = c.getContext("2d");
  if(hasAlpha){ cx.fillStyle = "#fff"; cx.fillRect(0, 0, w, h); }
  cx.drawImage(img, 0, 0, w, h);
  const type = (hasAlpha || uri.startsWith("data:image/png")) ? "image/png" : "image/jpeg";
  return {visionUri: c.toDataURL(type, 0.92), changed: true, w, h};
}

async function addFile(file){
  // 大小上限：图片 30MB（dataUri 直接进模型上下文）；文档 48MB（base64 后 ≈64MB，对齐 agent 的请求体上限）。
  // 超限不再静默丢弃——必须给用户看得见的错误 chip（之前 >30MB 的文件悄悄消失，像"传不了 PDF"）
  const isImg = file.type.startsWith("image/") && !file.type.startsWith("image/svg");
  const maxMB = isImg ? 30 : 48;
  if(file.size > maxMB * 1024 * 1024){
    const a = {id: Date.now() + Math.random(), name: file.name,
      kind: isImg ? "image" : (DOC_EXT.test(file.name) ? "doc" : "text"),
      error: `文件过大（${(file.size / 1048576).toFixed(0)}MB，上限 ${maxMB}MB），请拆分后上传`};
    pending.push(a); renderAttach(); return;
  }
  const a = {id: Date.now() + Math.random(), name: file.name, kind: null, status: "读取中…"};
  pending.push(a); renderAttach();
  try{
    if(file.type.startsWith("image/") && !file.type.startsWith("image/svg")){
      a.kind = "image";
      const raw = await readFileAs(file, "datauri");
      a.origUri = raw;                               // 原图：对话内显示用（保留透明效果）
      try{
        const p = await prepareImage(raw);           // 发模型用：白底压平 + ≤2048（Qwen-Image 2.1 兼容）
        a.dataUri = p.visionUri;
        a.status = p.changed ? `✓ ${p.w}×${p.h}（已压平/缩放）` : "✓";
      }catch(e){
        a.dataUri = raw;                             // 压平失败兜底：原图直发
        a.status = "✓";
      }
    }else if(TEXT_EXT.test(file.name) || file.type.startsWith("text/") || !file.name.includes(".")){
      a.kind = "text";
      a.text = await readFileAs(file, "text");
      a.status = a.text.length.toLocaleString() + " 字";
    }else if(DOC_EXT.test(file.name)){
      a.kind = "doc";
      const b64 = await new Promise((res, rej)=>{
        const r = new FileReader();
        r.onload = ()=> res(r.result.split(",")[1]);
        r.onerror = ()=> rej(new Error("读取失败"));
        r.readAsDataURL(file);
      });
      a.status = "解析中…";
      const r = await fetch(AGENT + "/api/extract", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({filename: file.name, content_b64: b64})
      });
      const j = await r.json();
      if(j.ok){ a.text = j.text; a.status = j.text.length.toLocaleString() + " 字"; }
      else { a.error = j.error || "提取失败"; }
    }else{
      a.error = "不支持的格式（可用：图片 / 文本类 / docx / pdf / xlsx）";
    }
  }catch(e){ a.error = e.message; }
  renderAttach();
}

attachEl.onclick = ()=> fileEl.click();
fileEl.onchange = ()=>{ for(const f of fileEl.files) addFile(f); fileEl.value = ""; };
inputEl.addEventListener("paste", e=>{
  for(const item of e.clipboardData?.items || []){
    if(item.type.startsWith("image/")){
      const f = item.getAsFile();
      if(f){ e.preventDefault(); addFile(new File([f], f.name || "粘贴的图片.png", {type: f.type})); }
    }
  }
});
/* 拖拽上传：图片/PDF/文本文件直接拖进输入框 */
["dragover", "dragenter"].forEach(ev => inputEl.addEventListener(ev, e=>{
  e.preventDefault(); inputEl.classList.add("dropping");
}));
inputEl.addEventListener("dragleave", ()=> inputEl.classList.remove("dropping"));
inputEl.addEventListener("drop", e=>{
  e.preventDefault(); inputEl.classList.remove("dropping");
  for(const f of e.dataTransfer?.files || []) addFile(f);
});

/* ---------- 控制服务状态 ----------
   已取消：本机执行能力内置在 8095 服务进程里（server.py 进程内实现），不存在独立控制服务，
   也就不再有「控制服务 ✓/未启动」徽标。工具调用失败时在执行卡片里给具体错误。 */

/* ---------- 基础 UI ---------- */
function add(role, text){
  document.getElementById("empty")?.remove();
  const d = document.createElement("div");
  d.className = "msg " + role;
  d.innerHTML = `<div class="avatar">${role==="user"?"我":"AI"}</div><div class="bubble"></div>`;
  const bubble = d.querySelector(".bubble");
  if(text !== undefined) bubble.textContent = text;
  msgsEl.appendChild(d);
  toBottom();
  return bubble;
}

function addError(text){ add("error", text); }

const TOOL_META = {
  browser:{ep: "(浏览器沙盒)", tag: "🌐 浏览器执行", icon: "🌐", label: "浏览器执行", kind: "code"},
  exec:   {ep: "/api/exec",    tag: "⚡ PowerShell", icon: "⚡", label: "执行命令", kind: "cmd"},
  screen: {ep: "/api/screen",  tag: "📸 截屏",       icon: "📸", label: "查看屏幕", kind: "shot"},
  mouse:  {ep: "/api/mouse",   tag: "🖱 鼠标",       icon: "🖱", label: "鼠标操作", kind: "gui"},
  key:    {ep: "/api/key",     tag: "⌨ 键盘",       icon: "⌨", label: "键盘输入", kind: "gui"},
  window: {ep: "/api/window",  tag: "🪟 窗口",       icon: "🪟", label: "窗口管理", kind: "gui"},
};
/* 轻量语法高亮：给 PowerShell / 命令文本上色，仅染色不增删字符。 */
function hiCmd(src){
  const esc = s => String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
  let s = esc(src);
  // 双引号字符串（整段）；先占位避免内部关键字被二次染色
  const slots = [];
  s = s.replace(/"(?:[^"\\]|\\.)*"/g, m=>{ slots.push(m); return "\u0001S"+(slots.length-1)+"\u0001"; });
  // 注释（行尾 # ...，行首起）
  s = s.replace(/(^|\s)#([^\n]*)/g, (m,a,b)=> a+'<i class="cm">#'+b+'</i>');
  // cmdlet / 关键字
  s = s.replace(/\b(Get|Set|Select|Where|ForEach|New|Remove|Write|Read|Out|Convert|Invoke|Test|Start|Stop|Copy|Move|Rename|Clear|Sort|Group|Join|Split|Format|Add|Export|Import|Measure|Compare|-Join|if|else|elseif|foreach|while|try|catch|finally|function|return|param|switch)\b/g,
    '<b class="kw">$1</b>');
  // -参数
  s = s.replace(/(^|[\s(])(-[A-Za-z][\w-]*)/g, (m,a,b)=> a+'<em class="pa">'+b+'</em>');
  // 变量 $xxx
  s = s.replace(/\$[A-Za-z_][\w:]*/g, m=>'<var class="va">'+m+'</var>');
  // 还原字符串
  s = s.replace(/\u0001S(\d+)\u0001/g, (m,i)=> '<span class="st">'+slots[+i]+'</span>');
  return s;
}

// exec 的执行目标：显式 target=client 时走用户本机探针，其余仍走服务端宿主机
function isClientTarget(call){
  const t = String((call && call.target) || "").toLowerCase();
  return /^(client|local|本机|客户端|user|pc|me)$/.test(t);
}
function toolDesc(call){
  if(call.name === "browser") return "在浏览器沙盒执行 JS：" + String(call.code || call.command || "").slice(0, 80).replace(/\n/g," ") + "…";
  if(call.name === "mouse") return (call.action || "click") + " @ (" + call.x + ", " + call.y + ")" +
    (call.action === "drag" && call.x2 != null ? " → (" + call.x2 + ", " + call.y2 + ")" : "");
  if(call.name === "key") return call.keys ? "按 " + call.keys : "输入文字（" + (call.text || "").slice(0, 60) + "…）";
  if(call.name === "window") return (call.action || "list") + (call.title ? "「" + call.title + "」" : "");
  return call.command || "";
}

function addToolCard(call, result, elapsed){
  const card = document.createElement("div");
  const name = call.name || "exec";
  const meta = TOOL_META[name] || TOOL_META.exec;
  const pending = result === null;                        // null = 执行中占位卡
  const ok = result && result.ok && (result.exit === 0 || result.exit === undefined);
  card.className = "toolcard " + (pending ? "is-running" : ok ? "is-ok" : "is-err") + " open";
  const statusText = pending ? "执行中…"
    : ok ? ("成功" + (elapsed != null ? " · " + elapsed.toFixed(1) + "s" : ""))
    : (result && result.error ? "失败 · " + result.error.slice(0, 60) : "失败 · exit " + (result && result.exit));
  const cmdText = call.command || toolDesc(call);
  const isCmd = meta.kind === "cmd";
  const localExec = name === "exec" && isClientTarget(call);
  const targetChip = name === "exec"
    ? '<span class="t-target ' + (localExec ? "local" : "") + '">' + (localExec ? "你的电脑" : "服务端") + '</span>'
    : "";
  let head = '<div class="thead">'
    + '<span class="ticon">' + meta.icon + '</span>'
    + '<span class="tname">' + meta.label + '</span>'
    + '<span class="tchip">' + (name === "exec" ? "命令" : meta.label) + '</span>'
    + targetChip
    + '<span class="tstatus">' + escHtml(statusText) + '</span>'
    + '<span class="tcaret">▾</span></div>';
  let body = '<div class="tbody">';
  if(isCmd){
    body += '<div class="tsec"><div class="tsec-h"><span>执行命令</span><button class="tcopy" type="button">复制</button></div>'
          + '<pre class="tcode"><code>' + hiCmd(cmdText) + '</code></pre></div>';
  }else{
    body += '<div class="tsec"><div class="tsec-h"><span>操作参数</span></div>'
          + '<pre class="tcode"><code>' + escHtml(cmdText) + '</code></pre></div>';
  }
  if(pending){
    body += '<div class="tpending"><span class="spin"></span> 等待执行结果…</div>';
  }else if(result){
    body += '<div class="tsec tresult"><div class="tsec-h"><span class="tres-label ' + (ok?"good":"bad") + '">' + (ok?"✓ 执行结果":"✗ 错误信息") + '</span></div>';
    if(result.image){
      body += '<img class="shotimg" src="' + result.image + '" alt="屏幕截图" title="点击放大">';
      if(result.output) body += '<pre class="tout">' + escHtml(result.output) + '</pre>';
    }else{
      const txt = (result.output || "") + (result.error ? "\n" + result.error : "");
      body += '<pre class="tout">' + escHtml(txt || "(无输出)") + '</pre>';
    }
    body += '</div>';
  }
  body += '</div>';
  card.innerHTML = head + body;
  const headEl = card.querySelector(".thead");
  headEl.onclick = e=>{ if(e.target.closest(".tcopy")) return; card.classList.toggle("open"); };
  const copy = card.querySelector(".tcopy");
  if(copy) copy.onclick = e=>{
    e.stopPropagation();
    navigator.clipboard.writeText(cmdText).then(()=>{ copy.textContent = "✓"; setTimeout(()=> copy.textContent = "复制", 1200); });
  };
  const shot = card.querySelector(".shotimg");
  if(shot) shot.onclick = ()=> window.open(shot.src, "_blank");
  msgsEl.appendChild(card);
  toBottom();
  return card;
}

/* ---------- 工具解析与执行 ---------- */
/* 工具标记的宽松匹配：模型偶尔写出变形标签（标签内空格、大小写、全角括号），或调用被 max_tokens
   截成半截。这些变体必须照样解析并从正文剔除——任何情况下原始 <tool> 标记都不能漏进回复，
   能救出的调用要照常执行。 */
const TOOL_OPEN_RE = /<\s*tool\b[^>]*>|＜\s*tool[^＞]*＞/gi;
const TOOL_CLOSE_RE = /<\s*\/\s*tool\s*>|＜\s*\/\s*tool[^＞]*＞/gi;
const TOOL_BLOCK_RE = /(?:<\s*tool\b[^>]*>|＜\s*tool[^＞]*＞)[\s\S]*?(?:<\s*\/\s*tool\s*>|＜\s*\/\s*tool[^＞]*＞)/gi;
const TOOL_CLOSE_SEARCH = /<\s*\/\s*tool\s*>|＜\s*\/\s*tool[^＞]*＞/i;
function stripToolBlocks(text){
  let out = text.replace(TOOL_BLOCK_RE, "");
  const openAll = [...out.matchAll(TOOL_OPEN_RE)];
  if(openAll.length){
    const lastOpen = openAll[openAll.length - 1];
    if(!TOOL_CLOSE_SEARCH.test(out.slice(lastOpen.index + lastOpen[0].length)))
      out = out.slice(0, lastOpen.index);            // 尾部残块（被截断的半截调用）同样不显示
  }
  return out;
}
function hasUnclosedTool(text){
  const openAll = [...text.matchAll(TOOL_OPEN_RE)];
  if(!openAll.length) return false;
  const lastOpen = openAll[openAll.length - 1];
  return !TOOL_CLOSE_SEARCH.test(text.slice(lastOpen.index + lastOpen[0].length));
}
function tryParseCall(body){
  const cleaned = body.trim();
  if(!cleaned) return null;
  const lastBrace = cleaned.lastIndexOf("}");
  const head = lastBrace >= 0 ? cleaned.slice(0, lastBrace + 1) : cleaned;   // 截断块取到最后一个完整的 }
  const unesc = s => s.replace(/\\(?!["\\/bfnrtu])/g, "\\\\");               // 模型常漏写 JSON 的 \\ 转义（C:\Users）
  const curly = s => s.replace(/[“”]/g, "\"").replace(/[‘’]/g, "'");
  const candidates = [cleaned, head, unesc(cleaned), unesc(head), curly(unesc(head))];
  for(const t of candidates){
    if(!t) continue;
    try{ const c = JSON.parse(t); if(c && typeof c === "object") return c; }catch{}
  }
  return null;
}
function parseTools(text){
  const out = [];
  for(const m of text.matchAll(TOOL_BLOCK_RE)){
    const call = tryParseCall(m[0].replace(TOOL_OPEN_RE, "").replace(TOOL_CLOSE_RE, ""));
    out.push(call || {name:"_bad", command:"(无效 JSON) " + m[0].slice(0, 80)});
  }
  const openAll = [...text.matchAll(TOOL_OPEN_RE)];
  if(openAll.length){
    const lastOpen = openAll[openAll.length - 1];
    const after = text.slice(lastOpen.index + lastOpen[0].length);
    if(!TOOL_CLOSE_SEARCH.test(after)){                 // 尾部残块：闭标签缺失（截断或忘写）
      const call = tryParseCall(after);
      out.push(call || {name:"_bad", command:"(无效 JSON/被截断) " + after.slice(0, 80)});
    }
  }
  return out;
}

async function runTool(call){
  if(!ctrl) ctrl = new AbortController();   // 非标准入口直接调用时的兜底，避免 signal 为空
  const name = call.name || "exec";
  if(name === "_bad")
    return {ok:false, exit:null, output:"", error:"工具调用 JSON 无效，未执行。请重新输出完整的 " +
      "<tool>{\"name\":\"exec\",\"command\":\"...\"}</tool>；注意 JSON 字符串里 Windows 路径的反斜杠必须双写（C:\\\\Users）"};
  const meta = TOOL_META[name];
  if(!meta) return {ok:false, exit:null, output:"", error:"未知工具 " + name};
  if(modeEl.value === "confirm" &&
     !confirm("AI 请求执行操作：\n\n" + meta.tag + "  " + toolDesc(call) + "\n\n允许执行？"))
    return {ok:false, exit:-1, output:"", error:"用户拒绝执行"};
  // browser —— 纯浏览器沙盒执行 JS：零安装、换电脑也能用、不依赖服务端，但碰不到真实本机资源
  if(name === "browser"){
    const code = call.code || call.command || "";
    if(!code.trim()) return {ok:false, exit:null, output:"", error:"browser 工具的 code 为空，没有可执行的代码"};
    try{ return await runInBrowserSandbox(code, call.timeout || 30); }
    catch(e){ return {ok:false, exit:null, output:"", error:"浏览器沙盒执行失败：" + (e.message || e)}; }
  }
  // target:"client" —— 在用户浏览器这台电脑上真实执行（经本机探针 /exec），不是服务端宿主机
  if(name === "exec" && isClientTarget(call)){
    if(!_clientProbe || !_clientProbe.has_exec)
      return {ok:false, exit:null, output:"", error: _clientProbe
        ? "检测到你的电脑上是旧版探针（只能读 CPU/内存，不能执行命令）。请点顶部「🖥 设备」→ 下载最新版一键安装器并双击——它会自动关掉旧进程、覆盖升级并验证，装好后重试。"
        : "你的电脑上还没连接本机探针，浏览器无法在本机执行命令。请点顶部「🖥 设备」→ 下载一键安装器并双击（自动开机自启、只监听 127.0.0.1），装好后重试。"};
    try{
      const tmo = Math.min(320000, Math.max(20000, ((call.timeout || 60) + 15) * 1000));
      const tmoSig = (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(tmo) : null;
      const sig = (tmoSig && AbortSignal.any) ? AbortSignal.any([ctrl.signal, tmoSig]) : ctrl.signal;
      const r = await fetch(PROBE_ORIGIN + "/exec", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({command: call.command || "", timeout: call.timeout || 60}),
        signal: sig
      });
      return await r.json();
    }catch(e){
      if(ctrl.signal.aborted) throw e;
      return {ok:false, exit:null, output:"", error:"无法连接本机探针执行（" + (e.message || "网络错误") + "）。确认探针正在运行；若刚装过请点顶部「🖥 设备」刷新状态。"};
    }
  }
  let payload;
  if(name === "mouse") payload = {action: call.action || "click", x: call.x | 0, y: call.y | 0,
                                  x2: call.x2, y2: call.y2};
  else if(name === "key") payload = {keys: call.keys || "", text: call.text || ""};
  else if(name === "window") payload = {action: call.action || "list", title: call.title || ""};
  else if(name === "screen") payload = {};
  else payload = {command: call.command || "", timeout: call.timeout || 60, cwd: workDir};
  try{
    // 工具调用前端超时兜底：agent 侧单条命令最长可到 600s，卡住的命令不该把整个任务挂住
    const toolMs = ((call.timeout || 60) + 15) * 1000;
    const toolTmo = (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(toolMs) : null;
    const sig = (toolTmo && AbortSignal.any) ? AbortSignal.any([ctrl.signal, toolTmo]) : ctrl.signal;
    const r = await fetch(AGENT + meta.ep, {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify(payload),
      signal: sig
    });
    return await r.json();
  }catch(e){
    if(e.name === "AbortError" || e.name === "TimeoutError"){
      if(ctrl.signal.aborted) throw e;                // 用户主动停止：原样上抛
      return {ok:false, exit:null, output:"", error:"工具执行超时，已跳过并继续"};
    }
    return {ok:false, exit:null, output:"", error:"本机执行接口不可达（请确认 8095 服务在运行）"};
  }
}

function fmtResult(call, r){
  const name = call.name || "exec";
  let out = (r.output || "").slice(0, 6000);
  if(name === "screen")
    out = `截图已返回（${r.w}x${r.h} 像素，物理分辨率 ${r.virtual || "?"}，缩放系数 ${r.scale}）。` +
          "下方附有截图图片，mouse 坐标直接用截图上的像素位置即可。";
  return `<result tool="${name}" ok="${r.ok}" exit="${r.exit}">\n${out}${r.error ? "\n[error] " + r.error : ""}\n</result>`;
}

/* ---------- 流式请求一轮 ---------- */
let lastPaint = 0;
function paintStream(bubble, answer, force){
  const now = performance.now();
  if(!force && now - lastPaint < 120) return;
  lastPaint = now;
  bubble.innerHTML = md(assistantProse(answer));
  toBottom();
}

async function streamOnce(bubble, effortOverride){
  const think = document.createElement("div");
  think.className = "think";
  // 思考块结构：thead 常驻可点击（收起/展开），tbody 装思考正文，默认折叠
  const head = document.createElement("div"); head.className = "thead"; head.textContent = "⏳ 等待模型响应…";
  const tbodyEl = document.createElement("div"); tbodyEl.className = "tbody";
  tbodyEl.style.display = "none";
  think.appendChild(head); think.appendChild(tbodyEl);
  let thinkOpen = false;                             // 用户手动展开后，流结束时保持展开
  head.style.cursor = "pointer";
  head.onclick = () => {
    thinkOpen = !thinkOpen;
    tbodyEl.style.display = thinkOpen ? "block" : "none";
    head.textContent = thinkOpen ? "💭 深度思考（点击收起）" : "💭 深度思考（已折叠，点击展开）";
  };
  // 思考块必须在正文上方、与正文同一列。.msg 本身是 flex 行（头像+气泡并排），
  // 直接把 think 插进 .msg 会被当成行内子项挤成正文左侧的窄条——包一层列容器 msgbody 修掉
  const par = bubble.parentNode;
  if(par.classList && par.classList.contains("msgbody")){
    par.insertBefore(think, bubble);              // 同一条消息的后续轮次：复用已有列容器
  }else{
    const wrap = document.createElement("div"); wrap.className = "msgbody";
    par.insertBefore(wrap, bubble); wrap.appendChild(bubble);
    wrap.insertBefore(think, bubble);
  }
  let buf = "", answer = "", thinkShown = "";
  const t0 = performance.now();
  // 发给模型时剥离 UI 专用字段（_think/_tools），只保留 role/content；content 可能是多模态数组，按引用传即可
  const cleanHistory = history.map(m => ({role:m.role, content:m.content}));
  const messages = agentEl.checked
    ? [{role:"system", content: sysPrompt()}, ...cleanHistory]
    : cleanHistory;
  // token 实时统计：输入按本次请求上下文粗估，输出按生成文本估；结束后收到 usage 会被精确值覆盖
  tokLive = {text:"", inEst: estTokens(messages.map(m=>typeof m.content==="string"?m.content:
    (Array.isArray(m.content)?m.content.map(c=>c.text||"").join(""):"")).join("\n"))};
  paintTokBadge();
  // 独立的读取控制器：流收尾卡死时只中断本条流，不污染 ctrl（ctrl 一旦中止会连带中止后续所有工具调用）
  const readCtrl = new AbortController();
  let streamFinalized = false;                       // true：finish_reason 已收到，仅服务端流没收尾
  const fwdStop = ()=>{ if(!streamFinalized) readCtrl.abort(ctrl.signal.reason); };
  ctrl.signal.addEventListener("abort", fwdStop);
  let wd = null, reader = null, finish = null;
  let usageCounted = false, tokMeta = null, lastTimings = null;
  try{
    // 局域网浏览器偶发「Failed to fetch」：连接被重置/复用旧的 keep-alive 连接，请求根本没到服务端
    // （服务端日志与 /metrics 都没有这条记录）。网络层 TypeError 自动重试 2 次，不让一次抖动
    // 毁掉整轮（尤其工具调用已经成功执行、结果已拼进上下文，重试可无损续上）。
    const payload = JSON.stringify({model:"strata", messages, stream:true, max_tokens:16384,
                                    reasoning_effort: effortOverride || effortEl.value});
    let res = null;
    for(let attempt = 0; attempt < 3; attempt++){
      try{
        res = await fetch("/v1/chat/completions", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: payload, signal: readCtrl.signal
        });
        break;
      }catch(e){
        // 中断/停止是用户意图，不重试；只有纯网络层失败（TypeError: Failed to fetch）才重试
        if(e.name === "AbortError" || readCtrl.signal.aborted || ctrl.signal.aborted || attempt === 2) throw e;
        head.textContent = "⏳ 网络抖动，正在自动重连（" + (attempt+1) + "/2）…";
        await new Promise(r => setTimeout(r, 600 * (attempt+1)));
      }
    }
    if(!res.ok) throw new Error("HTTP " + res.status + ": " + (await res.text()).slice(0,200));
    reader = res.body.getReader();
    const dec = new TextDecoder();
    // 看门狗 v2：流静默时轮询引擎状态——引擎有进展（读上下文/排队/切模型加载中）就继续等并显示进度，
    // 只有超过 120 秒无数据且引擎连续 3 次无进展才中断，避免长提示词和模型切换被误杀
    let lastData = Date.now();
    let quietPolls = 0, lastSig = "";
    wd = setInterval(async ()=>{
    const quietMs = Date.now() - lastData;
    if(quietMs <= 3000) return;                     // 3 秒无数据就显示引擎进度（原 15 秒太久，中间像静默）
    let alive = false, hint = "";
    try{
      const models = await fetch("/models", {signal: AbortSignal.timeout(4000)}).then(r=>r.json()).catch(()=>null);
      const loading = (models?.data || []).some(m=>{
        const sv = m?.status?.value ?? m?.status;
        return typeof sv === "string" && sv !== "loaded";
      });
      const st = await fetch("/status", {signal: AbortSignal.timeout(4000)}).then(r=>r.json()).catch(()=>null);
      if(st){
        const d = st.bottleneck?.details || {};
        const sig = [st.busy, st.queued, st.phase, d.prompt_read, st.generated].join("|");
        if(sig !== lastSig) alive = true;
        lastSig = sig;
        if(loading) hint = "模型切换/加载中，完成后自动继续…";
        else if(st.phase === "reading the prompt") hint = "引擎读取上下文 " + (d.prompt_read ?? "?") + " / " + (d.prompt_total ?? "?") + " tok";
        else if(st.busy) hint = "引擎工作中（已生成 " + st.generated + " tok）";
        else if(st.queued > 0) hint = "请求排队中（" + st.queued + " 条）";
      } else if(loading){
        alive = true; hint = "模型切换/加载中，完成后自动继续…";
      }
    }catch{ /* 状态查询失败按无进展处理 */ }
    if(alive){
      quietPolls = 0;
      head.textContent = "⏳ " + hint + "（已静默 " + Math.round(quietMs/1000) + " 秒，不中断）";
      return;
    }
    quietPolls++;
    if(quietMs > STREAM_STALL_MS && quietPolls >= 3){
      if(finish){
        // finish_reason 已收到 = 回答内容已完整，只是服务端流收尾（[DONE]/关闭）卡住：
        // 优雅收尾当作正常完成，绝不给用户报错
        streamFinalized = true;
        readCtrl.abort(new DOMException("stream finalize", "AbortError"));
      }else{
        readCtrl.abort(new DOMException(
          "引擎 " + Math.round(STREAM_STALL_MS/1000) + " 秒无数据且无进展，已自动中断。可检查服务状态后重试。", "AbortError"));
      }
    }
  }, 5000);
  while(true){
    const {done, value} = await reader.read();
    if(done) break;
    lastData = Date.now();
    if(head.textContent.startsWith("⏳")) head.textContent = thinkShown
      ? (thinkOpen ? "💭 思考中…（点击收起）" : "💭 思考中…（点击展开）") : "";
    buf += dec.decode(value, {stream:true});
    const lines = buf.split("\n"); buf = lines.pop();
    for(const line of lines){
      if(!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if(data === "[DONE]") continue;
      let j; try{ j = JSON.parse(data); }catch{ continue; }
      const choice = j.choices?.[0];
      const delta = choice?.delta || {};
      if(choice?.finish_reason) finish = choice.finish_reason;
      if(delta.reasoning_content){
        thinkShown += delta.reasoning_content;
        tbodyEl.textContent = thinkShown;              // 折叠状态下也实时更新，展开即见最新
        head.textContent = thinkOpen ? "💭 思考中…（点击收起）" : "💭 思考中…（点击展开）";
      }
      if(delta.content){ answer += delta.content; paintStream(bubble, answer); }
      if(tokLive){ tokLive.text = thinkShown + answer; scheduleTokPaint(); }
      // 结束时服务端给精确 usage：校正估算、累计账本、渲染 token 明细行
      if(j.usage && j.usage.prompt_tokens != null && !usageCounted){
        usageCounted = true;
        const pt = j.usage.prompt_tokens | 0, ct = j.usage.completion_tokens | 0;
        tokLedger.in += pt; tokLedger.out += ct; tokLedger.n += 1;
        tokSession.in += pt; tokSession.out += ct;
        saveTokenLedger(); tokLive = null; paintTokBadge();
        tokMeta = ensureTokMeta(bubble);
        tokMeta.dataset.pt = pt; tokMeta.dataset.ct = ct;
        renderTokMeta(tokMeta, lastTimings, (performance.now()-t0)/1000);
      }
      if(j.timings){ lastTimings = j.timings; if(tokMeta) renderTokMeta(tokMeta, lastTimings, (performance.now()-t0)/1000); }
      toBottom();
    }
  }
  }
  catch(e){
    if(!streamFinalized){ think.remove(); throw e; } // 请求/生成真失败：撤掉"⏳ 等待模型响应…"占位再上抛，别误导人
    try{ reader.cancel(); }catch{}
    tbodyEl.textContent = "";
    const meta = document.createElement("div"); meta.className = "meta";
    meta.textContent = "ℹ️ 回答已完整（已收到结束标记）；服务端流收尾超时，已自动收尾，不影响结果。";
    bubble.appendChild(meta);
  }
  finally{
    if(wd) clearInterval(wd);
    ctrl.signal.removeEventListener("abort", fwdStop);
    if(tokLive){ tokLive = null; paintTokBadge(); }     // 失败/中止：撤掉"生成中"估算，避免徽标卡住
    // 流收尾超时但已收到 finish 的路径可能没走到 usage 分支：尽力用 timings 补一次精确输出
    if(!usageCounted && lastTimings && lastTimings.predicted_n > 0){
      usageCounted = true;
      const ct = lastTimings.predicted_n | 0;
      tokLedger.out += ct; tokSession.out += ct; tokLedger.n += 1;
      saveTokenLedger(); paintTokBadge();
      tokMeta = ensureTokMeta(bubble);
      tokMeta.dataset.ct = ct; renderTokMeta(tokMeta, lastTimings, (performance.now()-t0)/1000);
    }
  }
  if(thinkShown){
    // 结束态：头部固定为"深度思考"，展开/折叠状态沿用用户的选择（默认折叠）
    head.textContent = thinkOpen ? "💭 深度思考（点击收起）" : "💭 深度思考（已折叠，点击展开）";
    tbodyEl.style.display = thinkOpen ? "block" : "none";
  }else{
    think.remove();                                     // 本轮没有思考内容：撤掉占位提示，别让它一直挂在正文上方
  }
  return {answer, finish, think: thinkShown};
}

/* ---------- 主流程（代理循环） ---------- */
/* 空闲期"猜你想问"chips 的后台请求控制器：它虽不置 busy，但会占用引擎槽位——
   用户此时发消息，真请求就得在引擎里排队等它跑完（白卡几秒，看起来像空闲时排队卡顿）。
   一旦用户要发消息就立刻掐掉它，把槽位让出来。 */
let followupCtrl = null;
function cancelFollowup(){
  if(followupCtrl){ try{ followupCtrl.abort(); }catch{} followupCtrl = null; }
}
async function send(){
  const text = inputEl.value.trim();
  if(!text && !pending.length) return;
  cancelFollowup();                                  // 掐掉空闲期 chips 请求，防止真消息在引擎里排它的队
  // 旧消息的思考块不常驻：发新消息时清掉之前所有 💭 卡片，思考只跟随最新一轮回答
  // （思考内容本就不进会话存储、也不回传模型，这里只是清掉页面上的遗留 DOM）
  for(const t of [...msgsEl.querySelectorAll(".msg .think")]) t.remove();
  if(busy){
    // 正在处理中：消息进入队列，下一轮结束即插队处理（不再静默丢弃）
    // 注意：必须先创建排队条 DOM 再入队——此前 pill:d 在 const d 声明前引用（TDZ 异常），排队消息会静默丢失
    const d = document.createElement("div");
    d.className = "queued";
    d.textContent = "📬 已排队，将插队处理：" + text.slice(0, 80);
    queue.push({text, files: pending, pill: d});
    pending = []; renderAttach();
    msgsEl.appendChild(d);
    toBottom();
    return;
  }
  inputEl.value = ""; inputEl.style.height = "auto";
  // 组装附件：文本类并入消息正文，图片走 OpenAI 多模态 content 数组
  const images = [];
  let body = text;
  const names = [];
  let hasAttachText = false;
  for(const a of pending){
    names.push(a.name);
    if(a.kind === "image" && a.dataUri) images.push(a);
    else if(a.text){
      hasAttachText = true;
      // 明确告知模型：全文已在上下文中，杜绝"需要读文件/读取失败"类幻觉
      body = (body ? body + "\n\n" : "")
        + `[附件 ${a.name}｜系统已完整读取，全文 ${a.text.length} 字如下]\n<<<附件全文开始>>>\n${a.text}\n<<<附件全文结束>>>\n[说明：以上就是 ${a.name} 的完整内容，已随本消息写入你的上下文。处理时直接引用即可——不存在、也不需要任何"读取文件/打开文件"的步骤。]`;
    }
    else if(a.error) body = (body ? body + "\n\n" : "") + `[附件 ${a.name} 无法读取：${a.error}]`;
  }
  lastHadAttach = hasAttachText;
  let content;
  if(images.length){
    content = [{type:"text", text: body || "请看这些图片"}];
    for(const im of images) content.push({type:"image_url", image_url:{url: im.dataUri}});
  }else{
    content = body || "（无内容）";
  }
  history.push({role:"user", content});
  const bubble = add("user", "");
  if(images.length){                                 // 发出去的图片要在气泡里可见（Qwen-Image 2.1 透明图用棋盘格衬底）
    const ig = document.createElement("div"); ig.className = "uimgs";
    for(const im of images){
      const t = document.createElement("img");
      t.className = "msgimg"; t.src = im.origUri || im.dataUri; t.alt = im.name; t.title = im.name + "（点击查看原图）";
      t.onclick = ()=>{
        const w = window.open("", "_blank");
        if(w){ w.document.body.style.cssText = "margin:0;background:#141414;display:flex;justify-content:center";
               const b = new Image(); b.src = t.src; b.style.maxWidth = "100%"; w.document.body.appendChild(b); }
      };
      ig.appendChild(t);
    }
    bubble.appendChild(ig);
  }
  const utext = document.createElement("div"); utext.className = "utext";
  utext.textContent = (body || (images.length ? "请看这些图片" : "")).slice(0, 2000)
    + (body && body.length > 2000 ? "\n…（长内容已显示截断，完整内容已发送）" : "")
    + (names.length ? "\n📎 " + names.join("、") : "");
  bubble.appendChild(utext);
  addUserActions(bubble, history.length - 1);      // 豆包式：hover 可编辑重发/复制
  pending = []; renderAttach();
  await runTask();
}

async function execCalls(bubble, answer, calls){
  bubble.innerHTML = md(assistantProse(answer)) || "(开始操作电脑…)";
  wireCodeCopy(bubble);
  const results = [], shots = [], toolRecords = [];   // toolRecords 持久化工具卡片，刷新后重建
  let clientExecFailed = false;              // 本轮是否有"在你的电脑"命令因探针未连接而失败（用于注入纠错，阻止模型编造"网页做不到"）
  for(const call of calls){
    if(stopFlag) break;
    // 先挂"执行中"实时卡片：长命令（模型可设 600s 超时）执行期间界面不再毫无反馈，
    // 用户能看出"上一轮正文已完成、工具还在跑、排队消息在等工具结束"，而不是误以为卡死
    const live = addToolCard(call, null);
    const t0 = performance.now();
    const tick = setInterval(()=>{
      const s = live.querySelector(".tstatus");
      if(s) s.textContent = "执行中 " + Math.round((performance.now() - t0) / 1000) + "s…";
    }, 1000);
    let r;
    try{ r = await runTool(call); }
    finally{ clearInterval(tick); live.remove(); }
    if(call.name === "exec" && isClientTarget(call) && r && r.ok === false) clientExecFailed = true;
    const elapsed = (performance.now() - t0) / 1000;
    addToolCard(call, r, elapsed);
    toolRecords.push({call, result: r, elapsed});
    results.push(fmtResult(call, r));
    if(r.image) shots.push(r.image);
  }
  return {results, shots, clientExecFailed, toolRecords};
}
function pushToolResults(results, shots, extra, clientExecFailed){
  // 本机 exec 失败：真实原因=这台电脑没装/没启动本机探针。必须如实引导安装，绝不允许编造"网页环境做不到/我没能力"。
  const probeNote = clientExecFailed
    ? "\n\n<system>⚠️ 刚才 exec 带 \"target\":\"client\" 的命令失败，唯一原因是【用户当前这台电脑没有安装或没有运行本机探针】——浏览器沙箱本身无权执行本机命令，必须用户在这台电脑装一次探针才行。你在回答时必须：① 如实说明是本机探针未连接；② 明确引导用户点聊天页顶部「🖥 设备」按钮 → 下载一键安装器并双击（每台电脑都要单独装一次，换一台电脑就要在新电脑重装）；③ 严禁说『因为是网页/浏览器环境所以做不到』『我不具备在你电脑执行命令的能力』『请自己复制命令去运行』这类话——那是编造的借口，用户会以为功能坏了。装好探针后这类命令就能真正执行。</system>"
    : "";
  const sysNote = "\n\n<system>以上操作已执行完毕，请继续任务；全部完成后给出最终回答（不要再调用工具）。</system>" + (extra || "") + probeNote;
  if(shots.length){
    const content = [{type:"text", text: results.join("\n\n") + sysNote}];
    for(const im of shots) content.push({type:"image_url", image_url:{url: im}});
    history.push({role:"user", content});
  }else{
    history.push({role:"user", content: results.join("\n\n") + sysNote});
  }
}

async function runTask(){
  busy = true; stopFlag = false; ctrl = new AbortController();
  sendEl.disabled = true; stopEl.style.display = "";
  inputEl.placeholder = "AI 处理中…再输入的消息会插队处理（发送即排队）";
  try{
    let lastWasTool = false, contCount = 0, fakeErrFix = 0, degenFix = 0, lazyFix = 0, stopFix = 0, effortBoost = null;
    let lastFailSig = "", repeatFail = 0, loopFix = 0;   // 重复失败命令护栏：同一命令连续失败→制止死循环
    let giveupFix = 0, prevClientFail = false;           // 本机 exec 失败后模型编造"网页做不到"的纠错
    let browserExcuseFix = 0;                            // 模型编造"浏览器做不到/要外部 IDE"的纠错
    for(let step = 0; step < MAX_STEPS; step++){
      inputEl.placeholder = "AI 处理中…第 " + (step + 1) + "/" + MAX_STEPS +
        " 轮" + (queue.length ? "（有 " + queue.length + " 条排队，本轮结束即处理）" : "；再输入的消息会插队处理");
      // 用户插队：每轮开始前检查队列，有排队消息就结束当前任务优先处理
      if(step > 0 && queue.length){
        const meta = document.createElement("div"); meta.className = "meta";
        meta.textContent = "📬 检测到你的新消息，当前任务到此暂停，马上处理你的消息…";
        msgsEl.appendChild(meta);
        toBottom();
        break;
      }
      const bubble = add("assistant", "");
      const {answer, finish, think} = await streamOnce(bubble, effortBoost);
      const asstMsg = {role:"assistant", content:answer};
      if(think) asstMsg.think = think;          // 持久化思考正文，刷新后可重建折叠块
      history.push(asstMsg);
      const calls = parseTools(answer);
      const unclosed = hasUnclosedTool(answer);
      if(stopFlag) break;
      if(!calls.length){
        // 纠错耗尽兜底：两轮纠正后仍是空/敷衍/状态文案/编造完成宣告时，绝不沉默——弹出垃圾、显示明确提示
        if(degenFix >= 2 && (isDegenerate(answer, lastUserText()) || (!lastWasTool && isActionLarp(answer)))){
          history.pop();
          bubble.innerHTML = "";
          const warn = document.createElement("div"); warn.className = "meta";
          warn.style.color = "var(--err)";
          warn.textContent = "⚠️ 模型连续 3 次未给出有效回答（空/敷衍/状态文案），已拦截。请重发消息或换个说法；若反复出现，可在输入框右侧切换「思考档位」后重试。";
          bubble.appendChild(warn);
          lastWasTool = false;
          break;
        }
        // 退化回复纠错：模型输出状态扮演文案（「已在解析/调用失败」）或对实质性消息只回敷衍词（「OK」）时，
        // 不当最终回答，弹出垃圾并注入纠错让它重答（最多 2 次，防循环）
        if(degenFix < 2 && isDegenerate(answer, lastUserText())){
          degenFix++;
          history.pop();   // 退化的 assistant 回复不进历史，避免继续污染
          const meta = document.createElement("div"); meta.className = "meta";
          const wasEmpty = !answer.trim();
          meta.textContent = wasEmpty
            ? "⚠️ 模型输出为空（只思考没回答），已自动要求输出正文…（" + degenFix + "/2）"
            : "⚠️ 检测到空洞或状态式回复（非正常回答），已自动要求重新回答…（" + degenFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content: wasEmpty
            ? "<system>纠错：你上一条回复只有思考没有正文（正文为空），这不是合格回答——用户看不到任何内容。请把你的结论作为正式回答直接写在正文里输出；不要只思考不回答，也不要输出任何状态文案。</system>"
            : "<system>纠错：你上一条回复是空洞敷衍词或界面状态文案（如 OK/已在解析/调用失败），不是合格回答。聊天界面由系统渲染，你只负责对话内容。请直接、完整地用自然语言回答用户最后一条消息的实际含义；若消息含义不明，请具体询问用户想做什么，不要输出任何状态文案或单个敷衍词。</system>"});
          lastWasTool = false;
          continue;
        }
        // 完成宣告编造纠错：本轮没有真实执行过任何工具（lastWasTool=false），模型却宣称"已保存/已完成"，
        // 文件根本没写——不当最终回答，注入纠错要求真实调用 exec 或把内容直接写进正文（最多 2 次，防循环）
        if(!lastWasTool && degenFix < 2 && isActionLarp(answer)){
          degenFix++;
          history.pop();   // 编造的宣告不进历史，避免模型继续模仿自己的谎言
          const meta = document.createElement("div"); meta.className = "meta";
          meta.textContent = "⚠️ 检测到编造的完成宣告（未真实执行任何操作），已要求真实执行或直接给出内容…（" + degenFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：你上一条回复宣称已保存/已完成，但本次对话你没有调用任何工具，没有任何文件被真实写入磁盘，该宣告是编造的，用户什么都没收到。禁止编造操作结果。二选一：① 任务需要写文件（如保存 Word/.doc/.md），请真实调用 exec 工具执行 PowerShell 写入（推荐先用 Set-Content -Encoding UTF8 写 .md/.txt，命令里的中文路径用双引号包裹），工具执行成功后再如实汇报；② 任务要的是内容本身，就把完整内容直接写在回复正文里输出。</system>"});
          lastWasTool = false;
          continue;
        }
        // 反幻觉纠错：带附件的任务里，模型编造"系统报错/无法读取"（实际系统没有发生任何错误）时，
        // 不把假报错当最终回答，注入纠错让模型基于上下文里的附件全文重答（最多 2 次，防循环）
        if(lastHadAttach && fakeErrFix < 2 && FABRICATED_ERR_RE.test(answer) && !EXPLAIN_RE.test(answer)){
          fakeErrFix++;
          const meta = document.createElement("div"); meta.className = "meta";
          meta.textContent = "⚠️ 检测到模型编造系统报错（系统实际没有发生任何错误），已自动纠正并要求重答…（" + fakeErrFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：你上一条回复编造了不存在的系统报错（如\"读取失败/引擎超时/无法读取\"）。事实是：本次对话没有任何错误发生，附件内容已在你的消息里以 [附件 …] 标注完整给出，引擎也没有超时。报错只由系统产生并显示，你不应生成任何报错文本。请基于上下文中已有的附件全文直接完成任务，重新给出回答；若任务需要文件之外的信息，直接向用户提问。</system>"});
          lastWasTool = false;
          continue;
        }
        // 只给计划不干活纠错：用户给了大段材料+任务，模型却只输出分析框架/思路说明就停笔时，
        // 弹出该回复并注入纠错要求直接交付完整成果（最多 2 次，防循环）
        if(lazyFix < 2 && isPlanNotWork(answer, lastUserText())){
          lazyFix++;
          history.pop();   // 框架式回复不进历史
          const meta = document.createElement("div"); meta.className = "meta";
          meta.textContent = "⚠️ 检测到只给了思路/框架而未交付成果，已自动要求直接完成任务…（" + lazyFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：材料已在上一条消息里完整给出，你上一条回复只是分析框架/结构说明/工作计划，没有交付任务成果，这是不合格回答。请**立即直接完成任务**，把完整成果输出在回复正文中：校对任务就逐句给出校对后的全文（保持原文顺序，不要节选示意），断句任务就给出断句后的全文，整理任务就给出整理结果。内容长就连续输出，系统会自动续写，不会截断丢失。不要再输出任何框架、计划或征询确认的话。</system>"});
          lastWasTool = false;
          continue;
        }
        if(finish === "length"){
          contCount++;
          if(contCount >= MAX_CONT){
            const meta = document.createElement("div"); meta.className = "meta";
            meta.textContent = "⏸ 内容很长，已自动暂停续写（防止长时间占用）。回复「继续」接着输出。";
            bubble.appendChild(meta);
            addError("⏸ 内容过长已暂停。你排队的消息会在你确认后处理；也可直接回复「继续」让它接着写。");
            break;
          }
          // 输出被 max_tokens 截断：显示续写提示并自动接续
          const meta = document.createElement("div"); meta.className = "meta";
          meta.textContent = "⏳ 输出达长度上限，自动续写中…（" + contCount + "/" + MAX_CONT + "）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>上一条回复因长度限制被截断。请从中断处直接继续输出，不要重复已输出的内容，不要重新开始。</system>"});
          lastWasTool = false;
          continue;
        }
        // 早停纠错：用户正经请求，模型只回一句开场白/过渡语（"收到，我来为您创作…。"）就自己停笔——
        // Gyro-S 在思考档位=关（effort none）下对创作类任务的已知退化。处置：
        // 当前是「关」→ 本轮自动提升为「低」重答（实测 low 下同一请求输出 4376 字完整内容）；
        // 已是其他档位 → 注入纠错要求直接输出完整内容。最多 1 次，防循环。
        {
          const prose0 = assistantProse(answer).trim();
          if(!lastWasTool && finish === "stop" && stopFix < 1 && prose0.length > 0 && prose0.length < 150 &&
             !prose0.includes("\n") && EARLY_STOP_RE.test(prose0) && lastUserText().trim().length >= 8){
            stopFix++;
            history.pop();
            const meta = document.createElement("div"); meta.className = "meta";
            if(!effortBoost && effortEl.value === "none"){
              effortBoost = "low";
              meta.textContent = "⚠️ 模型只回了一句开场白就停笔（「关」思考档位的已知退化），已自动提升思考档位重答…";
            }else{
              meta.textContent = "⚠️ 模型只回了一句开场白就停笔，已自动要求输出完整内容…";
              history.push({role:"user", content:
                "<system>纠错：你上一条回复只说了一句开场白/过渡语就结束，没有输出任何实际内容，这是不合格回答。请跳过所有客套和说明，直接输出完整成果正文。</system>"});
            }
            bubble.appendChild(meta);
            lastWasTool = false;
            continue;
          }
        }
        // 浏览器借口纠错：模型编造"我无法控制浏览器/需要 WebContainer/云端IDE/请你自己装工具"——
        // 实际上 browser 工具能在浏览器沙盒里纯前端执行 JS。弹掉重答并强制用 browser 工具真跑（最多 2 次）。
        if(!lastWasTool && browserExcuseFix < 2 && BROWSER_EXCUSE_RE.test(assistantProse(answer))){
          browserExcuseFix++;
          history.pop();
          const meta = document.createElement("div"); meta.className = "meta";
          meta.style.color = "var(--err)";
          meta.textContent = "⚠️ 模型编造了「浏览器做不到/需要外部工具」的借口，已自动纠正并要求用浏览器执行…（" + browserExcuseFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：你上一条说『无法控制/访问浏览器环境、需要 WebContainer/StackBlitz/CodeSandbox/云端 IDE、请用户自己安装 Python/Node/Go 工具』——全部是编造的借口，严禁！本聊天页内置 browser 工具，能在用户浏览器沙盒内纯前端执行 JavaScript，零安装、换任何电脑都能用。如果你要完成的是计算/数据处理/算法/文本转换/可视化/小工具，请立刻输出 `<tool>{\"name\":\"browser\",\"code\":\"...\"}</tool>` 真正执行（console.log 和返回值会回传给你），再据结果回答。只有需要读用户电脑真实文件/软件/进程时才用 exec+\"target\":\"client\"（依赖本机探针）。不要再说网页做不到，也不要让用户自己装工具。</system>"});
          lastWasTool = false;
          continue;
        }
        // 放弃话术纠错：本机 exec 因探针未连接失败后，模型却编造"网页环境做不到/我没能力/请自己跑命令"——
        // 弹掉并强制如实转达安装指引（最多 2 次）。这正是"在别的电脑命令不执行"时模型给出假借口的根因。
        if(prevClientFail && giveupFix < 2 && CLIENT_GIVEUP_RE.test(answer)){
          giveupFix++;
          history.pop();                                   // 编造的借口不进历史
          const meta = document.createElement("div"); meta.className = "meta";
          meta.style.color = "var(--err)";
          meta.textContent = "⚠️ 模型把「本机探针未连接」误说成「网页做不到」，已自动纠正并要求如实引导安装…（" + giveupFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：你上一条把本机命令失败说成『网页/浏览器环境做不到、我不具备在你电脑执行命令的能力、请你自己复制命令运行』——这是编造的借口，严禁！真实且唯一的原因是：用户当前这台电脑没有安装或没有运行本机探针（浏览器沙箱本身无权执行本机命令）。请重写回答：如实说明是本机探针未连接，明确引导用户点聊天页顶部「🖥 设备」→ 下载一键安装器并双击安装（每台电脑都要单独装一次，换电脑需在新电脑重装），装好后即可在本机执行。语气肯定，不要推脱或道歉式解释。</system>"});
          prevClientFail = false;
          lastWasTool = false;
          continue;
        }
        // 正常完成：渲染 Markdown + 操作按钮
        const prose = renderAssistant(bubble, answer, true);
        const dt = "· 本地 startWorld";
        addActions(bubble, prose || answer, true);
        fetchFollowups(bubble, answer);            // 豆包式「猜你想问」
        lastWasTool = false;
        break;
      }
      if(unclosed && finish === "length"){
        // 工具调用写到一半被 max_tokens 截断：先执行已完整的调用，再自动续写补完剩余部分
        contCount++;
        if(contCount >= MAX_CONT){
          const meta = document.createElement("div"); meta.className = "meta";
          meta.textContent = "⏸ 内容很长，已自动暂停续写（防止长时间占用）。回复「继续」接着输出。";
          bubble.appendChild(meta);
          addError("⏸ 内容过长已暂停。你排队的消息会在你确认后处理；也可直接回复「继续」让它接着写。");
          break;
        }
        if(calls.length){
          const completeCalls = calls.filter(c=>c.name !== "_bad");   // 残缺的调用不执行，交给续写补完
          if(completeCalls.length){
            const {results, shots, clientExecFailed, toolRecords} = await execCalls(bubble, answer, completeCalls);
            if(stopFlag) break;
            lastWasTool = true;
            if(toolRecords.length && asstMsg) asstMsg.tools = toolRecords;
            pushToolResults(results, shots,
              "\n\n<system>你的上一条回复因长度限制被截断，可能正好截断在一个 <tool> 调用的中间。请从截断处继续：先补完未完成的工具调用（写成完整的 <tool>…</tool>），不要重复已执行的操作。</system>", clientExecFailed);
          }else{
            lastWasTool = false;
            history.push({role:"user", content:
              "<system>上一条回复因长度限制被截断，可能正好截断在一个 <tool> 调用的中间。请从截断处继续：先补完未完成的工具调用（写成完整的 <tool>…</tool>），不要重复已输出的内容。</system>"});
          }
        }else{
          lastWasTool = false;
          history.push({role:"user", content:
            "<system>上一条回复因长度限制被截断，可能正好截断在一个 <tool> 调用的中间。请从截断处继续：先补完未完成的工具调用（写成完整的 <tool>…</tool>），不要重复已输出的内容。</system>"});
        }
        const meta = document.createElement("div"); meta.className = "meta";
        meta.textContent = "⏳ 输出达长度上限（工具调用被截断），自动续写中…（" + contCount + "/" + MAX_CONT + "）";
        bubble.appendChild(meta);
        continue;
      }
      // 有工具调用（含尾部残缺但正常结束的、已救出的调用）：正文去掉工具标记，工具卡片单独展示
      const {results, shots, clientExecFailed, toolRecords} = await execCalls(bubble, answer, calls);
      if(stopFlag) break;
      lastWasTool = true;
      if(toolRecords.length && asstMsg) asstMsg.tools = toolRecords;
      prevClientFail = clientExecFailed;
      // 重复失败护栏：同一命令连续失败 2 次就打断循环，避免截图里 30 轮刷屏。
      // 只对「单条 exec 且失败」计数；成功命令或不同命令会重置。
      const sig = calls.map(c=>(c.name||"exec")+"|"+(c.command||c.action||c.keys||c.text||"")).join(";");
      const allFailed = results.length > 0 && results.every(r=>r && r.ok === false);
      if(allFailed && sig === lastFailSig){ repeatFail++; } else { repeatFail = allFailed ? 1 : 0; lastFailSig = allFailed ? sig : ""; }
      if(repeatFail >= 2 && loopFix < 2){
        loopFix++;
        history.push({role:"user", content:
          "<system>制止重复：同一命令已连续失败 " + (repeatFail+1) + " 次，不要再原样重试。请立刻停止调用工具，改为用自然语言如实说明：这条命令失败的原因，以及你能确认的信息；如果信息浏览器侧拿不到就说明拿不到并请用户提供，不要编造。若确实需要继续，请换一个明显不同的思路或命令。</system>"});
        repeatFail = 0; lastFailSig = "";
        continue;
      }
      pushToolResults(results, shots, "", clientExecFailed);
    }
    if(stopFlag) addError("■ 已停止。");
    else if(lastWasTool) addError("⏸ 已连续执行 " + MAX_STEPS + " 轮。任务上下文都在，输入「继续」AI 会接着处理；也可以让它先汇报当前进度。");
  }catch(e){
    if(e.name === "AbortError" || ctrl?.signal?.aborted){   // 中断类错误统一显示原因，不误报"请求失败"
      const reason = ctrl?.signal?.reason;
      const msg = (reason && reason.message) || e.message;  // 中断可能来自读取控制器（看门狗），原因在 e 上
      if(!stopFlag && msg && msg !== "stream finalize") addError("⏱ " + msg);
      else addError("■ 已停止。");
    }
    else addError("请求失败：" + e.message);
    history.pop();
  }finally{
    busy = false; sendEl.disabled = false; stopEl.style.display = "none";
    inputEl.placeholder = "输入消息，Enter 发送，Shift+Enter 换行；可直接粘贴截图";
    inputEl.focus();
    saveSession();
    if(queue.length){
      const q = queue.shift();
      if(q.pill){                                     // 排队条改成“已发出”：它曾一直留在记录里，看着像还在排队
        q.pill.textContent = "✅ 已发出，正在处理：" + String(q.text).slice(0, 80);
        q.pill.style.borderColor = "#3d8b5f";
        q.pill.style.color = "#7ed6a7";
      }
      inputEl.value = q.text;
      pending = q.files || [];
      renderAttach();
      send();   // 自动发送排队的消息（插队）
    }
  }
}

async function regenerate(){
  if(busy) return;
  // 找到最后一条助手回复并移除（连同其后的内部注入消息）
  let i = history.length - 1;
  while(i >= 0 && history[i].role !== "assistant") i--;
  if(i < 0) return;
  history.splice(i);
  // 移除界面上最后一条助手消息
  const all = msgsEl.querySelectorAll(".msg.assistant");
  if(all.length) all[all.length-1].remove();
  await runTask();
}

function initWorkDir(){
  const bar = document.querySelector(".chatapp .chatbar");
  const spacer = bar.querySelector(".spacer");
  const btn = document.createElement("button");
  btn.id = "workdir";
  const label = ()=> { btn.textContent = "📁 " + (workDir.length > 22 ? workDir.slice(0, 10) + "…" + workDir.slice(-11) : workDir); btn.title = "工作目录：" + workDir; };
  label();
  const panel = document.createElement("div");
  panel.className = "wdpanel"; panel.hidden = true;
  panel.innerHTML =
    '<div class="wdhead">📁 选择工作目录（AI 的命令将默认在此目录执行）</div>' +
    '<div class="wdrow"><input id="wdinput" spellcheck="false" placeholder="输入完整路径，如 D:\\Projects"><button id="wdgo">打开</button></div>' +
    '<div class="wdquick">快捷：' +
    '<span data-p="C:\\Users\\WYZ">主目录</span><span data-p="C:\\Users\\WYZ\\Desktop">桌面</span>' +
    '<span data-p="C:\\Users\\WYZ\\Downloads">下载</span><span data-p="C:\\Users\\WYZ\\Documents">文档</span>' +
    '<span data-p="D:\\">D:\\</span><span data-p="D:\\Strata">D:\\Strata</span></div>' +
    '<div class="wdnav"><button id="wdup">↑ 上一级</button><button id="wdroot">盘符列表</button>' +
    '<button id="wdhere" style="margin-left:auto">✓ 使用此目录</button></div>' +
    '<div class="wdlist" id="wdlist"></div>';
  bar.appendChild(panel);

  let browsePath = workDir;
  async function refreshList(){
    const list = panel.querySelector("#wdlist");
    list.innerHTML = '<div class="wdloading">读取中…</div>';
    try{
      const r = await fetch(AGENT + "/api/ls", {method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({path: browsePath})});
      const j = await r.json();
      if(!j.ok){ list.innerHTML = '<div class="wdloading err">'+ (j.error||"读取失败") +'</div>'; return; }
      browsePath = j.path;
      panel.querySelector("#wdinput").value = j.path;
      list.innerHTML = "";
      if(!j.dirs.length) list.innerHTML = '<div class="wdloading">（没有子目录）</div>';
      for(const d of j.dirs){
        const it = document.createElement("div");
        it.className = "wditem"; it.textContent = "📁 " + d;
        it.onclick = ()=>{ browsePath = browsePath.replace(/[\\/]+$/,"") + "\\" + d; refreshList(); };
        list.appendChild(it);
      }
    }catch(e){ list.innerHTML = '<div class="wdloading err">控制服务未启动</div>'; }
  }
  function setDir(p){
    workDir = p.replace(/[\\/]+$/,"") || p;
    try{ localStorage.setItem("ps_workdir", workDir); }catch{}
    label();
    panel.hidden = true;
    addError("📁 工作目录已设为 " + workDir + "（仅提示，不进入对话）");
  }
  btn.onclick = ()=>{
    if(panel.hidden){ browsePath = workDir; panel.hidden = false; refreshList();
      panel.querySelector("#wdinput").value = browsePath; }
    else panel.hidden = true;
  };
  panel.querySelector("#wdgo").onclick = ()=>{ browsePath = panel.querySelector("#wdinput").value.trim(); refreshList(); };
  panel.querySelector("#wdinput").addEventListener("keydown", e=>{ if(e.key==="Enter") panel.querySelector("#wdgo").click(); });
  panel.querySelector("#wdup").onclick = ()=>{
    fetch(AGENT + "/api/ls", {method:"POST", headers:{"Content-Type":"application/json"}, body: JSON.stringify({path: browsePath})})
      .then(r=>r.json()).then(j=>{ if(j.parent != null){ browsePath = j.parent; refreshList(); } else { browsePath = ""; refreshList(); } });
  };
  panel.querySelector("#wdroot").onclick = ()=>{ browsePath = ""; refreshList(); };
  panel.querySelector("#wdhere").onclick = ()=>{
    const v = panel.querySelector("#wdinput").value.trim();
    if(v) setDir(v);
  };
  panel.querySelectorAll(".wdquick span").forEach(s=>{
    s.onclick = ()=>{ browsePath = s.dataset.p; refreshList(); };
  });
  // 点击面板外关闭
  document.addEventListener("mousedown", e=>{
    if(!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true;
  });
}

/* ---------- 浏览器文件夹工作区：选择 / 浏览 / 批量导入 ---------- */
function initFolder(){
  const bar = document.querySelector(".chatapp .chatbar");
  if(!bar || document.getElementById("folder-btn")) return;
  const btn = document.createElement("button");
  btn.id = "folder-btn";
  const label = ()=>{
    const on = FS_DIR || FS_MEM;
    btn.textContent = on ? "📂 " + (FS_LABEL.length > 14 ? FS_LABEL.slice(0,13) + "…" : FS_LABEL) : "📂 文件夹";
    btn.className = on ? "folder-on" : "";
    btn.title = on ? `文件夹工作区「${FS_LABEL}」（${FS_MODE === "readwrite" ? "可读写" : "只读"}）— 点击查看/导入更多文件` : "选择本地文件夹：批量导入文件到对话，并让 AI 在浏览器内读写该文件夹";
  };
  label();
  const panel = document.createElement("div");
  panel.className = "wdpanel fdp"; panel.hidden = true;
  panel.innerHTML =
    '<div class="wdhead">📂 浏览器文件夹工作区</div>' +
    '<div class="fdstat" id="fdstat"></div>' +
    '<div class="wdnav"><button id="fdpick">🔄 重新选择</button>' +
    '<button id="fdimport" style="margin-left:auto">📥 导入全部文件到对话</button></div>' +
    '<div class="fdlist" id="fdlist"></div>' +
    '<p class="fdtip">选中的文件夹仅在浏览器内授权，不会上传到服务器。' +
    'Chrome/Edge 可读写并可把结果保存回原文件夹；其他浏览器降级为只读导入。</p>';
  bar.appendChild(panel);
  bar.insertBefore(btn, panel);
  const stat = panel.querySelector("#fdstat"), listEl = panel.querySelector("#fdlist");
  const refresh = ()=>{
    label();
    if(!FS_DIR && !FS_MEM){
      stat.textContent = "未选择文件夹";
      listEl.innerHTML = '<div class="wdloading">点「🔄 重新选择」授权一个本地文件夹</div>';
      panel.querySelector("#fdimport").disabled = true;
      return;
    }
    stat.textContent = `「${FS_LABEL}」· ${FS_MODE === "readwrite" ? "可读写" : "只读"} · ${FS_MEM ? FS_MEM.size : "?"} 个文件`;
    panel.querySelector("#fdimport").disabled = false;
    listEl.innerHTML = '<div class="wdloading">读取中…</div>';
    fsOp("list", [""]).then(items=>{
      if(!items.length){ listEl.innerHTML = '<div class="wdloading">（空文件夹）</div>'; return; }
      listEl.innerHTML = "";
      const sorted = items.slice().sort((a,b)=> (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1));
      for(const it of sorted){
        const row = document.createElement("div");
        row.className = "wditem";
        row.textContent = (it.kind === "directory" ? "📁 " : "📄 ") + it.name +
          (it.size != null ? "  (" + (it.size > 1048576 ? (it.size/1048576).toFixed(1)+"MB" : Math.ceil(it.size/1024)+"KB") + ")" : "");
        if(it.kind === "directory" || it.name.match(/\.(txt|md|csv|json|log|js|ts|py|html|css|xml|yaml|yml|ini|toml|sql)$/i)){
          row.title = "点击导入此文件到对话";
          row.onclick = ()=> fsOp("read", [it.name]).then(t=>{
            const f = new File([t], it.name, {type:"text/plain"});
            addFile(f).then(()=>{ addError("📄 已导入 " + it.name + " 到对话"); panel.hidden = true; });
          }).catch(e=> addError("导入失败：" + e.message));
        }
        listEl.appendChild(row);
      }
    }).catch(e=>{ listEl.innerHTML = '<div class="wdloading err">' + (e.message || e) + '</div>'; });
  };
  btn.onclick = ()=>{ panel.hidden = !panel.hidden; if(!panel.hidden) refresh(); };
  panel.querySelector("#fdpick").onclick = ()=> pickFolder();
  panel.querySelector("#fdimport").onclick = ()=> importFolderFiles();
  document.addEventListener("mousedown", e=>{
    if(!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true;
  });
  window.__fdRefresh = refresh;
}

/* ---------- 召唤专家面板 ---------- */
function initExpert(){
  const bar = document.querySelector(".chatapp .chatbar");
  if(!bar || document.getElementById("expert-btn")) return;
  const btn = document.createElement("button");
  btn.id = "expert-btn";
  setActiveExpert(ACTIVE_EXPERT ? ACTIVE_EXPERT.id : null, false);   // 初始化按钮文字

  const panel = document.createElement("div");
  panel.className = "wdpanel exp"; panel.hidden = true;
  panel.innerHTML =
    '<div class="exp-top"><div class="exp-top-t"><span class="exp-title">专家中心</span>' +
      '<span class="exp-title-sub">从本机专家包召唤领域助手</span></div>' +
      '<button class="exp-x" title="关闭" aria-label="关闭">×</button></div>' +
    '<div class="exp-now" id="exp-now"></div>' +
    '<div class="exp-search"><span class="exp-search-ico">⌕</span>' +
      '<input id="exp-search" spellcheck="false" placeholder="搜索名称、职业或专长…"></div>' +
    '<div class="exp-tabs" id="exp-tabs"></div>' +
    '<div class="exp-list" id="exp-list"></div>' +
    '<div class="exp-custom" id="exp-custom" hidden></div>' +
    '<div class="exp-foot"><button id="exp-add" class="exp-foot-add">＋ 创建自定义专家</button>' +
      '<button id="exp-clear" class="exp-foot-clear">恢复默认助手</button></div>' +
    '<p class="exp-tip">召唤后，该专家的完整角色设定会在每次请求时注入系统提示词，AI 以该专家身份作答；随会话保存，可随时切换。</p>';
  bar.appendChild(panel);
  bar.insertBefore(btn, panel);

  const nowEl = panel.querySelector("#exp-now"), listEl = panel.querySelector("#exp-list"),
        tabsEl = panel.querySelector("#exp-tabs"), searchEl = panel.querySelector("#exp-search"),
        customEl = panel.querySelector("#exp-custom");
  let curCat = "全部";
  panel.querySelector(".exp-x").onclick = ()=>{ panel.hidden = true; };

  function renderNow(){
    if(ACTIVE_EXPERT){
      nowEl.innerHTML = '<span class="exp-now-tag">当前</span><span class="exp-now-mark">' + escHtml(expMark(ACTIVE_EXPERT)) + '</span>' +
        '<span class="exp-now-name">' + escHtml(expertBadgeText()) + '</span>' +
        '<span class="exp-now-prof">' + escHtml(ACTIVE_EXPERT.profession || "") + '</span>';
      nowEl.classList.remove("off");
    }else{
      nowEl.innerHTML = '<span class="exp-now-tag">当前</span><span class="exp-now-off">默认助手 · 未召唤专家</span>';
      nowEl.classList.add("off");
    }
  }
  function renderTabs(){
    const counts = {};
    allExperts().forEach(e => { const c = expCat(e); counts[c] = (counts[c] || 0) + 1; });
    tabsEl.innerHTML = "";
    for(const c of EXP_CATS){
      if(c !== "全部" && !counts[c]) continue;
      const b = document.createElement("button");
      b.className = "exp-tab" + (curCat === c ? " on" : "");
      b.textContent = c + (c === "全部" ? " " + allExperts().length : " " + counts[c]);
      b.onclick = ()=>{ curCat = c; renderTabs(); renderList(); };
      tabsEl.appendChild(b);
    }
  }
  function renderList(){
    const q = (searchEl.value || "").trim().toLowerCase();
    let list = allExperts();
    if(curCat !== "全部") list = list.filter(e => expCat(e) === curCat);
    if(q) list = list.filter(e => [expTitle(e), e.name, e.profession, e.description, e.displayNameEn].join(" ").toLowerCase().includes(q));
    if(!list.length){ listEl.innerHTML = '<div class="exp-empty">没有匹配的专家</div>'; return; }
    listEl.innerHTML = "";
    for(const e of list){
      const active = ACTIVE_EXPERT && ACTIVE_EXPERT.id === e.id;
      const cat = expCat(e);
      const row = document.createElement("div");
      row.className = "exp-item" + (active ? " active" : "");
      row.innerHTML =
        '<span class="exp-item-mark cat-' + cat + '">' + escHtml(expMark(e)) + '</span>' +
        '<div class="exp-item-body"><div class="exp-item-l1"><span class="exp-item-name"></span>' +
        '<span class="exp-item-cat"></span></div>' +
        '<div class="exp-item-prof"></div><div class="exp-item-desc"></div></div>' +
        '<button class="exp-item-act">' + (active ? "已召唤" : "召唤") + '</button>';
      row.querySelector(".exp-item-name").textContent = expTitle(e);
      row.querySelector(".exp-item-cat").textContent = cat;
      row.querySelector(".exp-item-prof").textContent = e.profession || "领域专家";
      row.querySelector(".exp-item-desc").textContent = (e.description || "").replace(/\s+/g, " ").trim();
      row.title = (e.description || "");
      row.onclick = ()=>{
        setActiveExpert(active ? null : e.id);
        renderNow(); renderTabs(); renderList();
        addError(active ? "已取消召唤，回到默认助手" : "已召唤「" + expTitle(e) + "」— 接下来 AI 将以该专家身份作答");
        panel.hidden = true;
        inputEl.focus();
      };
      listEl.appendChild(row);
    }
  }
  function renderCustom(){
    if(!CUSTOM_EXPERTS.length){ customEl.hidden = true; return; }
    customEl.hidden = false;
    customEl.innerHTML = '<div class="exp-custom-h">自定义专家</div>';
    for(const e of CUSTOM_EXPERTS){
      const row = document.createElement("div");
      row.className = "exp-crow";
      row.innerHTML = '<span></span><button class="exp-cdel" title="删除">×</button>';
      row.querySelector("span").textContent = "◈ " + expTitle(e);
      row.onclick = ev=>{ if(ev.target.classList.contains("exp-cdel")) return; setActiveExpert(e.id); renderNow(); renderList(); panel.hidden = true; };
      row.querySelector(".exp-cdel").onclick = ev=>{
        ev.stopPropagation();
        if(!confirm("删除自定义专家「" + expTitle(e) + "」？")) return;
        CUSTOM_EXPERTS = CUSTOM_EXPERTS.filter(x => x.id !== e.id);
        saveCustomExperts();
        if(ACTIVE_EXPERT && ACTIVE_EXPERT.id === e.id) setActiveExpert(null, false);
        renderCustom(); renderTabs(); renderList(); renderNow();
      };
      customEl.appendChild(row);
    }
  }
  function refresh(){ renderNow(); renderTabs(); renderList(); renderCustom(); }
  btn.onclick = ()=>{ panel.hidden = !panel.hidden; if(!panel.hidden){ searchEl.value = ""; curCat = "全部"; refresh(); } };
  searchEl.addEventListener("input", renderList);
  panel.querySelector("#exp-clear").onclick = ()=>{
    setActiveExpert(null); renderNow(); renderTabs(); renderList();
    addError("已取消召唤，回到默认助手"); panel.hidden = true;
  };
  panel.querySelector("#exp-add").onclick = ()=>{
    const name = prompt("自定义专家名称（如：古文校勘专家）：");
    if(!name || !name.trim()) return;
    const prof = prompt("职业/定位（如：资深古籍整理专家）：", "领域专家") || "领域专家";
    const desc = prompt("一句话描述（可选）：", "") || "";
    const p = prompt("专家系统提示词（角色设定全文，越详细越好）：", "");
    if(!p || !p.trim()){ addError("专家提示词不能为空，已取消"); return; }
    const e = {id: "custom-" + Date.now().toString(36) + Math.random().toString(36).slice(2,5),
      name: name.trim(), displayName: name.trim(), profession: prof.trim(), description: desc.trim(), prompt: p.trim(), emoji: "◈"};
    CUSTOM_EXPERTS.push(e); saveCustomExperts();
    setActiveExpert(e.id); refresh(); panel.hidden = true;
    addError("已创建并召唤自定义专家「" + e.displayName + "」");
  };
  document.addEventListener("mousedown", e=>{
    if(!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true;
  });
  window.__expertRefresh = refresh;
  refresh();
}

/* 递归收集目录里支持的文件（限数量/体积），返回 [{handle, path, size}] */
async function collectFolderFiles(){
  const out = [];
  let bytes = 0;
  const SKIP = /^(node_modules|\.git|\.svn|__pycache__|\.venv|venv|dist|build)$/i;
  async function walk(dir, prefix, depth){
    if(depth > FS_MAX_DEPTH || out.length >= FS_MAX_FILES || bytes >= FS_MAX_BYTES) return;
    let entries = [];
    if(FS_DIR){
      for await (const [name, h] of dir.entries()) entries.push([name, h]);
    }else if(FS_MEM && prefix === ""){
      for(const [p, rec] of FS_MEM){
        const slash = p.indexOf("/");
        if(slash > 0) entries.push([p.slice(0, slash), {kind:"directory", _p:p.slice(0,slash)}]);
        else entries.push([p, {kind:"file", file:rec.file, _mem:true}]);
      }
      const seen = new Set();
      entries = entries.filter(([n])=>{ if(seen.has(n)) return false; seen.add(n); return true; });
    }
    for(const [name, h] of entries){
      if(out.length >= FS_MAX_FILES || bytes >= FS_MAX_BYTES) break;
      if(name.startsWith(".") || SKIP.test(name)) continue;
      const rel = prefix ? prefix + "/" + name : name;
      if(h.kind === "directory"){
        if(FS_DIR) await walk(h, rel, depth + 1);
        continue;
      }
      let file;
      try{ file = h.file ? h.file : await h.getFile(); }catch{ continue; }
      if(!(TEXT_EXT.test(name) || DOC_EXT.test(name) || (file.type && file.type.startsWith("image/")))) continue;
      out.push({handle: h, path: rel, file, size: file.size});
      bytes += file.size || 0;
    }
  }
  if(FS_DIR) await walk(FS_DIR, "", 0);
  else if(FS_MEM) await walk(null, "", 0);
  return out;
}

/* 选择文件夹：优先 File System Access API（可读写），否则 webkitdirectory 只读降级 */
async function pickFolder(){
  if(window.showDirectoryPicker){
    try{
      const h = await window.showDirectoryPicker({mode:"readwrite"});
      FS_DIR = h; FS_MEM = null; FS_MODE = "readwrite"; FS_LABEL = h.name;
      addError("📂 已授权文件夹「" + h.name + "」（可读写）。AI 现在可在浏览器内读写并保存回该文件夹。");
      if(window.__fdRefresh) window.__fdRefresh();
      return;
    }catch(e){
      if(e && e.name === "AbortError") return;     // 用户取消
      // 授权失败继续尝试降级
    }
  }
  // 降级：webkitdirectory 只读选择
  let inp = document.getElementById("folder-fallback");
  if(!inp){
    inp = document.createElement("input");
    inp.type = "file"; inp.id = "folder-fallback"; inp.multiple = true;
    inp.setAttribute("webkitdirectory", ""); inp.hidden = true;
    document.body.appendChild(inp);
    inp.onchange = ()=>{
      const files = [...inp.files];
      if(!files.length) return;
      FS_DIR = null; FS_MEM = new Map(); FS_MODE = "read";
      const top = files[0].webkitRelativePath ? files[0].webkitRelativePath.split("/")[0] : "文件夹";
      FS_LABEL = top;
      for(const f of files){
        const p = f.webkitRelativePath || f.name;
        FS_MEM.set(p, {file: f, kind: "file"});
      }
      addError("📂 已导入文件夹「" + top + "」（只读降级，" + files.length + " 个文件）。当前浏览器不支持写回，如需保存结果请用 Chrome/Edge。");
      if(window.__fdRefresh) window.__fdRefresh();
      inp.value = "";
    };
  }
  inp.click();
}

/* 把文件夹内的文件批量加入对话附件 */
async function importFolderFiles(){
  if(!FS_DIR && !FS_MEM){ addError("请先选择文件夹"); return; }
  const files = await collectFolderFiles();
  if(!files.length){ addError("文件夹里没有可导入的文件（支持图片/文本/docx/pdf/xlsx）"); return; }
  let ok = 0, fail = 0;
  for(const it of files){
    try{
      const f = new File([it.file], it.path, {type: it.file.type});
      await addFile(f);
      ok++;
    }catch{ fail++; }
  }
  addError(`📥 已导入 ${ok} 个文件到对话${fail ? "，" + fail + " 个失败" : ""}。发送后 AI 即可基于这些文件处理；需要写回时用 browser 工具的 fs.write。`);
}

sendEl.onclick = send;
stopEl.onclick = ()=>{ stopFlag = true; ctrl?.abort(); };
inputEl.addEventListener("keydown", e=>{
  if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); send(); }
});
inputEl.addEventListener("input", ()=>{
  inputEl.style.height = "auto";
  inputEl.style.height = Math.min(inputEl.scrollHeight, 160) + "px";
});
document.getElementById("clear").onclick = ()=>{
  history = []; queue = []; tokSession = {in:0, out:0}; paintTokBadge(); showEmpty();
};

initShell();
initWorkView();
initInputRow();
setMode("chat");                                   // 默认对话态（不持久化上次的「工作」态，避免刷新后落空）
paintTokBadge();                                   // 构建工具条 token 徽标并显示累计值
initScroll();
initWorkDir();
initFolder();
initExpert();
initProbeButton();
// 本机探针：启动时探一次，之后每 15 秒刷新（CPU/内存是实时值）
pollClientProbe();
setInterval(pollClientProbe, 15000);
/* 嵌入 index.html 时，切换到「对话」标签后聚焦输入框（app.js 会调用） */
window.ChatFocusInput = () => inputEl.focus();
/* 标签页隐藏期间加载失败不影响重新聚焦；仅当元素存在时初始聚焦（独立页） */
if(!document.getElementById("view-chat")) inputEl.focus();
