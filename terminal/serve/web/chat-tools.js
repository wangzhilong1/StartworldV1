/* chat-tools.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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
  activeMsgsEl().appendChild(d);
  toBottom();
  return bubble;
}

function addError(text){ add("error", text); }
/* 工作区/目录/文件夹/模式等「系统状态提示」走右下角 toast，不往对话流里塞红色气泡。
   否则对话模式下刷新自动恢复工作区时，会冒出「命令/终端目录已绑定」这类工作态信息，
   看起来像对话模式和工作模式串台。真正的执行错误仍用 addError()。 */
function wvNotice(text, kind){
  if(typeof toast === "function") toast(kind || "info", String(text), "", 3200);
  else if(typeof console !== "undefined" && console.info) console.info("[startWorld]", text);
}

/* SVG 图标（Heroicons 风格，currentColor 跟随主题）——扁平克制，替代 emoji，跨平台一致 */
const SVG_ICO = {
  globe:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>',
  terminal:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>',
  camera:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h4l2-2h4l2 2h4a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1z"/><circle cx="12" cy="12" r="3.4"/></svg>',
  cursor:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3l14 8-6 1.2L10 18z"/></svg>',
  keyboard:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h.01M18 14h.01M9 14h6"/></svg>',
  window:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M7 6.5h.01M10 6.5h.01"/></svg>',
  file:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  save:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><path d="M17 21v-8H7v8M7 3v5h8"/></svg>',
};
/* fs_* 专用文件工具：直接操作用户选中的工作区文件夹（fsOp），比 browser+window.fs
   少一层 JS 包装、比 exec 可靠（exec 写不到工作区）。专为程序开发落盘而生。 */
const TOOL_META = {
  fs_list:  {ep:"(工作区)", tag:"列目录", icon:SVG_ICO.file, label:"列出目录", kind:"fs"},
  fs_read:  {ep:"(工作区)", tag:"读文件", icon:SVG_ICO.file, label:"读取文件", kind:"fs"},
  fs_write: {ep:"(工作区)", tag:"写文件", icon:SVG_ICO.save, label:"写入文件", kind:"fs"},
  fs_append:{ep:"(工作区)", tag:"追加",   icon:SVG_ICO.save, label:"追加文件", kind:"fs"},
  fs_mkdir: {ep:"(工作区)", tag:"建目录", icon:SVG_ICO.file, label:"创建目录", kind:"fs"},
  fs_remove:{ep:"(工作区)", tag:"删除",   icon:SVG_ICO.file, label:"删除文件", kind:"fs"},
  browser:{ep: "(浏览器沙盒)", tag: "浏览器执行", icon: SVG_ICO.globe,    label: "浏览器执行", kind: "code"},
  exec:   {ep: "/api/exec",    tag: "PowerShell", icon: SVG_ICO.terminal, label: "执行命令", kind: "cmd"},
  screen: {ep: "/api/screen",  tag: "截屏",       icon: SVG_ICO.camera,   label: "查看屏幕", kind: "shot"},
  mouse:  {ep: "/api/mouse",   tag: "鼠标",       icon: SVG_ICO.cursor,   label: "鼠标操作", kind: "gui"},
  key:    {ep: "/api/key",     tag: "键盘",       icon: SVG_ICO.keyboard, label: "键盘输入", kind: "gui"},
  window: {ep: "/api/window",  tag: "窗口",       icon: SVG_ICO.window,   label: "窗口管理", kind: "gui"},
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
  const nm = call.name || "";
  if(TOOL_META[nm] && TOOL_META[nm].kind === "fs"){
    const p = call.path || "(未给路径)";
    if(nm === "fs_write" || nm === "fs_append") return p + "（" + String(call.content || "").length + " 字符）";
    return p;
  }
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
    + ((name === "fs_write" || name === "fs_append") && call.path ? '<button class="t-viewcode" type="button" data-p="'+escHtml(call.path)+'">查看代码</button>' : '')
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
    // 防卡死：工具输出可能极大（读大文件/文件夹列表几十万字符），整段塞进 <pre> 会卡死主线程。
    // 卡片只显示前 8000 字符，完整结果仍通过 fmtResult 送给模型（那边另有 6000 上限），不影响任务。
    const TOUT_MAX = 8000;
    const clip = s => { s = String(s || ""); return s.length > TOUT_MAX
      ? escHtml(s.slice(0, TOUT_MAX)) + '\n…（输出过长，仅显示前 ' + TOUT_MAX + ' 字符；完整结果已送入模型上下文）'
      : escHtml(s); };
    if(result.image){
      body += '<img class="shotimg" src="' + result.image + '" alt="屏幕截图" title="点击放大">';
      if(result.output) body += '<pre class="tout">' + clip(result.output) + '</pre>';
    }else{
      const txt = (result.output || "") + (result.error ? "\n" + result.error : "");
      body += '<pre class="tout">' + (txt ? clip(txt) : "(无输出)") + '</pre>';
    }
    body += '</div>';
  }
  body += '</div>';
  card.innerHTML = head + body;
  const headEl = card.querySelector(".thead");
  headEl.onclick = e=>{
    if(e.target.closest(".tcopy") || e.target.closest(".t-viewcode")) return;
    card.classList.toggle("open");
  };
  const viewBtn = card.querySelector(".t-viewcode");
  if(viewBtn) viewBtn.onclick = e=>{
    e.stopPropagation();
    const p = viewBtn.getAttribute("data-p");
    if(typeof genCodeFiles !== "undefined" && genCodeFiles.has(p)){
      genCodeActive = p;
      if(typeof renderCodePreview === "function") renderCodePreview();
      if(typeof showWorkTask === "function") showWorkTask();
      const pane = document.getElementById("wv-tp-code");
      if(pane) pane.scrollIntoView({behavior:"smooth", block:"nearest"});
    }else if(typeof ideOpenFile === "function") ideOpenFile(p);
  };
  const copy = card.querySelector(".tcopy");
  if(copy) copy.onclick = e=>{
    e.stopPropagation();
    navigator.clipboard.writeText(cmdText).then(()=>{ copy.textContent = "✓"; setTimeout(()=> copy.textContent = "复制", 1200); });
  };
  const shot = card.querySelector(".shotimg");
  if(shot) shot.onclick = ()=> window.open(shot.src, "_blank");
  activeMsgsEl().appendChild(card);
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
function hasUnclosedTool(text){
  const openAll = [...text.matchAll(TOOL_OPEN_RE)];
  if(!openAll.length) return false;
  const lastOpen = openAll[openAll.length - 1];
  return !TOOL_CLOSE_SEARCH.test(text.slice(lastOpen.index + lastOpen[0].length));
}
/* 坏 JSON 兜底：模型的 browser.code 常含 \x08/\x02 这类 JS 专有转义（JSON 不认）、裸换行，
   或被 max_tokens 截断在代码中间——上述 JSON.parse 候选会全失败。此时从原始文本里
   正则抠出 name 与各字段的字面值（不解析转义，JS 源码本就该原样保留），拼成调用对象。
   这样超长混淆 JS 能真正被执行，而不是退化成「格式无法识别」→ 模型困惑 → 空回复死循环。 */
const TOOL_FIELD_KEYS = "name|code|command|js|script|cmd|shell|path|file|filepath|content|data|text|timeout|target|action|keys|recursive";
function salvageCall(body){
  const nameM = body.match(/"?\bname"?\s*:\s*"?([A-Za-z_][\w]*)/i) ||
                body.match(/\b(exec|browser|fs_[a-z]+|screen|mouse|key|window|bash|shell|cmd|javascript|js)\b/i);
  if(!nameM) return null;
  const name = nameM[1];
  function grab(keys){
    const km = body.match(new RegExp('"?(?:' + keys + ')"?\\s*:\\s*"', "i"));
    if(!km) return null;
    const rest = body.slice(km.index + km[0].length);
    const nxt = rest.search(new RegExp('"?\\b(?:' + TOOL_FIELD_KEYS + ')\\b"?\\s*:'));
    const val = nxt >= 0 ? rest.slice(0, nxt) : rest;
    return val.replace(/["\\,}\s]+$/, "");   // 去掉尾部的引号/逗号/右花括号残留
  }
  const code = grab("code|js|script"), command = grab("command|cmd|shell");
  const path = grab("path|file|filepath"), content = grab("content|data|text");
  const timeoutM = body.match(/"?timeout"?\s*:\s*(\d+)/);
  const targetM = body.match(/"?target"?\s*:\s*"(client|server)"/i);
  const o = {name, timeout: timeoutM ? +timeoutM[1] : 60};
  if(targetM) o.target = targetM[1].toLowerCase();
  if(code != null) o.code = code;
  if(command != null) o.command = command;
  if(path != null) o.path = path;
  if(content != null) o.content = content;
  if(!o.code && !o.command && !o.content && !/^(fs_list|screen|window|key)$/.test(name)) return null;
  return o;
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
  return salvageCall(cleaned);   // 最后兜底：坏转义/裸换行/截断的原始 JS
}

/* ---------- 调用修复层 ----------
   本地小模型常把工具调用写歪：chodo({...}) 函数式包裹、[...] 数组包裹、字段用 cmd/cwd/tool、
   名称带中文装饰（"exec（带权限检查）"）、用 bash/shell 等别名。这里统一归一化成标准调用，
   能救出来就照常执行，而不是报「格式不对」让任务空转。 */
const TOOL_NAME_ALIASES = {bash:"exec", shell:"exec", powershell:"exec", cmd:"exec", terminal:"exec",
  run_command:"exec", run_cmd:"exec", execute:"exec", command:"exec", javascript:"browser", js:"browser",
  /* 文件工具别名：模型常见的各种写法都归一到 fs_* 家族 */
  read_file:"fs_read", readfile:"fs_read", read:"fs_read", cat:"fs_read", get_file:"fs_read", fs_get:"fs_read",
  write_file:"fs_write", writefile:"fs_write", save_file:"fs_write", savefile:"fs_write", create_file:"fs_write",
  put_file:"fs_write", fs_put:"fs_write", file_write:"fs_write",
  append_file:"fs_append", appendfile:"fs_append", file_append:"fs_append",
  list_dir:"fs_list", listdir:"fs_list", ls:"fs_list", dir:"fs_list", list_files:"fs_list", glob:"fs_list",
  make_dir:"fs_mkdir", mkdirp:"fs_mkdir", create_dir:"fs_mkdir",
  delete_file:"fs_remove", remove_file:"fs_remove", delete:"fs_remove", rm:"fs_remove"};
function isCallLike(c){
  if(!c || typeof c !== "object") return false;
  const name = String(c.name ?? c.tool ?? c.tool_name ?? c.function ?? "").toLowerCase();
  const hasFields = c.command != null || c.cmd != null || c.code != null || c.js != null || c.script != null || c.path != null || c.file != null;
  if(/exec|shell|bash|browser|screen|mouse|key|window|terminal|command|fs_|file|read|write|list|dir|mkdir|remove|delete/.test(name)) return true;
  return !!(name && hasFields);
}
function normalizeCall(raw){
  let c = Array.isArray(raw) ? raw[0] : raw;
  if(!c || typeof c !== "object" || Array.isArray(c)) return null;
  let name = String(c.name ?? c.tool ?? c.tool_name ?? c.function ?? "").trim();
  name = name.replace(/[（(].*$/, "").replace(/^[^A-Za-z]+/, "").toLowerCase();   // 剥「exec（带权限检查）」类装饰
  if(TOOL_NAME_ALIASES[name]) name = TOOL_NAME_ALIASES[name];
  let command = String(c.command ?? c.cmd ?? c.shell ?? c.command_line ?? "").trim();
  let code = String(c.code ?? c.js ?? c.script ?? c.snippet ?? "").trim();
  const path = String(c.path ?? c.file ?? c.filepath ?? c.file_path ?? c.filename ?? c.target_path ?? "").trim()
    .replace(/^[\\./]+/, "").replace(/\\/g, "/");   // 相对工作区根，剥掉 ./ 前缀、反斜杠转 /
  const content = c.content ?? c.data ?? c.text ?? c.body ?? c.contents;
  if(!TOOL_META[name]){
    // 名称不可识别但字段齐备：按字段猜工具类型
    if(path && (content != null || c.raw)) name = "fs_write";
    else if(path && /read|看|读/.test(String(c.action || ""))) name = "fs_read";
    else if(code && !command) name = "browser";
    else if(command || code) name = "exec";
    else return null;
  }
  const call = {name, timeout: Number(c.timeout ?? c.timeout_s ?? c.time_out) || 60};
  if(TOOL_META[name] && TOOL_META[name].kind === "fs"){
    call.path = path;
    // fs_list 允许空路径：列出工作区根目录（模型常写 path:"" 或干脆不写 path）
    if(!call.path && name !== "fs_list") return null;   // 其余文件工具没路径救不了
    if(name === "fs_write" || name === "fs_append") call.content = content == null ? "" : String(content);
    if(name === "fs_remove") call.recursive = c.recursive === true || c.recursive === "true" || c.recursive === 1;
    return call;
  }
  if(name === "exec"){ call.command = command || code; call.target = String(c.target ?? c.where ?? c.run_at ?? ""); }
  else if(name === "browser"){ call.code = code || command; call.target = String(c.target ?? ""); }
  else if(name === "screen"){ /* 无参数 */ }
  else if(name === "mouse"){ call.action = c.action || c.act || "click"; call.x = c.x; call.y = c.y; call.x2 = c.x2; call.y2 = c.y2; }
  else if(name === "key"){ call.keys = c.keys || c.key || ""; call.text = c.text || c.content || ""; }
  else if(name === "window"){ call.action = c.action || c.act || "list"; call.title = c.title || ""; }
  if(name === "exec" && !call.command) return null;      // 有名无令，救不了
  if(name === "browser" && !call.code) return null;
  return call;
}
/* 兼容 Claude 风格 XML 工具调用：<tool_call><function=fs_list><parameter=path>…</parameter></function></tool_call>
   （本地小模型常从别的助手模板里学会这种写法，以前只会报「格式无法识别」然后空转。） */
function collectXmlCalls(text){
  const out = [];
  for(const m of text.matchAll(/<tool_call\b[^>]*>([\s\S]*?)<\/tool_call>/gi)){
    const body = m[1] || "";
    const nm = body.match(/<\s*function\s*=\s*["']?([A-Za-z_][\w.-]*)["']?\s*>/i)
            || body.match(/<\s*function\b[^>]*>\s*([A-Za-z_][\w.-]*)\s*<\/function>/i)
            || body.match(/<\s*function\b[^>]*\bname\s*=\s*["']([^"']+)["']/i);
    if(!nm) continue;
    const raw = {name: nm[1]};
    const PRE = /<\s*parameter(?:\s*=\s*|\s+name\s*=\s*)\s*["']?([A-Za-z_][\w.-]*)["']?\s*>\s*([\s\S]*?)\s*<\/parameter>/gi;
    let any = false;
    for(const p of body.matchAll(PRE)){ raw[p[1]] = p[2]; any = true; }
    if(!any){
      const P2 = /<\s*parameter\b[^>]*>\s*([\s\S]*?)\s*<\/parameter>/gi;
      let i = 0;
      for(const p of body.matchAll(P2)) raw["p" + (++i)] = p[1];
    }
    const call = normalizeCall(raw);
    if(call) out.push({start:m.index, end:m.index + m[0].length, call});
  }
  return out;
}

/* 从正文抢救裸调用（模型忘写 <tool> 标签时的三种形态）：
   ① fn({...}) 函数式   ② ```json 围栏   ③ 行首裸 JSON/数组。
   返回 [{json, start, end}]（按出现顺序）。 */
function collectLoose(text){
  const out = [];
  const push = (json, start, end)=>{
    const c = tryParseCall(json);
    if(c && isCallLike(c) && normalizeCall(c)) out.push({json, start, end});
  };
  const FN_RE = /([A-Za-z_$][\w$]{0,30})\s*\(\s*(\{[\s\S]{0,2000}?\})\s*\)/g;
  for(const m of text.matchAll(FN_RE)) push(m[2], m.index, m.index + m[0].length);
  const FENCE_RE = /```(?:json|js)?\s*\n?(\{[\s\S]{0,2000}?\})\s*\n?```/g;
  for(const m of text.matchAll(FENCE_RE)) push(m[1], m.index, m.index + m[0].length);
  const BARE_RE = /(^|\n)\s*(\[\s*\{[\s\S]{0,2000}?\}\s*\]|\{\s*["“]?name["”]?\s*:)/g;
  for(const m of text.matchAll(BARE_RE)){
    const from = m.index + m[1].length;
    const seg = text.slice(from, from + 2100);
    const lastBrace = seg.lastIndexOf("}");
    if(lastBrace < 0) continue;
    const cand = seg[0] === "[" ? seg.slice(0, seg.lastIndexOf("]") + 1) || seg.slice(0, lastBrace + 1) : seg.slice(0, lastBrace + 1);
    push(cand, from, from + cand.length);
  }
  // 区间去重（后一个包含前一个时丢弃前者）
  out.sort((a,b)=> a.start - b.start || b.end - a.end);
  return out.filter((x,i)=> i === 0 || x.start >= out[i-1].end);
}
/* ---------- 裸文件块（免转义写入）----------
   让模型把整个文件内容原样放进 <<<FILE:相对路径>>> … <<<END>>> 块里，
   系统解析成 fs_write 调用并把块从正文剔除。比把文件塞进 JSON 字符串
   （引号/换行/反斜杠全要转义）可靠一个数量级——这是"代码真实落盘"的主力通道。
   追加写用 <<<APPEND:路径>>> … <<<END>>>。 */
/* 容错：模型常把 <<< 写成 <<、把 : 写成中文冒号、把 >>> 写成 >>；只要成对出现就照常落盘，
   不再把整段协议文本当正文糊在对话里。 */
const FILE_BLOCK_RE = /<{2,3}\s*(FILE|APPEND)\s*[:：]?\s*([^>\n]{1,300}?)\s*>{2,3}\r?\n?([\s\S]*?)\r?\n?<{2,3}\s*END\s*(?:FILE|APPEND)?\s*>{2,3}/gi;
function collectFileBlocks(text){
  const out = [];
  for(const m of text.matchAll(FILE_BLOCK_RE)){
    const op = m[1].toUpperCase() === "APPEND" ? "fs_append" : "fs_write";
    const path = m[2].trim().replace(/\\/g, "/").replace(/^[\\./]+/, "");
    const call = normalizeCall({name: op, path, content: m[3]});
    if(call) out.push({call, start: m.index, end: m.index + m[0].length});
  }
  return out;
}
/* 只剥 <tool> 标签块与尾部残块，保留裸调用原文（供 parseTools 抢救） */
function stripToolMarkup(text){
  let out = text.replace(TOOL_BLOCK_RE, "");
  const openAll = [...out.matchAll(TOOL_OPEN_RE)];
  if(openAll.length){
    const lastOpen = openAll[openAll.length - 1];
    if(!TOOL_CLOSE_SEARCH.test(out.slice(lastOpen.index + lastOpen[0].length)))
      out = out.slice(0, lastOpen.index);            // 尾部残块（被截断的半截调用）同样不显示
  }
  return out;
}
function stripFileBlocks(text){
  let out = text.replace(FILE_BLOCK_RE, "");
  // 尾部被截断的半截文件块（有 <<<FILE: 开头但没有 END）同样不能漏进正文
  const opens = [...out.matchAll(/<{2,3}\s*(?:FILE|APPEND)\s*[:：]?[^>\n]*?>{2,3}/gi)];
  if(opens.length){
    const last = opens[opens.length - 1];
    if(!/<<<\s*END\s*(?:FILE|APPEND)?\s*>>>/i.test(out.slice(last.index + last[0].length)))
      out = out.slice(0, last.index);
  }
  return out;
}
function stripToolBlocks(text){
  let out = stripToolMarkup(text).replace(/<tool_call\b[^>]*>[\s\S]*?<\/tool_call>/gi, "");
  // 抢救出的裸调用原始文本同样不能漏进回复正文
  const loose = collectLoose(out);
  for(let i = loose.length - 1; i >= 0; i--)
    out = out.slice(0, loose[i].start) + out.slice(loose[i].end);
  out = stripFileBlocks(out);
  // 残留协议碎片（截断的 XML 调用、落单的 END 标记、半截 FILE 块）一律不显示在正文里
  return out.replace(/<tool_call\b[^>]*>[\s\S]*$/i, "")
            .replace(/<{2,3}\s*(?:FILE|APPEND)\s*[:：]?[^>\n]*>{2,3}[\s\S]*$/i, "")
            .replace(/<{2,3}\s*END\s*(?:FILE|APPEND)?\s*>{2,3}/gi, "");
}
function parseTools(text){
  const out = [];
  const bad = s => ({name:"_bad", command:"(格式无法修复) " + s.slice(0, 120)});
  // 统一按文本出现顺序合并：<tool> 标签块、尾部残块、裸调用、裸文件块
  const seq = [];
  for(const m of text.matchAll(TOOL_BLOCK_RE)){
    const call = normalizeCall(tryParseCall(m[0].replace(TOOL_OPEN_RE, "").replace(TOOL_CLOSE_RE, "")));
    seq.push({index: m.index, call: call || bad(m[0])});
  }
  const openAll = [...text.matchAll(TOOL_OPEN_RE)];
  if(openAll.length){
    const lastOpen = openAll[openAll.length - 1];
    const after = text.slice(lastOpen.index + lastOpen[0].length);
    if(!TOOL_CLOSE_SEARCH.test(after)){                 // 尾部残块：闭标签缺失（截断或忘写）
      const call = normalizeCall(tryParseCall(after));
      if(call) seq.push({index: lastOpen.index, call});
      else seq.push({index: lastOpen.index, call: bad(after)});
    }
  }
  // Claude 风格 XML 工具调用（<tool_call><function=…><parameter=…>）
  for(const X of collectXmlCalls(text)) seq.push({index: X.start, call: X.call});
  // 裸调用抢救：模型忘写 <tool> 标签（chodo({...})、```json 围栏、行首裸 JSON）时照样执行
  const residue = stripFileBlocks(stripToolMarkup(text));
  for(const L of collectLoose(residue)){
    const call = normalizeCall(tryParseCall(L.json));
    if(call) seq.push({index: L.start, call});
  }
  // 裸文件块：<<<FILE:路径>>>…<<<END>>> → fs_write / fs_append（主力落盘通道）
  for(const fb of collectFileBlocks(text)) seq.push({index: fb.start, call: fb.call});
  seq.sort((a,b)=> a.index - b.index);
  for(const s of seq) out.push(s.call);
  return out;
}

/* 行级差异统计（近似 diff）：旧/新文本按行多重集对比，算出 ± 行数。
   用于「改动文件」面板的 +a -d 展示，不追求精确 diff 算法，够展示即可。 */
function lineDiffStats(oldT, newT){
  oldT = String(oldT||""); newT = String(newT||"");
  if(!oldT) return {add: newT ? newT.split("\n").length : 0, del: 0};   // 新建文件：全为新增
  const cnt = m => { const s = new Map(); for(const l of m) s.set(l, (s.get(l)||0)+1); return s; };
  const ca = cnt(oldT.split("\n")), cb = cnt(newT.split("\n"));
  let add = 0, del = 0;
  for(const [l, n] of ca){ const m2 = cb.get(l)||0; if(n > m2) del += n - m2; }
  for(const [l, n] of cb){ const m2 = ca.get(l)||0; if(n > m2) add += n - m2; }
  return {add, del};
}

/* 本机执行统一走常驻本机 8095 服务的 /api/exec（服务在本机 subprocess 执行，等价于控制本机）。
   桌面壳已移除；不回退探针。wvDesktopReady 保留为恒 false 的兼容占位，避免旧引用报错。 */
function wvDesktopReady(){ return false; }

async function runTool(call){
  if(!ctrl) ctrl = new AbortController();   // 非标准入口直接调用时的兜底，避免 signal 为空
  const name = call.name || "exec";
  if(name === "_bad")
    return {ok:false, exit:null, output:"", error:"工具调用格式无法识别，未执行。必须严格按这个格式输出：\n" +
      "<tool>{\"name\":\"exec\",\"command\":\"要执行的 PowerShell 命令\",\"target\":\"client\",\"timeout\":60}</tool>\n" +
      "文件读写用专用工具：<tool>{\"name\":\"fs_write\",\"path\":\"相对路径\",\"content\":\"内容\"}</tool>，或免转义裸块 <<<FILE:相对路径>>>内容<<<END>>>；" +
      "列目录用 <tool>{\"name\":\"fs_list\",\"path\":\"\"}</tool>（path 为空表示工作区根目录）；" +
      "注意：① 字段名是 command（不是 cmd/cwd）；② 整个调用包在 <tool>…</tool> 标签里，不要写成 chodo(...) 等函数调用、不要用 [ ] 数组包裹；" +
      "③ JSON 字符串里 Windows 路径的反斜杠必须双写（C:\\\\Users）；④ target 填 client 表示在你这台电脑执行，不填则在服务端执行。请修正后重试。"};
  const meta = TOOL_META[name];
  if(!meta) return {ok:false, exit:null, output:"", error:"未知工具 " + name};
  /* ---------- fs_* 工作区文件工具 ----------
     直接经 fsOp 操作用户选中的文件夹（唯一真正落在用户工作目录里的通道）。
     写入成功时算 ±行数并注册进「改动文件」面板（TRAE 式）。 */
  if(meta.kind === "fs"){
    if(typeof fsOp !== "function")
      return {ok:false, exit:null, output:"", error:"文件系统模块未加载，无法操作工作区"};
    const path = call.path || "";
    try{
      if(name === "fs_list"){
        const items = await fsOp("list", [path]);
        if(!Array.isArray(items) || !items.length) return {ok:true, exit:0, output:"（空目录）"};
        const lines = items.map(it=> (it.kind === "directory" ? "[目录] " : "[文件] ") + it.name +
          (it.size != null ? "  (" + it.size + " B)" : ""));
        return {ok:true, exit:0, output: lines.join("\n") + (lines.length ? "\n共 " + items.length + " 项" : "")};
      }
      if(name === "fs_read"){
        const t = await fsOp("read", [path]);
        return {ok:true, exit:0, output: String(t) + (typeof t === "string" && t.length ? "" : "（空文件）"),
                __fileText: String(t)};
      }
      if(name === "fs_write" || name === "fs_append"){
        let oldText = "";
        try{ oldText = await fsOp("read", [path]); }catch{ oldText = ""; }   // 新文件无旧内容
        const res = await fsOp(name === "fs_write" ? "write" : "append", [path, call.content || ""]);
        const newText = name === "fs_write" ? String(call.content || "")
          : String(oldText || "") + String(call.content || "");
        const d = lineDiffStats(oldText, newText);
        if(typeof registerFileChange === "function") registerFileChange(path, d.add, d.del, name, oldText, newText);
        // 任务面板右侧代码预览：把本次写入的内容实时显示出来
        if(typeof registerGenCode === "function") registerGenCode(path, name === "fs_write" ? call.content : newText, d.add, d.del);
        if(typeof ideAfterWrite === "function") ideAfterWrite(path);
        // 改动元数据随工具结果持久化进会话历史：刷新/切会话后可完整恢复改动列表、撤销与汇总卡
        const __change = {path, add:d.add, del:d.del, op:name, oldText:String(oldText||""), newText:String(newText||""), ts:Date.now()};
        return {ok:true, exit:0, output:"✅ 已" + (name === "fs_write" ? "写入" : "追加到") + " " + path +
          "（" + String(call.content || "").length + " 字符，+" + d.add + " / -" + d.del + " 行）——文件已真实保存到工作区文件夹。", __change};
      }
      if(name === "fs_mkdir"){
        await fsOp("mkdir", [path]);
        return {ok:true, exit:0, output:"✅ 已创建目录 " + path};
      }
      if(name === "fs_remove"){
        let removedText = "";
        try{ removedText = await fsOp("read", [path]); }catch{}
        await fsOp("remove", [path, call.recursive === true]);
        if(typeof registerFileChange === "function") registerFileChange(path, 0, 0, "fs_remove", removedText, "");
        if(typeof ideAfterWrite === "function") ideAfterWrite(path);
        return {ok:true, exit:0, output:"✅ 已删除 " + path + (call.recursive === true ? "（递归）" : ""),
          __change:{path, add:0, del:0, op:"fs_remove", oldText:String(removedText||""), newText:"", ts:Date.now()}};
      }
    }catch(e){
      const msg = String(e && e.message || e);
      const hint = /只读|readwrite/i.test(msg)
        ? "当前工作区是只读授权，无法写回。请在工作模式里重新选择文件夹并允许「编辑文件」。"
        : /尚未选择文件夹/.test(msg)
          ? "尚未选择工作区文件夹：请点工作页的「📂 选择文件夹」授权后重试。"
          : "";
      return {ok:false, exit:null, output:"", error:"文件操作失败：" + msg + (hint ? "\n" + hint : "")};
    }
  }
  // 工作模式纠错：已选中文件夹时，exec 的工作目录不是该文件夹（可能在缓存区），禁止用它写文件。
  // 写文件一律走 browser 工具的 window.fs —— 那是唯一真正写回用户选中文件夹的通道。
  if(name === "exec" && workMode && (typeof FS_DIR !== "undefined" ? (FS_DIR || FS_MEM) : false)){
    const _cmd = call.command || "";
    if(/(?:Set-Content|Add-Content|Out-File|WriteAllText|WriteAllBytes|\[System\.IO\.File\]|New-Item[^\n]*-ItemType\s+File)/i.test(_cmd)){
      return {ok:false, exit:null, output:"", error:"工作模式纠错：exec 只用来查询 / 运行命令，写文件请改用专用文件工具 fs_write/fs_append（JSON 带 path+content），或免转义裸块 <<<FILE:相对路径>>>文件内容<<<END>>>——两者都会真实写回工作区文件夹「" + FS_LABEL + "」。exec 的默认目录虽然已绑定到该文件夹，但用 PowerShell 拼路径容易转义出错。"};
    }
  }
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
  // target:"client" —— 在用户这台电脑上真实执行。桌面壳已移除，统一走常驻本机 8095 的 /api/exec。
  // 服务运行在本机，agent.run_command 在本机 subprocess 执行，等价于只控制本机；不回退探针。
  if(name === "exec" && isClientTarget(call)){
    const cliTmo = Math.min(600, Math.max(1, Number(call.timeout) || 60));
    const payload = {command: call.command || "", timeout: cliTmo, cwd: (typeof workDir !== "undefined" ? workDir : "")};
    const toolMs = (cliTmo + 15) * 1000;
    for(let attempt = 0; attempt < 2; attempt++){
      if(attempt > 0) await new Promise(r=>setTimeout(r, 600));
      try{
        const ts = (window.AbortSignal && AbortSignal.timeout) ? AbortSignal.timeout(toolMs) : null;
        const sg = (ts && AbortSignal.any) ? AbortSignal.any([ctrl.signal, ts]) : ctrl.signal;
        const r = await fetch(AGENT + "/api/exec", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify(payload), signal: sg
        });
        return await r.json();
      }catch(e){
        if(e.name === "AbortError" || e.name === "TimeoutError" || ctrl.signal.aborted)
          return {ok:false, exit:null, output:"", error:"本机执行超时或已中止"};
        if(attempt === 0) continue;
        return {ok:false, exit:null, output:"", error:"本机执行接口不可达（请确认 8095 服务在运行）：" + (e.message || "网络错误")};
      }
    }
  }
  let payload;
  if(name === "mouse") payload = {action: call.action || "click", x: call.x | 0, y: call.y | 0,
                                  x2: call.x2, y2: call.y2};
  else if(name === "key") payload = {keys: call.keys || "", text: call.text || ""};
  else if(name === "window") payload = {action: call.action || "list", title: call.title || ""};
  else if(name === "screen") payload = {};
  else payload = {command: call.command || "", timeout: call.timeout || 60, cwd: workDir};
  // 工具调用前端超时兜底：agent 侧单条命令最长可到 600s，卡住的命令不该把整个任务挂住
  const toolMs = ((call.timeout || 60) + 15) * 1000;
  for(let attempt = 0; attempt < 2; attempt++){        // 网络抖动/服务重启窗口：最多重试 1 次
    if(attempt > 0) await new Promise(r=>setTimeout(r, 600));
    try{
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
        if(ctrl.signal.aborted) throw e;              // 用户主动停止：原样上抛
        return {ok:false, exit:null, output:"", error:"工具执行超时，已跳过并继续"};
      }
      if(attempt === 0 && !ctrl.signal.aborted) continue;  // 纯网络异常：重试一次
      return {ok:false, exit:null, output:"", error:"本机执行接口不可达（请确认 8095 服务在运行）"};
    }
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

