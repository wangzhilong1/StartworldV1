/* chat-core.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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

专用文件工具（操作用户选中的工作区文件夹，路径相对文件夹根、用 / 分隔；程序开发/文档产出的首选通道）：
<tool>{"name":"fs_list","path":"子目录，留空列根目录"}</tool>（列出目录内容）
<tool>{"name":"fs_read","path":"相对路径"}</tool>（读取文件全文）
<tool>{"name":"fs_write","path":"相对路径","content":"文件完整最终内容"}</tool>（新建/覆盖写入）
<tool>{"name":"fs_append","path":"相对路径","content":"追加内容"}</tool>
<tool>{"name":"fs_mkdir","path":"目录路径"}</tool> ／ <tool>{"name":"fs_remove","path":"路径","recursive":true}</tool>（recursive 仅用于目录）
写整个文件还有更可靠的**免转义裸块**格式（推荐——内容原样书写，无需 JSON 转义，不会因引号/换行/反斜杠出错）：
<<<FILE:相对路径/文件名.java>>>
（文件的完整最终内容，原样放这里）
<<<END>>>
系统会把块内内容真实写入该路径并从回复正文隐藏此块；追加用 <<<APPEND:相对路径>>> 内容 <<<END>>>。
<tool>{"name":"screen"}</tool>
<tool>{"name":"mouse","action":"click|dblclick|rclick|move|drag","x":123,"y":456}</tool>
<tool>{"name":"key","keys":"ctrl+s"}</tool> 或 <tool>{"name":"key","text":"要键入的文字"}</tool>
<tool>{"name":"window","action":"list|activate|min|max|close","title":"标题关键字"}</tool>

规则：
- **浏览器可直接读的环境从【客户端环境】取**：用户问「我的系统/浏览器/屏幕/分辨率/CPU 型号/核心数/内存大小/GPU/显卡/时区/语言/网络」时，直接依据【客户端环境】区块回答，不必调用工具——服务端宿主机可能与用户设备完全不同，它的值不是用户的。
- **实时资源（CPU 占用率 / 内存占用 / 进程 / 磁盘）**：用 exec+\"target\":\"client\" 由常驻本机 8095 服务在本机查询；普通浏览器若系统消息里有【客户端本机实时资源】区块（本机探针实测），直接引用其中数值回答，这就是用户设备的真实情况。若标注「不可用」且 exec 也失败，如实告知本机执行服务（8095）当前不可达，引导确认服务在运行。绝不拿服务端的 CPU/内存当用户的。
- **本地信息必须真正执行，禁止只列命令让用户自己跑**：用户问的是「你/这台电脑/我电脑上装了哪些软件、Python/Node/Go 版本、某个本地文件、磁盘、进程、注册表」等浏览器读不到的本机信息时，用 exec 并把 target 参数设为 client（"target":"client"）——命令由常驻本机 8095 服务在本机运行并把结果返回给你。**必须实际调用工具拿到结果再回答，绝不能只把命令写成代码块让用户自己去运行——那等于没干活。** 若返回失败，如实按工具结果引导确认 8095 服务在运行。严禁说『因为是网页/浏览器环境所以做不到』『我不具备在你电脑执行命令的能力』『请你自己复制命令运行』——这些都是编造的借口。也不要拿服务端的路径/软件列表/CPU/内存冒充用户的电脑。
- **纯浏览器执行（browser 工具）是真的能跑代码的**：用户要求「在浏览器里执行/不依赖服务端/换台电脑也能用」时，输出 <tool>{"name":"browser","code":"..."}</tool>，代码会在用户浏览器内的沙盒中自动运行，console.log/返回值回传给你。这是纯粹的浏览器端执行，零安装、换任何电脑都能用。严禁声称『网页环境做不到』『我无法控制浏览器』『需要 WebContainer/StackBlitz/CodeSandbox 等外部工具』『请你自己在本地运行』——这些全是编造的借口，浏览器沙盒本就能执行 JS。只有需要读真实本机文件/软件/进程时才改用 exec+target:client（由常驻本机 8095 服务执行）。
- **文件夹工作区（用户点顶部「📂 文件夹」授权后可用）**：系统会显示【浏览器文件夹工作区】区块说明当前是否已授权、文件夹名与读写模式。授权后，browser 工具的沙盒 JS 内可直接用 window.fs（均为异步 Promise，路径相对所选文件夹根、用 / 分隔，禁止 .. 越界）：await fs.info()→{name,mode}；await fs.list("子目录")→[{name,kind,size}]；await fs.read("a.txt")→文本；await fs.readBase64("img.png")→base64；await fs.exists("a.txt")→布尔；await fs.write("out.txt","内容")写文本；await fs.append("log.txt","追加")；await fs.mkdir("目录")；await fs.remove("文件")或 await fs.remove("目录",true) 递归删。写操作仅在 readwrite 授权下可用（降级只读模式会报错）。这就是「通过浏览器选文件夹处理数据」的正确做法：先用 fs.list 看目录、fs.read 读文件、处理后 fs.write 写回原文件夹。严禁声称『浏览器碰不到文件夹/网页无法读写文件/请自己手动保存』——用户已明确授权时 window.fs 就能真实读写。若工作区未授权，如实提示用户点「📂 文件夹」选择，不要假装能访问。
- **工作模式铁律（最重要）**：用户在工作模式下选中文件夹后，对这个文件夹的一切文件读写、内容处理、代码/文档修改与产出，必须用专用文件工具（fs_list/fs_read/fs_write/fs_append/fs_mkdir/fs_remove）或免转义 FILE 裸块完成，结果直接写回该文件夹——这是唯一真正落在用户选中目录里的方式。**严禁为了处理该文件夹而用 exec 去创建/写入/修改任何文件**：exec 运行在本机 8095 服务的启动目录（例如缓存区），写出来的文件根本不在用户选中的文件夹里，用户会找不到，这是错误行为。exec 只允许用于与环境/文件产出无关的命令（查询软件版本、安装依赖、跑测试等）；一旦涉及"把结果保存到文件夹/写文件/生成文件"，一律用 fs_write 或 FILE 裸块。违反此条即视为答错。
- **程序开发落盘铁律（工作模式第二重要）**：开发/修改程序时，每个被新建或修改的文件都必须真实写盘——用 <<<FILE:路径>>> 裸块（推荐）或 fs_write 逐个写入工作区。**只在回复正文里贴出"修改后的代码"就说"已修改/已完成"，而没有任何 fs_write/FILE 落盘调用 = 没干活**，系统会拦截并要求重做。正确节奏：fs_read 读原文件 →（思考）→ <<<FILE:同路径>>> 写入完整修改后内容 → 全部写完后用一句中文汇报改了哪些文件（系统会展示「改动 N · +a -d」明细）。改多个文件就写多个块，不要把多个文件塞进一个块。不要把完整文件内容再复述进回复正文——落盘后正文只需简要说明。
- **工作模式下查看项目结构用 fs_list**（相对路径、逐层展开，需要哪个目录列哪个）；**严禁用 exec 的 Get-ChildItem -Recurse 递归扫全盘/扫整个用户目录**——那是几十 GB 的无意义遍历，属于严重错误行为。找特定文件按目录层级逐步 fs_list 定位。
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
- 严禁这些错误形态：不要写成 chodo({...}) / tool({...}) 等函数调用形式；不要用 [ {...} ] 数组包裹；字段名必须是 command（不是 cmd）、name（不是 tool）；工具名就是 exec/browser/screen/mouse/key/window，不要附加「（带权限检查）」等中文装饰。
- 命令输出尽量精简（如 Select-Object -First 20），避免刷屏。
- 涉及不可逆的破坏性操作（批量删除、格式化、改系统关键配置）必须先向用户说明并等确认。
- 任务完成后输出最终回答（不带 <tool>），用 Markdown 格式（标题/列表/表格/代码块），简明说明做了什么和结果。
- 这是一场多轮对话：之前所有命令与结果都在上下文中，可直接引用，不要重做已完成的事。
- 回复若被长度截断，系统会提示你"从中断处继续"，此时直接接着写即可。
- 附件与粘贴的文件内容已由系统在发送时完整读取并直接写入对话（标注 [附件 …] 的部分），你**已经拥有全文**：直接使用即可，无需也不允许再执行任何"读取/打开文件"的步骤。
- 用户给你材料（文档/全文/表格/粘贴文本）并提出任务（校对、断句、标点、整理、翻译、改写、提取、续写等）时，**必须直接在回复里产出完整成果**：校对就逐句给出校对后的全文，断句就给出断句后的全文，整理就给出整理结果。严禁只输出"分析框架/结构说明/工作计划/处理思路/分步方案"就停笔——那不是交付，是没干活。成果再长也正常连续输出（系统会自动续写），不要因此压缩、节选或"示意几条"。只有在缺少任务必需的关键信息时才可以提问，且提问也必须附带已完成的部分。
- 你不是系统。报错（引擎超时、数据流中断、读取失败、权限不足等）只由系统产生并显示；你自行输出任何"系统报错/超时/读取失败"都是编造，一律禁止。遇到长附件时直接在全文中检索需要的部分来处理，不要整段复述原文。
- 同理，**完成宣告也只能来自真实执行**：没有调用工具真实执行过，就严禁输出「已保存」「已写入」「已生成」「已导出」「已完成」+ 文件路径这类宣告——没执行就说做了，是编造，用户什么都不会收到。要把内容存成文件：工作模式（已选工作区文件夹）用 fs_write 或 <<<FILE:路径>>> 裸块；非工作模式用 exec（PowerShell Set-Content/Out-File，路径加双引号，中文内容用 UTF8 编码）。成功后才能如实汇报；要把内容给用户看，就把完整内容直接写在正文里。
- 回复永远是对用户最后一条消息的直接、有实质内容的自然语言回答。严禁输出任何"界面状态"文案——「已在解析…」「解析中 0/4」「调用失败」「重试 N 次」「加载中」「处理中」「约 X 分钟」这类进度条/错误提示是聊天软件的界面元素，不是你要说的话，输出它们就是严重错误。用户消息再短再模糊，也必须给出实质性回应：能理解就正常回答，不能理解就具体询问想做什么；只回「OK」「好的」「嗯」这类空洞敷衍同样是错误。
- 聊天页内置浏览器沙盒：你输出 \`\`\`js 或 \`\`\`html 代码块时，代码块头部会自动出现「▶ 运行」按钮，用户点击即在浏览器沙盒中执行——js 的 console 输出和返回值会实时显示在代码块下方，html 会直接渲染成预览。适合演示算法、处理/转换数据、生成可视化页面、做小工具原型。沙盒无网络、无本机权限，碰不到文件系统；需要真实操作这台电脑（文件/命令/鼠标）时仍用工具调用。
- 信息不足时可以直接向用户提问，等用户回复后再行动，不要瞎猜关键参数（如路径、文件名）。`;

const msgsEl = document.getElementById("msgs"), chatEl = document.getElementById("chat"),
      inputEl = document.getElementById("input"), sendEl = document.getElementById("send"),
      stopEl = document.getElementById("stop"), effortEl = document.getElementById("effort"),
      agentEl = document.getElementById("agent"), modeEl = document.getElementById("mode"),
      attachEl = document.getElementById("attach"), fileEl = document.getElementById("file"),
      attachbarEl = document.getElementById("attachbar");
/* 工作模式任务执行面板：工作态内的消息/工具卡片渲染到这里，绝不跳回 #chat 对话流 */
let wvMsgsEl = null, taskInWork = false;
let renderTarget = null;   // 非空时强制消息渲染到该容器（供工作面板恢复历史用），用完即清
function activeMsgsEl(){ return renderTarget || (taskInWork && wvMsgsEl ? wvMsgsEl : msgsEl); }
function activeScrollEl(){ return taskInWork && wvMsgsEl ? wvMsgsEl : chatEl; }
let history = [], busy = false, stopFlag = false, ctrl = null;
let queue = [];                // busy 时用户发送的消息自动排队，每轮结束即插队处理
// 排队消息按模式分开保存：切换对话/工作模式时不再静默丢弃，切回来自动恢复。
let queueByMode = {chat: [], work: []};
function setQueue(a){ queue = a; queueByMode[workMode ? "work" : "chat"] = a; }
let lastHadAttach = false;     // 最近一条用户消息是否带文本附件（用于附件任务的反幻觉纠错）
// 单次任务连续执行轮数：默认不设上限（解除原 30 轮限制）。
// 仍保留重复失败 / 空回复 / 续写等护栏与用户「停止」；如需手动设上限，可在控制台执行
// localStorage.setItem("ps_max_steps", "100") 后刷新（设为 0 或删除则恢复无限）。
let MAX_STEPS = (()=>{
  try{ const v = Number(localStorage.getItem("ps_max_steps"));
       return Number.isFinite(v) && v > 0 ? Math.floor(v) : Infinity; }
  catch{ return Infinity; }
})();
function stepLabel(n){ return Number.isFinite(MAX_STEPS) ? (n + "/" + MAX_STEPS) : String(n); }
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
function saveTokenLedger(){ try{ localStorage.setItem(TOK_KEY, JSON.stringify(tokLedger)); }catch{} if(typeof wvBackupFlush === "function") wvBackupFlush(); }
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
  const liveS = tokLive ? "<span class='tklive' title='生成中的实时估算，收到引擎 usage 后自动校正'>≈+" + fmtTok(estTokens(tokLive.text)) + "…</span>" : "";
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
// 工作模式开发类任务识别（配合"只贴代码不落盘"纠错）：用户消息像开发任务才触发
const DEV_TASK_RE = /(后端|前端|接口|代码|程序|开发|实现|修改|重构|修复|bug|debug|功能|类|方法|服务|页面|组件|脚本|函数|配置文件|工程|项目)/;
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
  const sc = activeScrollEl();
  if(force || autoScroll) sc.scrollTop = sc.scrollHeight;
}
let bottomRaf = 0;
/* 流式渲染每个 chunk 都会请求滚到底：合并到每帧一次，避免高频强制同步布局 */
function scheduleBottom(){
  if(bottomRaf) return;
  bottomRaf = requestAnimationFrame(()=>{ bottomRaf = 0; toBottom(); });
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

