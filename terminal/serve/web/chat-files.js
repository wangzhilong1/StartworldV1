/* chat-files.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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
  // 入站硬上限：超大文档提取的全文不能无限进请求体/会话存储（曾撑爆 localStorage 配额）
  if(typeof a.text === "string" && a.text.length > 200000){
    a.text = a.text.slice(0, 200000) +
      "\n…（附件内容过长，已截断至 20 万字；需要完整内容时请让 AI 直接读取原文件）";
    a.status = "已截断至 20 万字";
    a.truncated = true;
  }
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

