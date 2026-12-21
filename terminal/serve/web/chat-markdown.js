/* chat-markdown.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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
  // 随机占位符：避免正文里出现字面 "\u0000CB0\u0000" 被误认成代码块引用
  const cbToken = "\u0000CB" + Math.random().toString(36).slice(2,8) + "_";
  src = src.replace(/```(\w*)[ \t]*\r?\n?([\s\S]*?)(```|$)/g, (m,lang,code)=>{
    // 代码块内容必须转义：否则代码块里的 HTML 会被当成真实 DOM 注入（XSS）。
    // 复制/沙盒运行都读 textContent，转义后仍是原始代码，不受影响。
    codeBlocks.push({lang: lang||"", code: escHtml(code)});
    return cbToken + (codeBlocks.length-1) + cbToken;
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
    // 代码块占位符识别：手动切分而非正则，避免随机 token 被当正则元字符
    let cbIdx = -1;
    if(L.indexOf(cbToken) === 0){
      const rest = L.slice(cbToken.length), cut = rest.indexOf(cbToken);
      if(cut >= 0 && /^\d+$/.test(rest.slice(0,cut)) && !rest.slice(cut+cbToken.length).trim()) cbIdx = +rest.slice(0,cut);
    }
    if(cbIdx >= 0){
      flushAll();
      const b = codeBlocks[cbIdx];
      if(!b) continue;
      const langLower = (b.lang || "").toLowerCase();
      const runnable = langLower === "js" || langLower === "javascript" || langLower === "html";
      const lines = b.code.split("\n").length;
      const long = lines > 12 || b.code.length > 800;   // 长代码默认折叠，别把对话栏撑满
      out.push('<div class="codeblock' + (long ? " collapsed" : "") + '"' +
        (runnable ? ' data-lang="' + langLower + '"' : "") + ' data-lines="' + lines + '">' +
        '<div class="codehead"><span>' + escHtml(b.lang || "代码") + " · " + lines + " 行</span>" +
        (long ? '<button class="codetoggle" title="展开 / 折叠完整代码">展开</button>' : "") +
        (runnable ? '<button class="coderun" title="在浏览器沙盒中运行（无网络/无本机权限）">▶ 运行</button>' : "") +
        '<button class="codecopy">复制</button></div><pre><code>' + b.code.replace(/\n$/,"") +
        "</code></pre>" + (long ? '<div class="codefoot">已折叠，点「展开」查看完整代码 · 已写入的文件可在右侧代码区查看</div>' : "") +
        "</div>");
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
  scope.querySelectorAll(".codetoggle").forEach(btn=>{
    if(btn._wired) return; btn._wired = true;
    btn.onclick = ()=>{
      const box = btn.closest(".codeblock");
      const folded = box.classList.toggle("collapsed");
      btn.textContent = folded ? "展开" : "折叠";
    };
  });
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
