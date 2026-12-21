/* chat-session.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
/* ---------- 多会话（localStorage） ---------- */
// 对话会话 / 工作任务会话：两套完全独立的存储，互不污染。
// 工作任务的历史只进工作会话、对话历史只进对话会话；切换模式时整体换数据源。
const SS_KEY = "ps_sessions_v2", SS_CUR = "ps_current_v2";                 // 对话会话
const WSS_KEY = "ps_work_sessions_v2", WSCUR_KEY = "ps_work_current_v2";   // 工作任务会话
const WS_KEY = "ps_workspaces_v1";   // 豆包式「工作区」列表（最近选中的文件夹，仅存名字，句柄不持久化）
let sessions = [], curSid = null;    // 当前模式的会话（随对话/工作切换整体换数据源）
function storeKey(){ return workMode ? WSS_KEY : SS_KEY; }
function curStoreKey(){ return workMode ? WSCUR_KEY : SS_CUR; }
function loadWorkspaces(){ try{ return JSON.parse(localStorage.getItem(WS_KEY) || "[]"); }catch{ return []; } }
function saveWorkspaces(a){ try{ localStorage.setItem(WS_KEY, JSON.stringify(a.slice(0, 30))); }catch{} }
function rememberWorkspace(name){
  if(!name) return;
  let a = loadWorkspaces().filter(x=>x !== name);
  a.unshift(name);
  saveWorkspaces(a);
  if(typeof renderWorkspaceList === "function") renderWorkspaceList();
}
/* 直读任一模式的会话存储（不改动当前 sessions 指向），供侧栏树状分组使用 */
function loadStoreFlat(key){
  try{ return JSON.parse(localStorage.getItem(key) || "[]"); }catch{ return []; }
}
/* 跨模式删除：当前不在那个模式时也能删掉对应会话（工作树/对话列表各用各的存储） */
function deleteSessionInStore(key, curKey, id){
  const arr = loadStoreFlat(key).filter(x=>x.id !== id);
  try{ localStorage.setItem(key, JSON.stringify(arr.slice(0, 30))); }catch{}
  try{ if(localStorage.getItem(curKey) === id) localStorage.removeItem(curKey); }catch{}
}
function loadSessions(mode){
  // 显式 mode：true=工作会话 / false=对话会话。省略时沿用当前模式（兼容旧调用）。
  // 显式传参是为了去掉初始化对全局 workMode 赋值时序的隐式依赖。
  const key = (typeof mode === "boolean") ? (mode ? WSS_KEY : SS_KEY) : storeKey();
  try{ sessions = JSON.parse(localStorage.getItem(key) || "[]"); }catch{ sessions = []; }
  // 一次性清洗：历史里的"界面状态扮演"垃圾回复（旧版本故障期的遗留）不进上下文
  for(const s of sessions){
    if(!Array.isArray(s.history)) continue;
    const cleaned = s.history.filter(m => !(m.role === "assistant" && isJunkAssistant(m.content)));
    if(cleaned.length !== s.history.length) s.history = cleaned;
  }
  saveSessions(key);
}
function saveSessions(key){
  if(typeof wvBackupFlush === "function") wvBackupFlush();       // 任何会话变更都触发落盘副本
  const k = key || storeKey();
  const pack = a => JSON.stringify(a.slice(0, 30));
  try{ localStorage.setItem(k, pack(sessions)); return; }catch{}
  // 防卡死/防丢会话：配额超限时逐级降级——先砍会话条数，再砍每条历史与工具输出，
  // 绝不让一次 setItem 异常把全部会话静默丢光（旧版就是这里吞异常导致"对话不见了"）。
  const shrink = (msgLimit, outLimit) => sessions.slice(0, 30).map(s=>({
    ...s,
    history: (s.history || []).map(m=>{
      const o = {...m};
      if(Array.isArray(o.tools)) o.tools = o.tools.map(t=>({
        ...t, result: {...(t.result||{}), output: String((t.result||{}).output||"").slice(0, outLimit)}
      }));
      if(typeof o.think === "string" && o.think.length > msgLimit) o.think = o.think.slice(0, msgLimit);
      if(typeof o.content === "string" && o.content.length > msgLimit*2) o.content = o.content.slice(0, msgLimit*2);
      return o;
    })
  }));
  for(const [keep, ml, ol] of [[20,12000,2000],[10,6000,1000],[5,3000,500]]){
    try{ localStorage.setItem(k, pack(shrink(ml, ol).slice(0, keep))); return; }catch{}
  }
  try{ localStorage.setItem(k, "[]"); }catch{}   // 极端情况保底：至少不留下损坏数据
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
      if(typeof keep.content === "string" && keep.content.length > 40000)
        keep.content = keep.content.slice(0, 40000) + "\n…（历史记录已截断，完整内容当时已送入模型）";
      if(m.think) keep.think = String(m.think).slice(0, 12000);   // 思考正文限长，避免撑爆配额
      if(Array.isArray(m.tools)) keep.tools = m.tools.map(t=>{
        const r = t.result || {};
        // 工具输出截断到 6000：完整结果已送模型上下文，历史里只需保留可回看的摘要，
        // 否则读文件夹/大文件的几十万字符会撑爆 localStorage 配额导致全部会话丢失。
        const out = String(r.output || "");
        return {call: t.call, elapsed: t.elapsed,
          result: {ok:r.ok, exit:r.exit, output: out.length > 6000
              ? out.slice(0, 6000) + "\n…（历史记录已截断，完整结果当时已送入模型）" : out,
            error: r.error ? String(r.error).slice(0, 2000) : undefined,
            image: r.image ? "[截图已省略]" : undefined,
            // 改动元数据必须随会话保存：刷新/切会话后据此恢复改动列表、撤销与汇总卡
            __change: r.__change ? {...r.__change} : undefined}};
      });
      out.push(keep);
    }else{
      // 普通用户/助手文本也要限长：带 20 万字附件的消息不能整条塞进 localStorage
      const o = {...m};
      if(typeof o.content === "string" && o.content.length > 40000)
        o.content = o.content.slice(0, 40000) + "\n…（历史记录已截断，完整内容当时已送入模型）";
      out.push(o);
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
  // 工作任务归属当前工作区（侧栏据此把任务会话嵌到工作区下一级）；对话会话不归属工作区
  s.ws = workMode ? ((typeof FS_LABEL !== "undefined" && FS_LABEL) ? FS_LABEL : "默认工作区") : null;
  try{ localStorage.setItem(curStoreKey(), curSid); }catch{}   // 记住当前模式的当前会话
  saveSessions(); renderSessionList();
  if(typeof wvBackupFlush === "function") wvBackupFlush();       // 会话落盘副本（换浏览器/重启不丢）
  if(typeof renderSummary === "function") renderSummary();
}
/* 豆包式「工作区」列表：显示最近选中的文件夹，点击切换到工作态，× 清除记录 */
function renderWorkspaceList(){
  const list = document.getElementById("wslist");
  if(!list) return;
  list.innerHTML = "";
  const ws = loadWorkspaces();
  if(!ws.length){ list.innerHTML = '<div class="ws-empty">暂无工作区 · 点底部「📂 工作区」选择文件夹</div>'; return; }
  for(const name of ws){
    const d = document.createElement("div"); d.className = "wsitem";
    const ico = document.createElement("span"); ico.className = "ws-ico"; ico.textContent = "📁";
    const t = document.createElement("span"); t.className = "ws-name"; t.textContent = name;
    const del = document.createElement("span"); del.className = "ws-del"; del.textContent = "×"; del.title = "清除该工作区记录";
    del.onclick = e=>{
      e.stopPropagation();
      saveWorkspaces(loadWorkspaces().filter(x=>x !== name));
      // 删的是当前授权目录：清掉持久化句柄 + 当前挂载，避免"记录删了但还能自动恢复"
      if(typeof FS_LABEL !== "undefined" && FS_LABEL === name){
        fsClearHandle(); FS_DIR = null; FS_MEM = null; FS_MODE = null; FS_LABEL = "";
        if(window.__fdRefresh) window.__fdRefresh();
        if(typeof syncWorkDoc === "function") syncWorkDoc();
      }
      renderWorkspaceList();
    };
    d.appendChild(ico); d.appendChild(t); d.appendChild(del);
    d.title = name;
    d.onclick = async ()=>{
      // 当前已选中：直接进工作态
      if(typeof FS_LABEL !== "undefined" && FS_LABEL === name && (FS_DIR || FS_MEM)){ setMode("work"); return; }
      // 刷新后句柄丢失：从 IndexedDB 恢复。用户点击属用户手势，权限过期会弹一次确认（无需重新选目录）
      const ok = await restoreFolder(true);
      if(ok && (!name || FS_LABEL === name)){ setMode("work"); return; }
      // 恢复失败（权限被撤销/浏览器不支持/用户拒绝）：才提示重新选一次
      if(typeof wvNotice === "function") wvNotice("工作区「" + name + "」的授权已失效，请点底部「📂 工作区」重新选一次该文件夹（之后会再次记住）", "warn"); else addError("工作区「" + name + "」的授权已失效，请点底部「📂 工作区」重新选一次该文件夹（之后会再次记住）");
      document.getElementById("folder-btn")?.click();
    };
    list.appendChild(d);
    // —— 树状子级：该工作区下的工作任务会话，缩进一层 ——
    const subs = loadStoreFlat(WSS_KEY)
      .filter(x=>x.ws === name)
      .sort((a,b)=>(b.ts||0)-(a.ts||0));
    if(subs.length){
      const wrap = document.createElement("div"); wrap.className = "ws-subwrap";
      for(const s of subs.slice(0, 6)){
        const it = document.createElement("div");
        it.className = "ws-sub" + (workMode && s.id === curSid ? " active" : "");
        const dot = document.createElement("span"); dot.className = "wss-dot";
        const t2 = document.createElement("span"); t2.className = "wss-title"; t2.textContent = s.title || "未命名任务";
        const del = document.createElement("span"); del.className = "wss-del"; del.textContent = "×"; del.title = "删除该任务";
        del.onclick = e=>{
          e.stopPropagation();
          if(workMode) deleteSession(s.id);
          else{ deleteSessionInStore(WSS_KEY, WSCUR_KEY, s.id); renderWorkspaceList(); }
        };
        it.appendChild(dot); it.appendChild(t2); it.appendChild(del);
        it.title = s.title || "";
        it.onclick = async ()=>{
          if(!workMode){ setMode("work"); }   // 从对话模式点工作任务：先切到工作态再打开
          switchSession(s.id);
        };
        wrap.appendChild(it);
      }
      if(subs.length > 6){
        const more = document.createElement("div"); more.className = "ws-more";
        more.textContent = "还有 " + (subs.length - 6) + " 个更早任务…";
        wrap.appendChild(more);
      }
      list.appendChild(wrap);
    }
  }
  // 没有记录工作区归属的早期任务：归到「早期任务」节点下，避免凭空消失
  const orphans = loadStoreFlat(WSS_KEY).filter(x=>!x.ws || !ws.includes(x.ws))
    .sort((a,b)=>(b.ts||0)-(a.ts||0));
  if(orphans.length){
    const d0 = document.createElement("div"); d0.className = "wsitem";
    const ico0 = document.createElement("span"); ico0.className = "ws-ico"; ico0.textContent = "🕘";
    const t0 = document.createElement("span"); t0.className = "ws-name"; t0.textContent = "早期任务";
    d0.appendChild(ico0); d0.appendChild(t0);
    d0.title = "未关联到现有工作区的历史任务";
    list.appendChild(d0);
    const wrap0 = document.createElement("div"); wrap0.className = "ws-subwrap";
    for(const s of orphans.slice(0, 6)){
      const it = document.createElement("div");
      it.className = "ws-sub" + (workMode && s.id === curSid ? " active" : "");
      const dot = document.createElement("span"); dot.className = "wss-dot";
      const t2 = document.createElement("span"); t2.className = "wss-title"; t2.textContent = s.title || "未命名任务";
      const del = document.createElement("span"); del.className = "wss-del"; del.textContent = "×"; del.title = "删除该任务";
      del.onclick = e=>{
        e.stopPropagation();
        if(workMode) deleteSession(s.id);
        else{ deleteSessionInStore(WSS_KEY, WSCUR_KEY, s.id); renderWorkspaceList(); }
      };
      it.appendChild(dot); it.appendChild(t2); it.appendChild(del);
      it.onclick = async ()=>{
        if(!workMode){ setMode("work"); }
        switchSession(s.id);
      };
      wrap0.appendChild(it);
    }
    list.appendChild(wrap0);
  }
}
function renderSessionList(){
  const list = document.getElementById("slist");
  if(!list) return;
  list.innerHTML = "";
  const now = Date.now();
  const day = (ts)=>{
    const d = new Date(ts), t = new Date();
    const d0 = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    if(ts >= d0) return "今天";
    if(ts >= d0 - 86400000) return "昨天";
    if(ts >= d0 - 7*86400000) return "过去 7 天";
    return "更早";
  };
  let lastDay = null;
  // 「对话」分组始终显示对话模式的会话（工作任务在上方工作区树里，互不混放）
  const chatList = workMode ? loadStoreFlat(SS_KEY) : sessions;
  for(const s of chatList.slice(0, 30)){
    const g = day(s.ts || now);
    if(g !== lastDay){
      const h = document.createElement("div"); h.className = "sgroup"; h.textContent = g;
      list.appendChild(h); lastDay = g;
    }
    const d = document.createElement("div");
    d.className = "sitem" + (!workMode && s.id === curSid ? " active" : "");
    const t = document.createElement("span"); t.className = "stitle"; t.textContent = s.title;
    const del = document.createElement("span"); del.className = "sdel"; del.textContent = "×"; del.title = "清除该对话";
    del.onclick = e=>{
      e.stopPropagation();
      if(workMode){ deleteSessionInStore(SS_KEY, SS_CUR, s.id); renderSessionList(); }
      else deleteSession(s.id);
    };
    d.appendChild(t); d.appendChild(del);
    d.title = s.title;
    d.onclick = async ()=>{
      if(workMode){ setMode("chat"); }   // 从工作模式点对话：先切回对话态再打开
      switchSession(s.id);
    };
    list.appendChild(d);
  }
  if(typeof renderWorkspaceList === "function") renderWorkspaceList();   // 工作区树的任务高亮/增删同步刷新
}
function renderLoadedMessage(m, targetBox){
  // targetBox 必须是 DOM 元素才生效（forEach 会传数字索引，故显式校验类型，避免把索引当容器）
  const box = (targetBox && targetBox.nodeType === 1) ? targetBox : null;
  if(box) renderTarget = box;
  try{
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
      for(const t of m.tools){
        if(!t || !t.call) continue;
        addToolCard(t.call, t.result || {}, t.elapsed);
        // 工作态下从历史工具卡片恢复代码预览：fs_write/fs_append 写入的内容
        if(typeof registerGenCode === "function" && typeof workMode !== "undefined" && workMode){
          const c = t.call, r = t.result || {};
          if((c.name === "fs_write" || c.name === "fs_append") && r.ok !== false && c.path && c.content != null)
            registerGenCode(c.path, r.__change ? r.__change.newText : c.content,
              r.__change ? r.__change.add : 0, r.__change ? r.__change.del : 0);
        }
      }
    }
  }
  }finally{ if(box) renderTarget = null; }
}
function switchSession(id){
  if(busy){ addError("AI 正在处理中，请先点「■ 停止」再切换对话。"); return; }
  if(curSid && history.length) saveSession();
  curSid = id;
  try{ localStorage.setItem(curStoreKey(), id); }catch{}
  const s = sessions.find(x=>x.id === id);
  history = s ? JSON.parse(JSON.stringify(s.history)) : [];
  history = history.filter(m => !(m.role === "assistant" && isJunkAssistant(m.content)));
  tokSession = s && s.tok ? {in:s.tok.in||0, out:s.tok.out||0} : {in:0, out:0}; paintTokBadge();
  setActiveExpert(s && s.expert ? s.expert : null, false);
  if(workMode){
    // 工作态：把该工作会话的历史渲染进工作面板
    if(typeof genCodeReset === "function") genCodeReset();   // 切会话：先清空上一会话的代码预览
    const panel = document.getElementById("wv-taskpanel"), box = document.getElementById("wv-msgs");
    if(panel && box){
      box.innerHTML = "";
      if(history.length){ wvMsgsEl = box; taskInWork = true; panel.hidden = false;
        const b = document.getElementById("wv-body"); if(b) b.hidden = true;
        const h = document.getElementById("wv-hero"); if(h) h.hidden = true;
        if(typeof setWorkStatus === "function") setWorkStatus("done");
        for(const m of history) renderLoadedMessage(m, box);
        if(typeof restoreWorkArtifacts === "function") restoreWorkArtifacts(history, box);
        if(typeof revealWorkTerminal === "function") revealWorkTerminal(); // 切会话后恢复命令窗/控制台
        if(typeof restoreTermLog === "function") restoreTermLog(history);   // 回填历史命令输出
        setTimeout(()=>toBottom(true), 40); }
      else hideWorkTask();
    }
  }else{
    msgsEl.innerHTML = "";
    if(history.length){ taskInWork = false; history.forEach(renderLoadedMessage); toBottom(true); }
    else showEmpty();
  }
  renderSessionList();
}
function deleteSession(id){
  sessions = sessions.filter(x=>x.id !== id);
  saveSessions();
  // 删除当前会话后走强制新建：即使 busy 也要把界面清干净（删除操作本身不受 busy 限制）
  if(id === curSid) newSession(true); else renderSessionList();
}
// 当前模式的空态：工作态收起任务面板并清工作面板，对话态才显示首页空态。
// 旧版无脑 showEmpty() 只清隐藏的 #msgs，工作态会残留旧任务面板。
function showCurrentEmpty(){
  if(workMode){
    hideWorkTask();
    const box = document.getElementById("wv-msgs"); if(box) box.innerHTML = "";
    if(typeof syncWorkDoc === "function") syncWorkDoc();
  }else showEmpty();
}
function newSession(force){
  if(!force && busy){ addError("AI 正在处理中，请先点「■ 停止」再新建对话。"); return; }
  if(curSid && history.length) saveSession();
  curSid = String(Date.now())+Math.random().toString(36).slice(2,6);
  try{ localStorage.setItem(curStoreKey(), curSid); }catch{}
  history = [];
  setQueue([]);
  tokSession = {in:0, out:0}; paintTokBadge();
  setActiveExpert(null, false);
  showCurrentEmpty();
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
  // 豆包式对话首页：黑色大标题 + 输入框下方三个功能入口（网页搜索/图片生成/音乐生成）
  e.innerHTML = '<div class="db-hero"><div class="db-title">有什么我能帮你的？</div>' +
    '<div class="db-feats">' +
      '<button class="db-feat" data-feat="search"><span class="db-feat-ico">⊕</span>网页搜索</button>' +
      '<button class="db-feat" data-feat="image"><span class="db-feat-ico">▧</span>图片生成</button>' +
      '<button class="db-feat" data-feat="music"><span class="db-feat-ico">♫</span>音乐生成</button>' +
    '</div></div>';
  msgsEl.appendChild(e);
  e.querySelectorAll(".db-feat").forEach(b=>{
    b.onclick = ()=>{
      const feat = b.getAttribute("data-feat");
      const preset = {search:"帮我搜索：", image:"帮我生成一张图片：", music:"帮我生成一段音乐："}[feat] || "";
      inputEl.value = preset;
      inputEl.dispatchEvent(new Event("input"));
      inputEl.focus();
    };
  });
}
