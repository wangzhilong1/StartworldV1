/* chat-export.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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

