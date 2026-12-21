/* chat-init.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
function initWorkDir(){
  const bar = document.querySelector(".chatapp .chatbar");
  if(!bar || document.getElementById("workdir")) return;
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
    '<span data-p="~">主目录</span><span data-p=".">服务目录</span><span data-p="..">上一级</span>' +
    '<span data-p="">根目录</span></div>' +
    '<div class="wdnav"><button id="wdup">↑ 上一级</button><button id="wdroot">盘符列表</button>' +
    '<button id="wdhere" style="margin-left:auto">✓ 使用此目录</button></div>' +
    '<div class="wdlist" id="wdlist"></div>';
  bar.appendChild(panel);
  bar.insertBefore(btn, panel);   // 之前漏了这行：按钮创建了却从没插进页面，导致「📁 工作目录」入口一直不显示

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
  async function setDir(p){
    let dir = p;
    // "~" / "." / ".." / "" 是给 /api/ls 的相对写法，必须先解析为绝对路径再存，
    // 否则 exec 的 cwd 会收到字面 "~" 而失败。
    if(p === "~" || p === "." || p === ".." || p === ""){
      try{
        const r = await fetch(AGENT + "/api/ls", {method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({path: p || "."})});
        const j = await r.json();
        if(j.ok && j.path) dir = j.path;
      }catch{}
    }
    workDir = dir.replace(/[\\/]+$/,"") || dir;
    try{ localStorage.setItem("ps_workdir", workDir); }catch{}
    // 手动指定的工作目录就是本机真实路径：同步给命令窗，并在名字对得上时记住文件夹绑定
    if(typeof termCwd !== "undefined"){
      termCwd = workDir;
      if(typeof termCwdPersist === "function") termCwdPersist();
      if(typeof termUpdatePrompt === "function") termUpdatePrompt();
    }
    if(typeof FS_LABEL !== "undefined" && FS_LABEL &&
       workDir.toLowerCase().endsWith("\\" + FS_LABEL.toLowerCase()) && typeof fsPathSave === "function")
      fsPathSave(FS_LABEL, workDir);
    label();
    panel.hidden = true;
    if(typeof wvNotice === "function") wvNotice("📁 工作目录已设为 " + workDir + "（命令 / 终端同步生效）", "success"); else addError("📁 工作目录已设为 " + workDir + "（命令 / 终端同步生效）");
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

/* 工作区真实路径绑定：自动解析不到/多命中时，在文件夹面板里让用户确认本机绝对路径。 */
function renderFdBind(list){
  const box = document.getElementById("fdbind"); if(!box) return;
  box.hidden = false;
  const el = document.getElementById("fdbind-list"); if(!el) return;
  el.innerHTML = "";
  const tip = document.createElement("div");
  tip.className = "wdbind-tip";
  tip.textContent = list.length
    ? "找到多个同名目录，请选择命令 / 终端要使用的那个："
    : "未自动找到该文件夹的本机路径。请在下面粘贴完整路径（例如 D:\\HUAXPUXI），命令与终端才会在这里运行。";
  el.appendChild(tip);
  for(const p of list){
    const b = document.createElement("div");
    b.className = "wditem"; b.textContent = "📁 " + p;
    b.onclick = ()=>{ if(typeof bindWorkPath === "function") bindWorkPath(p, FS_LABEL); };
    el.appendChild(b);
  }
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
    '<div class="wdbind" id="fdbind" hidden><div class="wdbind-h">⌘ 命令 / 终端目录（本机真实路径）</div>' +
    '<div id="fdbind-list"></div>' +
    '<div class="wdrow"><input id="fdbind-input" spellcheck="false" placeholder="完整路径，如 D:\\HUAXPUXI"><button id="fdbind-go">绑定</button></div></div>' +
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
            addFile(f).then(()=>{ if(typeof wvNotice === "function") wvNotice("📄 已导入 " + it.name + " 到对话", "success"); else addError("📄 已导入 " + it.name + " 到对话"); panel.hidden = true; });
          }).catch(e=> addError("导入失败：" + e.message));
        }
        listEl.appendChild(row);
      }
    }).catch(e=>{ listEl.innerHTML = '<div class="wdloading err">' + (e.message || e) + '</div>'; });
  };
  btn.onclick = ()=>{ panel.hidden = !panel.hidden; if(!panel.hidden) refresh(); };
  panel.querySelector("#fdpick").onclick = ()=> pickFolder();
  panel.querySelector("#fdimport").onclick = ()=> importFolderFiles();
  panel.querySelector("#fdbind-go").onclick = ()=>{
    const v = panel.querySelector("#fdbind-input").value.trim();
    if(v && typeof bindWorkPath === "function") bindWorkPath(v, FS_LABEL);
  };
  panel.querySelector("#fdbind-input").addEventListener("keydown", e=>{
    if(e.key === "Enter") panel.querySelector("#fdbind-go").click();
  });
  document.addEventListener("mousedown", e=>{
    if(!panel.hidden && !panel.contains(e.target) && e.target !== btn) panel.hidden = true;
  });
  window.__fdRefresh = refresh;
  // 启动自动恢复上次授权的工作区（仅恢复已 granted 的，不弹权限框）；恢复后刷新按钮与工作区视图
  restoreFolder(false).then(ok=>{ if(ok){ refresh(); renderWorkspaceList(); } });
}

/* ---------- 召唤专家面板（全局居中模态，对话/工作两种模式通用） ---------- */
function initExpert(){
  const app = document.querySelector(".chatapp");
  const bar = document.querySelector(".chatapp .chatbar");
  if(!bar || document.getElementById("expert-btn")) return;
  const btn = document.createElement("button");
  btn.id = "expert-btn";
  setActiveExpert(ACTIVE_EXPERT ? ACTIVE_EXPERT.id : null, false);   // 初始化按钮文字

  const backdrop = document.createElement("div");
  backdrop.className = "exp-backdrop"; backdrop.hidden = true;
  const panel = document.createElement("div");
  panel.className = "exp-modal"; panel.hidden = true;
  panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "专家中心");
  panel.innerHTML =
    '<div class="exp-top"><div class="exp-top-t"><span class="exp-title">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8"/><circle cx="12" cy="12" r="3.2"/></svg>' +
      '专家中心</span>' +
      '<span class="exp-title-sub">从本机专家包召唤领域助手，随会话生效</span></div>' +
      '<button class="exp-x" title="关闭 (Esc)" aria-label="关闭">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>' +
    '<div class="exp-now" id="exp-now"></div>' +
    '<div class="exp-search"><span class="exp-search-ico">⌕</span>' +
      '<input id="exp-search" spellcheck="false" placeholder="搜索名称、职业或专长…"></div>' +
    '<div class="exp-tabs" id="exp-tabs"></div>' +
    '<div class="exp-list" id="exp-list"></div>' +
    '<div class="exp-custom" id="exp-custom" hidden></div>' +
    '<div class="exp-foot"><button id="exp-add" class="exp-foot-add">＋ 创建自定义专家</button>' +
      '<button id="exp-clear" class="exp-foot-clear">恢复默认助手</button></div>' +
      '<label id="exp-auto-wrap" style="display:flex;align-items:center;gap:8px;padding:8px 16px 0;font-size:12px;opacity:.85;cursor:pointer">' +
      '<input type="checkbox" id="exp-auto" style="cursor:pointer" ' + (typeof AUTO_EXPERT_ON !== "undefined" && AUTO_EXPERT_ON ? "checked" : "") + '>' +
      '<span>自动命中专家（按消息内容选对口专家，手动召唤优先）</span></label>' +
      '<p class="exp-tip">召唤后，该专家的完整角色设定会在每次请求时注入系统提示词，AI 以该专家身份作答；随会话保存，可随时切换。开启「自动命中」后，未手动召唤时会按消息内容（前端/后端/Java/Python 等）自动匹配对口专家，仅本轮生效。</p>';
  app.appendChild(backdrop);
  app.appendChild(panel);
  bar.appendChild(btn);

  const nowEl = panel.querySelector("#exp-now"), listEl = panel.querySelector("#exp-list"),
        tabsEl = panel.querySelector("#exp-tabs"), searchEl = panel.querySelector("#exp-search"),
        customEl = panel.querySelector("#exp-custom");
  let curCat = "全部";
  let escClose = null;
  function openModal(){
    backdrop.hidden = false; panel.hidden = false;
    searchEl.value = ""; curCat = "全部"; refresh();
    setTimeout(()=>searchEl.focus(), 60);
    escClose = e=>{ if(e.key === "Escape") closeModal(); };
    document.addEventListener("keydown", escClose);
  }
  function closeModal(){
    backdrop.hidden = true; panel.hidden = true;
    if(escClose){ document.removeEventListener("keydown", escClose); escClose = null; }
  }
  panel.querySelector(".exp-x").onclick = closeModal;
  backdrop.onclick = closeModal;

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
        closeModal();
        (workMode && document.getElementById("work-input") ? document.getElementById("work-input") : inputEl).focus();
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
      row.onclick = ev=>{ if(ev.target.classList.contains("exp-cdel")) return; setActiveExpert(e.id); renderNow(); renderList(); closeModal(); };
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
  btn.onclick = ()=> panel.hidden ? openModal() : closeModal();
  searchEl.addEventListener("input", renderList);
  const autoChk = panel.querySelector("#exp-auto");
  if(autoChk && typeof setAutoExpertOn === "function"){
    autoChk.addEventListener("change", ()=>{
      setAutoExpertOn(autoChk.checked);
      addError(autoChk.checked ? "已开启自动命中：未召唤专家时按消息内容自动选对口专家" : "已关闭自动命中：始终使用默认助手（除非手动召唤）");
    });
  }
  panel.querySelector("#exp-clear").onclick = ()=>{
    setActiveExpert(null); renderNow(); renderTabs(); renderList();
    addError("已取消召唤，回到默认助手"); closeModal();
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
    setActiveExpert(e.id); refresh(); closeModal();
    addError("已创建并召唤自定义专家「" + e.displayName + "」");
  };
  window.__expertOpen = openModal;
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
      rememberWorkspace(h.name);
      fsSaveHandle(h, h.name);   // 持久化句柄：下次刷新/重开直接进入，不用再选
      if(typeof wvNotice === "function") wvNotice("📂 已授权文件夹「" + h.name + "」（可读写）。已记住该文件夹，下次打开直接进入；AI 现在可在浏览器内读写并保存回该文件夹。", "success"); else addError("📂 已授权文件夹「" + h.name + "」（可读写）。已记住该文件夹，下次打开直接进入；AI 现在可在浏览器内读写并保存回该文件夹。");
      if(window.__fdRefresh) window.__fdRefresh();
      if(typeof syncWorkDoc === "function") syncWorkDoc();
      if(typeof fsBindFolderPath === "function") fsBindFolderPath(h.name);   // 命令 / 终端目录跟随所选文件夹
      return;
    }catch(e){
      if(e && e.name === "AbortError") return;     // 用户取消
      // 授权失败必须可见，绝不静默吞掉（否则用户以为"选了但没拿到"）
      if(typeof wvNotice === "function") wvNotice("📂 文件夹授权失败：" + (e && e.message || e) + "。下面改用只读方式选择；若没有弹出选择框，请再点一次「工作区」按钮。", "warn"); else addError("📂 文件夹授权失败：" + (e && e.message || e) + "。下面改用只读方式选择；若没有弹出选择框，请再点一次「工作区」按钮。");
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
      rememberWorkspace(top);
      fsClearHandle();   // 降级模式无持久句柄，清掉旧的授权记录
      for(const f of files){
        const p = f.webkitRelativePath || f.name;
        FS_MEM.set(p, {file: f, kind: "file"});
      }
      if(typeof wvNotice === "function") wvNotice("📂 已导入文件夹「" + top + "」（只读降级，" + files.length + " 个文件）。当前浏览器不支持写回，如需保存结果请用 Chrome/Edge。", "success"); else addError("📂 已导入文件夹「" + top + "」（只读降级，" + files.length + " 个文件）。当前浏览器不支持写回，如需保存结果请用 Chrome/Edge。");
      if(window.__fdRefresh) window.__fdRefresh();
      if(typeof syncWorkDoc === "function") syncWorkDoc();
      if(typeof fsBindFolderPath === "function") fsBindFolderPath(top);
      inp.value = "";
    };
  }
  inp.click();
}

/* 把文件夹内的文件批量加入对话附件 */
async function importFolderFiles(){
  if(!FS_DIR && !FS_MEM){ if(typeof wvNotice === "function") wvNotice("请先选择文件夹", "warn"); else addError("请先选择文件夹"); return; }
  const files = await collectFolderFiles();
  if(!files.length){ if(typeof wvNotice === "function") wvNotice("文件夹里没有可导入的文件（支持图片/文本/docx/pdf/xlsx）", "warn"); else addError("文件夹里没有可导入的文件（支持图片/文本/docx/pdf/xlsx）"); return; }
  let ok = 0, fail = 0;
  for(const it of files){
    try{
      const f = new File([it.file], it.path, {type: it.file.type});
      await addFile(f);
      ok++;
    }catch{ fail++; }
  }
  if(typeof wvNotice === "function") wvNotice(`📥 已导入 ${ok} 个文件到对话${fail ? "，" + fail + " 个失败" : ""}。发送后 AI 即可基于这些文件处理；需要写回时用 browser 工具的 fs.write。`, "success"); else addError(`📥 已导入 ${ok} 个文件到对话${fail ? "，" + fail + " 个失败" : ""}。发送后 AI 即可基于这些文件处理；需要写回时用 browser 工具的 fs.write。`);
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
  history = []; setQueue([]); tokSession = {in:0, out:0}; paintTokBadge();
  if(curSid){ const s = sessions.find(x=>x.id===curSid); if(s){ s.history = []; s.tok = {in:0,out:0}; saveSessions(); } }
  showCurrentEmpty();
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
