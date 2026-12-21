/* chat-fs.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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

/* ===== 工作区句柄持久化（IndexedDB）=====
   FileSystemDirectoryHandle 可结构化克隆存进 IndexedDB（localStorage 存不了）。
   刷新/重开后恢复句柄并 queryPermission：已 granted 直接用，无需重新选目录；
   权限过期则 requestPermission 一次确认即可。实现"授权一次，之后直接进入"。
   降级模式（webkitdirectory）不存句柄，只能当次会话用。 */
const FSI_DB = "startworld_fs_handles", FSI_STORE = "dirs";
function fsidb(){
  return new Promise((resolve, reject)=>{
    const req = indexedDB.open(FSI_DB, 1);
    req.onupgradeneeded = ()=>{ try{ req.result.createObjectStore(FSI_STORE); }catch{} };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error);
  });
}
async function fsSaveHandle(handle, label){
  try{
    const db = await fsidb();
    await new Promise((res, rej)=>{
      const tx = db.transaction(FSI_STORE, "readwrite");
      tx.objectStore(FSI_STORE).put(handle, "current");
      tx.oncomplete = res; tx.onerror = ()=>rej(tx.error);
    });
    try{ localStorage.setItem("ps_fs_label", label || handle.name || ""); }catch{}
    db.close();
  }catch{}
}
async function fsClearHandle(){
  try{
    const db = await fsidb();
    await new Promise(res=>{ const tx = db.transaction(FSI_STORE,"readwrite"); tx.objectStore(FSI_STORE).delete("current"); tx.oncomplete=res; tx.onerror=res; });
    db.close();
  }catch{}
  try{ localStorage.removeItem("ps_fs_label"); }catch{}
}
async function fsLoadHandle(){
  try{
    const db = await fsidb();
    const h = await new Promise((res, rej)=>{
      const tx = db.transaction(FSI_STORE, "readonly");
      const q = tx.objectStore(FSI_STORE).get("current");
      q.onsuccess = ()=>res(q.result); q.onerror = ()=>rej(q.error);
    });
    db.close();
    return h || null;
  }catch{ return null; }
}
/* 恢复上次工作区：句柄在且权限 granted → 直接挂载；prompt → 尝试静默请求；失败则不挂载。
   userGesture=true 时（用户点击）允许弹权限确认；false（启动）时只确认已 granted 的。 */
async function restoreFolder(userGesture){
  const h = await fsLoadHandle();
  if(!h || typeof h.queryPermission !== "function") return false;
  try{
    let perm = await h.queryPermission({mode: FS_MODE || "readwrite"});
    if(perm !== "granted" && userGesture && typeof h.requestPermission === "function")
      perm = await h.requestPermission({mode: FS_MODE || "readwrite"});
    if(perm !== "granted") return false;
    FS_DIR = h; FS_MEM = null; FS_MODE = "readwrite"; FS_LABEL = h.name || localStorage.getItem("ps_fs_label") || "文件夹";
    rememberWorkspace(FS_LABEL);
    if(window.__fdRefresh) window.__fdRefresh();
    if(typeof syncWorkDoc === "function") syncWorkDoc();
    fsBindFolderPath(FS_LABEL);   // 关键：把命令 / 终端目录绑到这个文件夹的真实路径
    return true;
  }catch{ return false; }
}

/* ===== 工作区真实路径绑定 =====
   File System Access API 只暴露文件夹名（如 HUAXPUXI），拿不到绝对路径；但 exec 与命令窗
   必须在本机真实目录里跑。选中/恢复文件夹后按名字在常见根目录里有限深度查找，命中唯一即
   自动把 workDir 与 termCwd 一起绑过去；多命中/未命中则在文件夹面板里让用户手选。 */
const FS_PATH_KEY = "ps_fs_paths_v1";
function fsPathMap(){ try{ return JSON.parse(localStorage.getItem(FS_PATH_KEY) || "{}") || {}; }catch{ return {}; } }
function fsPathGet(label){ return fsPathMap()[label] || ""; }
function fsPathSave(label, path){
  if(!label || !path) return;
  const m = fsPathMap(); m[label] = path;
  try{ localStorage.setItem(FS_PATH_KEY, JSON.stringify(m)); }catch{}
}
function fsBoundRoot(){
  return (typeof FS_LABEL !== "undefined" && FS_LABEL) ? fsPathGet(FS_LABEL) : "";
}
function bindWorkPath(path, label){
  path = String(path || "").replace(/[\\/]+$/, "");
  if(!path || !/^[a-zA-Z]:\\|^\\\\/.test(path)) return false;
  try{
    if(typeof workDir !== "undefined"){
      workDir = path;
      try{ localStorage.setItem("ps_workdir", path); }catch{}
    }
    if(typeof termCwd !== "undefined"){
      termCwd = path;
      if(typeof termCwdPersist === "function") termCwdPersist();
      if(typeof termUpdatePrompt === "function") termUpdatePrompt();
    }
    fsPathSave(label || (typeof FS_LABEL !== "undefined" ? FS_LABEL : ""), path);
    if(typeof wvNotice === "function") wvNotice("📁 命令 / 终端目录已绑定为：" + path, "success");
    else if(typeof addError === "function") addError("📁 命令 / 终端目录已绑定为：" + path);
    const box = document.getElementById("fdbind"); if(box) box.hidden = true;
    return true;
  }catch{ return false; }
}
async function fsResolveRealPath(label){
  if(!label) return null;
  const cached = fsPathGet(label);
  if(cached) return [cached];
  const script = "$n=" + JSON.stringify(label) +
    "; $roots=@('D:\\', \"$env:USERPROFILE\", \"$env:USERPROFILE\\Desktop\", 'C:\\Users\\WYZ'); $out=@();" +
    " foreach($r in $roots){ if(Test-Path -LiteralPath $r){ Get-ChildItem -LiteralPath $r -Directory -Depth 3 -ErrorAction SilentlyContinue | Where-Object { $_.Name -ceq $n } | ForEach-Object { $out += $_.FullName } } };" +
    " $out | Select-Object -Unique -First 8";
  try{
    const r = await fetch(AGENT + "/api/exec", {method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({command: script, timeout: 90, cwd: "."})});
    const j = await r.json();
    const txt = String(j.output || "") + "\n" + String(j.error || "");
    const list = [...new Set(txt.split(/\r?\n/).map(s=>s.trim())
      .filter(s=>/^[a-zA-Z]:\\/.test(s) && s.toLowerCase().endsWith("\\" + label.toLowerCase())))];
    return list.length ? list : null;
  }catch{ return null; }
}
async function fsBindFolderPath(label){
  const list = await fsResolveRealPath(label);
  if(list && list.length === 1){ bindWorkPath(list[0], label); return list[0]; }
  if(typeof renderFdBind === "function") renderFdBind(list || []);
  return null;
}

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

