/* chat-workview.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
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
/* 工作首页：线性 SVG 图标 + 任务卡片（避免用 emoji 当图标） */
const wvIco = (d, cls)=> '<svg class="wv-ico '+(cls||'')+'" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';
const WV_ICO = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  ppt:    '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M12 16v4M8 20h8"/>',
  doc:    '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  chart:  '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  image:  '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M4 18l5-5 4 4 3-3 4 4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  code:   '<path d="M9 8l-4 4 4 4M15 8l4 4-4 4"/>',
  refresh:'<path d="M20 12a8 8 0 1 1-2.34-5.66M17 3v4h4"/>',
  plus:   '<path d="M12 5v14M5 12h14"/>',
  clock:  '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  file:   '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>'
};
const WORK_CARDS = [
  ["做 PPT",   "梳理结构，生成可直接使用的演示文稿", "帮我做一份 PPT：", "ppt"],
  ["写文档",   "从提纲到正文，沉淀成规范文档",     "帮我写一份文档：", "doc"],
  ["分析数据", "读取表格与日志，给出结论和依据",   "帮我分析这些数据：", "chart"],
  ["视觉创作", "图片 / 图标 / 海报，一次说清需求", "帮我做视觉创作（图片/图标/海报）：", "image"],
  ["专题研究", "检索、归纳、输出带来源的研究报告", "帮我做一份专题研究：", "search"],
  ["搭应用",   "读代码、改代码、把结果写回工作区", "帮我搭建一个应用/小工具：", "code"]
];
/* 选中文件夹后可一键下达的任务（内容处理 / 项目开发）；提示词带文件夹上下文 */
const FOLDER_TASKS = [
  ["analyze", "📊 分析总结", "请先用 browser 工具的 window.fs（fs.list/fs.read）读取这个工作区文件夹的内容与结构，给出一份清晰的总结报告；若要把报告保存成文件，用 fs.write 写回该文件夹。"],
  ["batch",   "🧹 批量处理", "请用 browser 工具的 window.fs 批量处理这个文件夹里的文件（fs.list 列出、fs.read 读取、fs.write 写回、fs.remove/重命名）。所有结果必须写回这个已选中的文件夹，不要用 exec 写到缓存区或其他目录。"],
  ["dev",     "💻 项目开发", "请用 browser 工具的 window.fs 阅读这个项目里的代码（fs.list/fs.read），理解结构后继续开发：修复问题、补充功能，并用 fs.write 把修改写回该文件夹里的原文件。不要用 exec 写文件到别处。"],
  ["doc",     "📝 生成文档", "请用 browser 工具的 window.fs 读取这个文件夹，生成一份说明文档（README / 使用说明，含目录结构与关键文件说明），并用 fs.write 写回该文件夹。"],
  ["import",  "📥 导入对话", "__IMPORT__"],
];
let workMode = false;
function setMode(mode){
  const next = mode === "work";
  const changed = next !== workMode;
  // 切换模式：先把当前模式的会话落盘，再整体换到目标模式的数据源，避免对话/工作串台。
  if(changed){
    // 正在执行/排队时切模式会让在途回复渲染进另一个视图，先拦住（与新建/切换会话一致）
    if(busy){ addError("AI 正在处理中，请先点「■ 停止」再切换模式，避免任务串到另一个视图。"); return; }
    if(history.length) saveSession();          // 保存离开的模式的当前会话
    queueByMode[workMode ? "work" : "chat"] = queue;   // 暂存离开模式的排队消息
    workMode = next;
    loadSessions(next);                        // 按新模式重新加载 sessions（各自独立的存储）
    const cur = localStorage.getItem(curStoreKey());
    const s = sessions.find(x=>x.id === cur);
    curSid = s ? s.id : null;
    setHistory(s ? JSON.parse(JSON.stringify(s.history)) : []);   // 换 history 指向目标模式会话
    tokSession = s && s.tok ? {in:s.tok.in||0, out:s.tok.out||0} : {in:0, out:0}; paintTokBadge();
    setActiveExpert(s && s.expert ? s.expert : null, false);
    queue = queueByMode[next ? "work" : "chat"] || [];
    if(queue.length) addError("已恢复 " + queue.length + " 条排队消息（属于" + (next ? "工作" : "对话") + "模式）");
    renderSessionList();
  }else{
    workMode = next;
  }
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
  if(!workMode){
    taskInWork = false;
    const p = document.getElementById("wv-taskpanel"); if(p) p.hidden = true;
    if(typeof dockWorkComposer === "function") dockWorkComposer(false);  // 发送框移回底部
    // 回到对话态：把对话会话的历史渲染进对话流（而不是沿用工作面板的残留消息）
    msgsEl.innerHTML = "";
    if(history.length){
      history.forEach(renderLoadedMessage);
      if(typeof restoreWorkArtifacts === "function") restoreWorkArtifacts(history, msgsEl);
      toBottom(true);
    }
    else showEmpty();
  }else{
    // 工作态：有历史就铺开任务面板，没有则收起面板显示工作首页
    restoreWorkHistory();
    const wi = document.getElementById("work-input"); if(wi) setTimeout(()=>wi.focus(), 60);
  }
}
/* 统一替换 history 指向：切换模式/会话时用它，避免直接赋值漏掉引用 */
function setHistory(a){ history = a; }
/* 刷新/切换会话后回到工作态：把当前会话历史渲染进工作面板的任务区，
   避免"工作模式发出的对话重开后不见了"。历史本就存于 localStorage，只是没在工作面板重建。 */
function restoreWorkHistory(){
  const panel = document.getElementById("wv-taskpanel");
  const box = document.getElementById("wv-msgs");
  if(!panel || !box) return;
  if(!Array.isArray(history) || !history.length){ hideWorkTask(); return; }
  // 已有正在进行的任务消息（本轮刚发的）则不重复重建
  if(taskInWork && box.childNodes.length) return;
  box.innerHTML = "";
  taskInWork = true;                                     // 让渲染/滚动/工具卡片都进工作面板
  panel.hidden = false;
  const b = document.getElementById("wv-body"); if(b) b.hidden = true;
  const hero = document.getElementById("wv-hero"); if(hero) hero.hidden = true;
  if(typeof dockWorkComposer === "function") dockWorkComposer(true);   // 发送框移进左侧对话栏底部
  setWorkStatus("done");
  for(const m of history) renderLoadedMessage(m, box);   // 渲染到工作面板容器
  if(typeof restoreWorkArtifacts === "function") restoreWorkArtifacts(history, box);
  if(typeof revealWorkTerminal === "function") revealWorkTerminal(); // 刷新后恢复命令窗/控制台
  if(typeof restoreTermLog === "function") restoreTermLog(history);   // 回填历史命令输出
  setTimeout(()=>toBottom(true), 40);
}
/* 展开交互式命令窗/控制台。所有进入「任务面板打开」状态的路径都必须调用它，
   否则刷新/切会话恢复时终端会一直停在 hidden（命令窗与控制台凭空消失）。 */
function revealWorkTerminal(){
  const term = document.getElementById("wv-ide-term");
  if(!term) return;
  term.hidden = false;
  term.classList.remove("min");
  const tg = document.getElementById("wv-term-toggle");
  if(tg) tg.textContent = "▾";
}
/* 恢复历史会话时，把已执行的工具调用回填进终端输出，
   让刷新后的命令窗显示当时的命令与结果，而不是空白占位。 */
function restoreTermLog(history){
  const body = document.getElementById("wv-term-body");
  if(!body || typeof termLog !== "function") return;
  body.innerHTML = "";                                   // 先清空，避免重复回填
  let count = 0;
  // 回填时按 cd 命令推进提示符目录，让历史命令重现当时的路径（而不是全部显示同一个旧路径）
  let replayCwd = (typeof termCwd !== "undefined" && termCwd) ? termCwd : "D:\\Strata\\start World";
  for(const m of (history || [])){
    const tools = m && m.tools;
    if(!Array.isArray(tools)) continue;
    for(const t of tools){
      if(!t || !t.call) continue;
      const c = t.call;
      const rawCmd = String(c.command || c.code || "").trim();
      const cdM = rawCmd.match(/^cd\s+(.+)$/i);
      if(cdM){
        // 先按「切换前」的目录打印这条 cd 命令，再推进到新目录
        const savedCwd = termCwd; termCwd = replayCwd;
        termLog(c, t.result || {});
        let p = cdM[1].trim().replace(/^['"]|['"]$/g, "");
        if(p === ".."){ const parts = replayCwd.replace(/[\\\/]+$/, "").split(/[\\\/]/); parts.pop(); replayCwd = parts.join("\\") || "\\"; if(/^[a-zA-Z]:$/.test(replayCwd)) replayCwd += "\\"; }
        else if(/^[a-zA-Z]:[\\\/]?$/.test(p) || /^[a-zA-Z]:[\\\/]/.test(p) || p.indexOf("\\\\") === 0 || p.charAt(0) === "/") replayCwd = /^[a-zA-Z]:$/.test(p) ? p + "\\" : p;
        else replayCwd = replayCwd.replace(/[\\\/]+$/, "") + "\\" + p;
        termCwd = savedCwd;
      }else{
        const savedCwd = termCwd; termCwd = replayCwd;
        termLog(c, t.result || {});
        termCwd = savedCwd;
      }
      count++;
    }
  }
  if(!count) body.innerHTML = '<div class="wv-term-empty">在这里输入命令运行项目，例如 npm run dev / mvn spring-boot:run</div>';
}
/* 发送框停泊：任务态时把 wv-composer 从 workview 底部移进左侧对话栏(wv-chatcol)底部，
   首页态(无任务)时移回 workview 底部——否则首页没有输入框无法发起新任务。
   移动的是同一个节点，事件监听/输入状态全部保留；用 ref 记录两个归属位置。 */
function dockWorkComposer(inTask){
  const comp = document.querySelector(".wv-composer");
  const wv = document.getElementById("workview");
  if(!comp || !wv) return;
  const col = document.getElementById("wv-chatcol");
  const funcrow = wv.querySelector(".wv-funcrow");
  if(inTask && col){
    if(comp.parentNode !== col) col.appendChild(comp);   // 移进对话栏底部
  }else{
    if(comp.parentNode !== wv){
      if(funcrow) wv.insertBefore(comp, funcrow);          // 移回底部（funcrow 之前）
      else wv.appendChild(comp);
    }
  }
}
/* 工作态内：在工作区里打开「任务执行」面板，消息与工具卡片全部渲染在面板内。
   绝不隐藏工作区、绝不把 #chat 对话流显示出来——用户反馈"工作模式输入跳转到对话里"。 */
function showWorkTask(){
  const panel = document.getElementById("wv-taskpanel");
  if(!panel) return;
  taskInWork = true;
  panel.hidden = false;
  panel.classList.remove("collapsed");
  const body = document.getElementById("wv-body"); if(body) body.hidden = true;
  const hero = document.getElementById("wv-hero"); if(hero) hero.hidden = true;
  const ed = document.getElementById("wv-editor"); if(ed) ed.hidden = true;   // 任务执行时收起文件预览
  setWorkStatus("running", "准备中");
  const msgs = document.getElementById("wv-msgs");
  if(msgs){ wvMsgsEl = msgs; msgs.innerHTML = ""; }
  if(typeof wvTpTab === "function") wvTpTab("chat");        // 新任务：默认回到「对话」标签
  if(typeof wvSideTab === "function") wvSideTab("tree");    // 右侧栏默认回到资源管理器
  if(typeof genCodeReset === "function") genCodeReset();   // 新任务面板：清空右侧代码预览
  const app = document.querySelector(".chatapp");
  const chatZone = document.getElementById("chat");
  const footZone = app ? app.querySelector(".chatfoot") : null;
  if(chatZone) chatZone.hidden = true;
  if(footZone) footZone.hidden = true;
  const wv = document.getElementById("workview");
  if(wv) wv.hidden = false;
  if(typeof dockWorkComposer === "function") dockWorkComposer(true);   // 发送框移进左侧对话栏底部
  if(typeof revealWorkTerminal === "function") revealWorkTerminal(); // 进入任务即展开交互式控制台
  setTimeout(()=>toBottom(true), 60);
}
function hideWorkTask(){
  taskInWork = false;
  const p = document.getElementById("wv-taskpanel");
  if(p){ p.hidden = true; p.classList.remove("collapsed"); }
  const b = document.getElementById("wv-body"); if(b) b.hidden = false;
  if(typeof dockWorkComposer === "function") dockWorkComposer(false);  // 发送框移回底部
  setWorkStatus("idle");
  if(typeof syncWorkDoc === "function") syncWorkDoc();
}
function workSend(){
  const wi = document.getElementById("work-input");
  const text = (wi?.value || "").trim();
  if(!text) return;
  if(busy){ addError("AI 正在处理中，请稍候再发任务。"); return; }
  showWorkTask();
  wi.value = "";
  inputEl.value = text;
  inputEl.dispatchEvent(new Event("input"));
  send();
}
function initWorkView(){
  const app = document.querySelector(".chatapp");
  const main = app ? app.querySelector(".maincol") : null;
  if(!main || document.getElementById("workview")) return;
  const wv = document.createElement("div"); wv.className = "workview"; wv.id = "workview"; wv.hidden = true;
  wv.innerHTML = `
    <div class="wv-context" id="wv-context">
      <button class="wv-ctx-folder" id="wv-ctx-folder" title="选择或切换工作区文件夹">
        ${wvIco(WV_ICO.folder)}<span id="wv-ctx-folder-name">未选择工作区</span>
      </button>
      <span class="wv-ctx-status" id="wv-ctx-status" data-state="idle"><i class="wv-dot"></i><span id="wv-ctx-status-text">就绪</span></span>
      <button class="wv-ctx-expert" id="wv-ctx-expert" hidden title="管理召唤的专家"><span class="wv-ctx-exp-ico">✧</span><span id="wv-ctx-expert-name"></span></button>
      <button class="wv-ctx-changes" id="wv-ctx-changes" hidden title="本次任务真实写入/修改的文件（点击查看明细）"></button>
      <button class="wv-ctx-restore" id="wv-ctx-restore" hidden></button>
      <span class="wv-ctx-spacer"></span>
      <span class="wv-ctx-meta" id="wv-ctx-meta">选择文件夹后，任务结果会直接写回该目录</span>
      <button class="wv-ctx-new" id="wv-ctx-new" title="新建工作任务">新任务</button>
    </div>
    <div class="wv-ide" id="wv-ide">
      <div class="wv-ide-main" id="wv-ide-main">
        <div class="wv-editor" id="wv-editor" hidden>
          <div class="wv-ed-tabs" id="wv-ed-tabs"></div>
          <pre class="wv-ed-body" id="wv-ed-body"></pre>
        </div>
        <div class="wv-body" id="wv-body">
      <div class="wv-hero" id="wv-hero">
        <div class="wv-home">
          <div class="wv-home-kicker">WORKSPACE / 工作模式</div>
          <h1 class="wv-title">今天要完成什么？</h1>
          <p class="wv-subtitle">给 startWorld 一个目标，它会基于工作区读写文件、执行步骤，并把结果留在当前会话。</p>
          <div class="wv-pick" id="wv-pick"></div>
          <div class="wv-actions" id="wv-actions">${WORK_CARDS.map(([label,desc,,ico])=>
            '<button class="wv-card" data-card="'+label+'"><span class="wv-card-ico">'+wvIco(WV_ICO[ico])+'</span><b>'+label+'</b><small>'+desc+'</small></button>').join("")}</div>
          <div class="wv-recent" id="wv-recent"></div>
        </div>
      </div>
    </div>
      <div class="wv-taskpanel" id="wv-taskpanel" hidden>
      <div class="wv-tp-head">
        <span class="wv-tp-title">${wvIco(WV_ICO.code)} 任务执行</span>
        <span class="wv-tp-status" id="wv-tp-status">就绪</span>
        <span class="wv-tp-actions">
          <button class="wv-tp-kb" id="wv-kb-save" title="将本次任务与改动汇总保存到知识库">☆ 存知识库</button>
          <button class="wv-tp-toggle" title="折叠 / 展开">▾</button>
          <button class="wv-tp-close" title="关闭任务面板，返回工作首页">×</button>
        </span>
      </div>
      <div class="wv-tp-tabs" id="wv-tp-tabs">
        <button class="wv-tp-tab active" data-vt="chat">对话</button>
        <button class="wv-tp-tab" data-vt="changes">改动列表 <span class="wv-tp-tab-n" id="wv-tp-tab-n"></span></button>
      </div>
      <div class="wv-tp-split">
        <div class="wv-chatcol" id="wv-chatcol">
          <div class="wv-msgs" id="wv-msgs"></div>
          <div class="wv-livecode" id="wv-livecode" hidden>
            <div class="wv-lc-head" id="wv-lc-head" title="点击展开 / 收起">
              <span class="wv-lc-arrow" id="wv-lc-arrow">▸</span>
              <span class="wv-lc-ico">${wvIco(WV_ICO.code)}</span>
              <span class="wv-lc-title">实时输出的代码</span>
              <span class="wv-lc-count" id="wv-lc-count"></span>
              <span class="wv-lc-sp"></span>
              <span class="wv-lc-hint" id="wv-lc-hint">点击展开</span>
            </div>
            <div class="wv-lc-body" id="wv-lc-body" hidden></div>
          </div>
          <div class="wv-changelist" id="wv-changelist" hidden></div>
        </div>
        <div class="wv-tp-code" id="wv-tp-code">
          <div class="wv-tp-code-head">
            <span class="wv-tp-code-title">${wvIco(WV_ICO.file)} 生成的代码</span>
            <span class="wv-tp-code-count" id="wv-tp-code-count"></span>
            <span class="wv-accept-badge" id="wv-accept-badge" hidden>✓ 已接受 <button id="wv-undo-inline" title="撤销该文件的更改">撤销更改</button></span>
            <span class="wv-tp-code-sp"></span>
            <button class="wv-tp-code-open" id="wv-tp-code-open" title="在编辑器中打开当前文件">在编辑器打开</button>
          </div>
          <div class="wv-tp-code-tabs" id="wv-tp-code-tabs"></div>
          <pre class="wv-tp-code-body" id="wv-tp-code-body"></pre>
        </div>
      </div>
    </div>
      </div><!-- /wv-ide-main -->
      <aside class="wv-ide-side" id="wv-ide-side">
        <div class="wv-ide-side-h">
          <span class="wv-ide-side-t">资源管理器</span>
          <span class="wv-ide-ws" id="wv-ide-ws"></span>
          <span class="wv-ide-side-sp"></span>
          <button class="wv-ide-ib" id="wv-ide-refresh" title="刷新文件树">${wvIco(WV_ICO.refresh)}</button>
          <button class="wv-ide-ib" id="wv-ide-fold" title="收起 / 展开侧栏">›</button>
        </div>
        <div class="wv-side-tabs" id="wv-side-tabs">
          <button class="wv-side-tab active" data-st="tree">资源管理器</button>
          <button class="wv-side-tab" data-st="outline">大纲</button>
          <button class="wv-side-tab" data-st="timeline">时间线</button>
        </div>
        <div class="wv-ide-tree" id="wv-ide-tree"></div>
        <div class="wv-side-pane" id="wv-side-outline" hidden></div>
        <div class="wv-side-pane" id="wv-side-timeline" hidden></div>
      </aside>
    </div><!-- /wv-ide -->
    <div class="wv-ide-term" id="wv-ide-term" hidden>
      <div class="wv-term-head">
        <button class="wv-term-tab active" data-vt="terminal">终端</button>
        <button class="wv-term-tab2" data-vt="problems">问题</button>
        <button class="wv-term-tab2" data-vt="output">输出</button>
        <button class="wv-term-tab2" data-vt="debug">调试控制台</button>
        <span class="wv-term-sp"></span>
        <span class="wv-term-title" id="wv-term-title">Windows PowerShell ⌄</span>
        <button class="wv-ide-ib" id="wv-term-clear" title="清空终端">⊘</button>
        <button class="wv-ide-ib" id="wv-term-toggle" title="收起 / 展开终端">▾</button>
      </div>
      <div class="wv-term-body" id="wv-term-body"><div class="wv-term-empty">在这里输入命令运行项目，例如 npm run dev / mvn spring-boot:run</div></div>
      <div class="wv-term-pane" id="wv-term-pane-problems" hidden></div>
      <div class="wv-term-pane" id="wv-term-pane-output" hidden></div>
      <div class="wv-term-pane" id="wv-term-pane-debug" hidden></div>
      <div class="wv-term-input" id="wv-term-input">
        <span class="wv-term-ps" id="wv-term-ps">PS D:\\Strata\\start World&gt;</span>
        <input type="text" id="wv-term-cmd" spellcheck="false" autocomplete="off" placeholder="输入命令，Enter 执行（↑↓ 历史 · cd 切换目录 · help 查看）" />
        <button class="wv-term-run" id="wv-term-run" title="执行命令 (Enter)">↵ 运行</button>
      </div>
    </div>
    <div class="wv-ide-status" id="wv-ide-status">
      <span class="wv-st-branch" id="wv-st-branch">⑂ main</span>
      <span class="wv-st-prob" id="wv-st-prob">⊗ 0 ⚠ 0</span>
      <span id="wv-st-file">就绪</span>
      <span class="wv-st-sp"></span>
      <span id="wv-st-lncol">行 1, 列 1</span>
      <span id="wv-st-indent">空格: 2</span><span id="wv-st-enc">UTF-8</span><span id="wv-st-eol">LF</span>
      <span id="wv-st-lang">纯文本</span>
      <span id="wv-st-lines"></span>
    </div>
    <div class="wv-composer">
      <textarea id="work-input" rows="2" spellcheck="false" placeholder="把任务交给 startWorld 工作，输入 / 使用技能或 @ 添加资料"></textarea>
      <div class="wv-cfoot">
        <button class="wv-plus" title="上传图片 / 文档">＋</button>
        <button class="wv-act" data-wf="work" title="查看侧栏文件夹面板">▤ 项目</button>
        <button class="wv-act wz-workzone" data-wf="workzone" title="选择本地文件夹作为工作区（可读写）">📂 工作区</button>
        <button class="wv-act" data-wf="expert" title="召唤专家">✧ 技能</button>
        <span class="wv-cspacer"></span>
        <span class="wv-model" id="wv-model">模型</span>
        <button class="wv-mic" title="语音输入">◉</button>
        <button class="wv-send" id="wv-send" title="发送任务">➤</button>
      </div>
    </div>
    <div class="wv-funcrow">
      <button data-wf="local">▸ 本地运行</button>
      <button data-wf="folder">◈ 项目</button>
      <button data-wf="mode">ⓘ 全部允许</button>
    </div>`;
  // 插到 chatbar 之后、#chat 之前
  const bar = app.querySelector(".chatbar");
  if(bar && bar.nextSibling) main.insertBefore(wv, bar.nextSibling); else main.appendChild(wv);
  const mn = document.getElementById("model-name");
  const wvModel = wv.querySelector("#wv-model");
  if(mn && wvModel) wvModel.textContent = mn.textContent.trim();
  wv.querySelectorAll(".wv-card").forEach(b=>{
    b.onclick = ()=>{
      const hit = WORK_CARDS.find(x => x[0] === b.getAttribute("data-card"));
      const wi = document.getElementById("work-input");
      if(wi && hit){ wi.value = hit[2]; wi.focus(); }
    };
  });
  const ctxFolder = wv.querySelector("#wv-ctx-folder");
  if(ctxFolder) ctxFolder.onclick = ()=> pickFolder();
  const ctxExpert = wv.querySelector("#wv-ctx-expert");
  if(ctxExpert) ctxExpert.onclick = ()=> document.getElementById("expert-btn")?.click();
  const ctxNew = wv.querySelector("#wv-ctx-new");
  if(ctxNew) ctxNew.onclick = ()=>{ if(typeof newSession === "function") newSession(); };
  const wi = wv.querySelector("#work-input");
  wi.addEventListener("input", ()=>{ wi.style.height = "auto"; wi.style.height = Math.min(wi.scrollHeight, 120) + "px"; });
  wi.addEventListener("keydown", e=>{ if(e.key === "Enter" && !e.shiftKey){ e.preventDefault(); workSend(); } });
  wv.querySelector("#wv-send").onclick = workSend;
  wv.querySelector(".wv-plus").onclick = ()=> fileEl?.click();
  initVoiceInput(wv.querySelector(".wv-mic"), wi);
  const wf = (sel, id)=>{ wv.querySelectorAll('[data-wf="'+sel+'"]').forEach(b=> b.onclick = ()=> document.getElementById(id)?.click()); };
  wf("local","probe-btn"); wf("folder","folder-btn"); wf("expert","expert-btn"); wf("work","folder-btn");
  wv.querySelectorAll('[data-wf="workzone"]').forEach(b=> b.onclick = ()=> pickFolder());
  const kbSave = wv.querySelector("#wv-kb-save");
  if(kbSave) kbSave.onclick = ()=> saveToKnowledge();
  const tp = wv.querySelector("#wv-taskpanel");
  const tpToggle = wv.querySelector(".wv-tp-toggle");
  if(tpToggle) tpToggle.onclick = ()=> tp.classList.toggle("collapsed");
  const tpClose = wv.querySelector(".wv-tp-close");
  if(tpClose) tpClose.onclick = ()=>{ hideWorkTask(); syncWorkDoc(); };
  // 任务面板双标签：对话 / 改动列表
  wv.querySelectorAll("#wv-tp-tabs .wv-tp-tab").forEach(b=> b.onclick = ()=> wvTpTab(b.getAttribute("data-vt")));
  // 右侧栏三标签：资源管理器 / 大纲 / 时间线
  wv.querySelectorAll("#wv-side-tabs .wv-side-tab").forEach(b=> b.onclick = ()=> wvSideTab(b.getAttribute("data-st")));
  // —— IDE 程序开发视图控件 ——
  const ideRefresh = wv.querySelector("#wv-ide-refresh");
  if(ideRefresh) ideRefresh.onclick = ()=>{ ideTreeCache.clear(); ideExpanded.clear(); ideCloseFile(true); renderIdeTree(); };
  const ideFold = wv.querySelector("#wv-ide-fold");
  if(ideFold) ideFold.onclick = ()=>{
    const side = wv.querySelector("#wv-ide-side");
    side.classList.toggle("min");
    ideFold.textContent = side.classList.contains("min") ? "‹" : "›";
  };
  const termToggle = wv.querySelector("#wv-term-toggle");
  if(termToggle) termToggle.onclick = ()=>{
    const t = wv.querySelector("#wv-ide-term");
    t.classList.toggle("min");
    termToggle.textContent = t.classList.contains("min") ? "▴" : "▾";
  };
  // 终端四个标签：终端 / 问题 / 输出 / 调试控制台，各自接真实数据源
  wv.querySelectorAll(".wv-term-head [data-vt]").forEach(b=> b.onclick = ()=> wvTermTab(b.getAttribute("data-vt")));
  const termClear = wv.querySelector("#wv-term-clear");
  if(termClear) termClear.onclick = ()=>{
    const b = wv.querySelector("#wv-term-body");
    if(b) b.innerHTML = '<div class="wv-term-empty">工具执行的命令与输出会显示在这里</div>';
  };
  const ctxChanges = wv.querySelector("#wv-ctx-changes");
  if(ctxChanges) ctxChanges.onclick = ()=> wvChgPop();
  if(typeof initCodePreview === "function") initCodePreview();
  const wfm = wv.querySelector('[data-wf="mode"]');
  if(wfm) wfm.onclick = ()=>{
    if(modeEl){ modeEl.value = modeEl.value === "auto" ? "confirm" : "auto"; modeEl.dispatchEvent(new Event("change")); }
    addError("执行模式：「" + (modeEl?.value === "auto" ? "自动执行" : "确认后执行") + "」");
  };
  // 编辑器 / 代码预览点击 → 状态栏更新真实的「行 X, 列 Y」
  const edBody = wv.querySelector("#wv-ed-body");
  if(edBody) bindCaretStatus(edBody);
  const codeBody = wv.querySelector("#wv-tp-code-body");
  if(codeBody) bindCaretStatus(codeBody);
  if(typeof initSashes === "function") initSashes();   // 挂载 IDE 内部三个分隔条（shell 阶段目标尚未创建）
  if(typeof initTerminal === "function") initTerminal(); // 交互式控制台：手动输入命令运行项目
  if(typeof updateStatusBar === "function") updateStatusBar();  // 状态栏读取真实分支 / 问题数
  // 若初始化时任务面板已展开（如刷新恢复），把发送框停泊到对话栏；否则留在底部（幂等）
  const _tp0 = wv.querySelector("#wv-taskpanel");
  if(_tp0 && !_tp0.hidden && typeof dockWorkComposer === "function") dockWorkComposer(true);
}
/* 工作模式的文档区：优先展示已授权的文件夹工作区，其次会话最后一条 AI 回复，都没有则显示快捷入口首页 */
/* 工作模式状态条：running / done / idle / error，顶部与任务面板同步 */
function setWorkStatus(state, detail){
  const el = document.getElementById("wv-ctx-status"), tp = document.getElementById("wv-tp-status");
  const label = detail || ({running:"执行中", done:"已完成", idle:"就绪", error:"失败", queued:"排队中"}[state] || "就绪");
  if(el){ el.dataset.state = state; const t = el.querySelector("span"); if(t) t.textContent = label; }
  if(tp) tp.textContent = label;
}
function syncWorkContext(){
  const hasFolder = (typeof FS_DIR !== "undefined" && (FS_DIR || FS_MEM));
  const nm = document.getElementById("wv-ctx-folder-name"), btn = document.getElementById("wv-ctx-folder");
  const meta = document.getElementById("wv-ctx-meta");
  if(nm) nm.textContent = hasFolder ? (FS_LABEL || "文件夹") : "未选择工作区";
  if(btn) btn.classList.toggle("on", !!hasFolder);
  if(meta) meta.textContent = hasFolder
    ? (FS_MODE === "readwrite" ? "可读写 · 任务结果写回此文件夹" : "只读 · 任务只能读取此文件夹")
    : "选择文件夹后，任务结果会直接写回该目录";
  // 当前召唤的专家徽章（由 setActiveExpert 之外再兜底同步一次）
  const chip = document.getElementById("wv-ctx-expert");
  if(chip && typeof ACTIVE_EXPERT !== "undefined"){
    chip.hidden = !ACTIVE_EXPERT;
    const cn = chip.querySelector("#wv-ctx-expert-name");
    if(cn) cn.textContent = ACTIVE_EXPERT ? expertBadgeText() : "";
  }
  setWorkStatus(busy ? "running" : (taskInWork ? "done" : "idle"));
}
/* 上次选过的工作区在刷新后权限回到"待确认"时，给出可见的一键恢复入口，
   避免"明明选过目录，页面却不认"的静默失败 */
let wvRestoreBusy = false;
async function checkWorkRestore(){
  const btn = document.getElementById("wv-ctx-restore");
  if(!btn || typeof fsLoadHandle !== "function" || typeof restoreFolder !== "function") return;
  if(wvRestoreBusy) return;
  try{
    const h = await fsLoadHandle();
    const hasNow = (typeof FS_DIR !== "undefined" && FS_DIR) || (typeof FS_MEM !== "undefined" && FS_MEM);
    if(!h || typeof h.queryPermission !== "function"){ btn.hidden = true; return; }
    const perm = await h.queryPermission({mode:"readwrite"});
    if(perm === "granted"){
      btn.hidden = true;
      if(!hasNow && typeof restoreFolder === "function"){        // 已授权但没挂载：静默自动恢复
        wvRestoreBusy = true;
        try{ const ok = await restoreFolder(false); if(ok && typeof wvNotice === "function") wvNotice("📂 已自动恢复工作区「" + (FS_LABEL||h.name||"") + "」", "success"); }
        finally{ wvRestoreBusy = false; }
      }
      return;
    }
    if(perm === "prompt" && !hasNow){
      btn.textContent = "🔑 恢复工作区「" + (h.name || "上次文件夹") + "」授权（点一次即可）";
      btn.hidden = false;
      btn.onclick = async ()=>{
        wvRestoreBusy = true; btn.hidden = true;
        try{
          const ok = await restoreFolder(true);
          if(ok){ if(typeof wvNotice === "function") wvNotice("📂 工作区「" + (FS_LABEL || h.name || "") + "」已恢复（可读写）", "success"); }
          else{ if(typeof wvNotice === "function") wvNotice("授权未确认：请点底部「📂 工作区」重新选择一次该文件夹", "warn"); else addError("授权未确认：请点底部「📂 工作区」重新选择一次该文件夹"); btn.hidden = false; }
        }finally{ wvRestoreBusy = false; }
      };
      return;
    }
    btn.hidden = true;
  }catch{ if(btn) btn.hidden = true; }
}
/* 工作首页：工作区卡片 + 任务入口 + 最近任务，替代原先的大面积空白 */
function renderWorkHome(){
  const pick = document.getElementById("wv-pick"), recent = document.getElementById("wv-recent");
  const hasFolder = (typeof FS_DIR !== "undefined" && (FS_DIR || FS_MEM));
  const safe = s => String(s == null ? "" : s).replace(/</g,"&lt;").replace(/>/g,"&gt;");
  if(pick){
    pick.innerHTML = hasFolder
      ? '<div class="wv-pick-on">'+wvIco(WV_ICO.folder)+'<div><b>'+safe(FS_LABEL||"文件夹")+'</b><small>当前工作区 · '+(FS_MODE==="readwrite"?"可读写":"只读")+'</small></div></div><button class="wv-pick-btn" id="wv-pick-change">切换</button>'
      : '<div class="wv-pick-off">'+wvIco(WV_ICO.plus)+'<div><b>尚未选择工作区</b><small>选中一个文件夹后，AI 可以直接读写其中的文件</small></div></div><button class="wv-pick-btn primary" id="wv-pick-choose">选择文件夹</button>';
    const choose = pick.querySelector("#wv-pick-choose"), change = pick.querySelector("#wv-pick-change");
    if(choose) choose.onclick = ()=> pickFolder();
    if(change) change.onclick = ()=> pickFolder();
    // 已授权工作区时渲染一键任务胶囊（分析总结 / 批量处理 / 项目开发 / 生成文档 / 导入对话）
    let ft = document.getElementById("wv-folder-tasks");
    if(hasFolder){
      if(!ft){ ft = document.createElement("div"); ft.className = "wv-folder-tasks"; ft.id = "wv-folder-tasks"; pick.parentNode.insertBefore(ft, pick.nextSibling); }
      ft.hidden = false;
      ft.innerHTML = '<span class="wv-ft-label">快捷任务</span>'
        + FOLDER_TASKS.map(([id,label])=>'<button class="wv-ft-chip" data-ft="'+wvEsc(id)+'">'+wvEsc(label)+'</button>').join("");
      ft.querySelectorAll("[data-ft]").forEach(b=> b.onclick = ()=>{
        const hit = FOLDER_TASKS.find(x => x[0] === b.getAttribute("data-ft")); if(!hit) return;
        if(hit[2] === "__IMPORT__"){ fileEl?.click(); return; }
        const wi = document.getElementById("work-input");
        if(wi){ wi.value = hit[2]; wi.focus(); }
      });
    }else if(ft) ft.hidden = true;
  }
  if(recent){
    const list = (typeof sessions !== "undefined" && Array.isArray(sessions)) ? sessions.slice(0,4) : [];
    recent.innerHTML = '<div class="wv-recent-head">'+wvIco(WV_ICO.clock)+'<span>最近任务</span></div>' +
      (list.length ? list.map(s=>{
        const d = new Date(s.ts || Date.now());
        const time = (d.getMonth()+1)+"/"+d.getDate()+" "+String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0");
        return '<button class="wv-rec" data-sid="'+safe(s.id)+'"><span class="wv-rec-dot"></span><span class="wv-rec-title">'+safe(s.title||"未命名任务")+'</span><span class="wv-rec-time">'+time+'</span></button>';
      }).join("") : '<div class="wv-empty-recent">还没有任务记录，从上面的卡片或底部输入框开始。</div>');
    recent.querySelectorAll(".wv-rec").forEach(b=> b.onclick = ()=> switchSession(b.getAttribute("data-sid")));
  }
}
/* ==================== 任务面板代码预览（右侧窗格）====================
   AI 用 fs_write/fs_append/<<<FILE>>> 写入的每个文件内容都存进 genCodeFiles，
   在任务面板右侧实时显示——用户不用点开编辑器就能直接"查看生成的代码"。
   刷新/切会话后从历史工具卡片（含 call.content）恢复。 */
const genCodeFiles = new Map();             // path -> {content, add, del, ts}
let genCodeActive = null;                   // 当前预览的文件路径
let summaryRefreshTimer = null;
function scheduleSummaryRefresh(){
  // 写盘可能连续发生多个文件，合并成一次摘要刷新，避免重复重绘
  if(summaryRefreshTimer) clearTimeout(summaryRefreshTimer);
  summaryRefreshTimer = setTimeout(()=>{
    summaryRefreshTimer = null;
    if(typeof renderSummary === "function") renderSummary();
  }, 60);
}
function registerGenCode(path, content, add, del){
  if(!path) return;
  const prev = genCodeFiles.get(path);
  genCodeFiles.set(path, {content: String(content ?? ""), add: add|0, del: del|0, ts: Date.now()});
  genCodeActive = path;
  renderCodePreview();
  renderLiveCode();                  // 左侧对话栏「实时输出的代码」折叠卡片同步刷新
  scheduleSummaryRefresh();          // 右侧「对话产物」实时显示 AI 写入的文件
}
function genCodeReset(){ genCodeFiles.clear(); genCodeActive = null; renderCodePreview(); renderLiveCode(); }
function renderCodePreview(){
  const pane = document.getElementById("wv-tp-code"), body = document.getElementById("wv-tp-code-body");
  const tabs = document.getElementById("wv-tp-code-tabs"), cnt = document.getElementById("wv-tp-code-count");
  const openBtn = document.getElementById("wv-tp-code-open"), badge = document.getElementById("wv-accept-badge");
  if(!pane || !body || !tabs) return;
  if(!genCodeFiles.size){
    body.innerHTML = '<div class="wv-tp-code-empty">'+wvIco(WV_ICO.file)+
      '<b>还没有生成的代码</b><span>AI 写入文件后，代码会实时显示在这里</span></div>';
    tabs.innerHTML = "";
    if(cnt) cnt.textContent = "";
    if(openBtn) openBtn.hidden = true;
    if(badge) badge.hidden = true;
    return;
  }
  const files = [...genCodeFiles.keys()];
  if(!genCodeActive || !genCodeFiles.has(genCodeActive)) genCodeActive = files[files.length - 1];
  cnt.textContent = files.length + " 个文件";
  if(openBtn) openBtn.hidden = false;
  tabs.innerHTML = files.map(p=>{
    const nm = p.split("/").pop();
    const [txt, cls] = ideFileBadge(nm);
    const v = genCodeFiles.get(p);
    return '<button class="wv-tp-code-tab'+(p===genCodeActive?" active":"")+'" data-p="'+wvEsc(p)+'" title="'+wvEsc(p)+'">'
      + '<span class="wv-ft '+cls+'">'+txt+'</span><span>'+wvEsc(nm)+'</span>'
      + ((v.add||v.del) ? '<span class="wv-chg-add">+'+v.add+'</span>' : '')
      + '</button>';
  }).join("");
  tabs.querySelectorAll(".wv-tp-code-tab").forEach(el=>{
    el.onclick = ()=>{ genCodeActive = el.getAttribute("data-p"); renderCodePreview(); renderLiveCode(); };
  });
  const cur = genCodeFiles.get(genCodeActive);
  updateFileFormat(cur.content);
  const lines = String(cur.content || "").split("\n");
  const shown = lines.slice(0, 4000);
  // 行级 diff 标记：新建文件整段为 added；修改文件按行集合标出新增行
  const chg = workChangedFiles.get(genCodeActive);
  const addedSet = computeAddedLines(chg ? chg.oldText : "", cur.content);
  const wholeNew = chg && !chg.oldText && chg.op !== "fs_remove";
  body.innerHTML = shown.map((l,i)=>{
    const isAdd = wholeNew || addedSet.has(i);
    return '<div class="wv-cl'+(isAdd?" line-add":"")+'"><span class="wv-ln">'+(i+1)+'</span><span class="wv-lc">'+ideHi(l)+'</span></div>';
  }).join("")
    + (lines.length > 4000 ? '<div class="wv-cl"><span class="wv-ln"></span><span class="wv-lc">…（仅显示前 4000 行）</span></div>' : "");
  body.scrollTop = 0;
  if(badge){
    const chg = workChangedFiles.get(genCodeActive);
    badge.hidden = !(chg && chg.state === "accepted");
    const undo = document.getElementById("wv-undo-inline");
    if(undo) undo.onclick = ()=>{ if(genCodeActive) revertFileChange(genCodeActive); };
  }
}
/* 左侧对话栏「实时输出的代码」折叠卡片：默认收起，与中间代码区共享 genCodeFiles / genCodeActive。
   收起时只显示一行标题+文件数；展开后显示文件 tab + 当前文件的代码（行号/高亮/diff 标记）。 */
let lcOpen = false;                         // 卡片展开状态（默认折叠）
let lcInited = false;
function renderLiveCode(){
  const card = document.getElementById("wv-livecode");
  const head = document.getElementById("wv-lc-head");
  const arrow = document.getElementById("wv-lc-arrow");
  const cnt = document.getElementById("wv-lc-count");
  const hint = document.getElementById("wv-lc-hint");
  const body = document.getElementById("wv-lc-body");
  if(!card || !head || !body) return;
  if(!lcInited){
    lcInited = true;
    head.onclick = ()=>{ lcOpen = !lcOpen; renderLiveCode(); };
  }
  const msgsEl = document.getElementById("wv-msgs");
  const inChatTab = !msgsEl || !msgsEl.hidden;     // 改动列表视图下隐藏本卡片
  if(!genCodeFiles.size || !inChatTab){ card.hidden = true; return; }
  card.hidden = false;
  const files = [...genCodeFiles.keys()];
  if(!genCodeActive || !genCodeFiles.has(genCodeActive)) genCodeActive = files[files.length - 1];
  let totalLines = 0;
  for(const v of genCodeFiles.values()) totalLines += String(v.content || "").split("\n").length;
  if(cnt) cnt.textContent = files.length + " 个文件 · " + totalLines + " 行";
  if(arrow) arrow.textContent = lcOpen ? "▾" : "▸";
  if(hint) hint.textContent = lcOpen ? "点击收起" : "点击展开";
  body.hidden = !lcOpen;
  if(!lcOpen) return;
  // 展开态：文件 tab（与中间代码区同步切换）
  const tabs = files.map(p=>{
    const nm = p.split("/").pop();
    const v = genCodeFiles.get(p);
    return '<button class="wv-lc-tab'+(p===genCodeActive?" active":"")+'" data-p="'+wvEsc(p)+'" title="'+wvEsc(p)+'">'
      + wvEsc(nm) + ((v.add||v.del) ? ' <span class="wv-chg-add">+'+v.add+'</span>' : '') + '</button>';
  }).join("");
  const cur = genCodeFiles.get(genCodeActive);
  const lines = String(cur.content || "").split("\n");
  const shown = lines.slice(0, 4000);
  const chg = workChangedFiles.get(genCodeActive);
  const addedSet = computeAddedLines(chg ? chg.oldText : "", cur.content);
  const wholeNew = chg && !chg.oldText && chg.op !== "fs_remove";
  body.innerHTML = '<div class="wv-lc-tabs">'+tabs+'</div>'
    + '<pre class="wv-lc-code">'+shown.map((l,i)=>{
        const isAdd = wholeNew || addedSet.has(i);
        return '<div class="wv-cl'+(isAdd?" line-add":"")+'"><span class="wv-ln">'+(i+1)+'</span><span class="wv-lc">'+ideHi(l)+'</span></div>';
      }).join("")
      + (lines.length > 4000 ? '<div class="wv-cl"><span class="wv-ln"></span><span class="wv-lc">…（仅显示前 4000 行）</span></div>' : '')
      + '</pre>';
  body.querySelectorAll(".wv-lc-tab").forEach(el=>{
    el.onclick = (e)=>{
      e.stopPropagation();                  // 不触发 head 折叠（tab 在 body 内，此处仅为保险）
      genCodeActive = el.getAttribute("data-p");
      renderLiveCode();                     // 更新卡片自身 tab/代码
      renderCodePreview();                  // 中间代码区同步切到同一文件
    };
  });
}
/* 简单行级 diff：返回新文本中「新增」的行号集合（基于去重的旧行集合） */
function computeAddedLines(oldText, newText){
  const set = new Set();
  const oldLines = String(oldText || "").split("\n");
  if(!oldLines.length || (oldLines.length === 1 && !oldLines[0])) return new Set(String(newText||"").split("\n").map((_,i)=>i));
  const counts = new Map();
  for(const l of oldLines) counts.set(l, (counts.get(l)||0) + 1);
  String(newText || "").split("\n").forEach((l, i)=>{
    const n = counts.get(l) || 0;
    if(n > 0) counts.set(l, n - 1);
    else set.add(i);
  });
  return set;
}
function initCodePreview(){
  const open = document.getElementById("wv-tp-code-open");
  if(open) open.onclick = ()=>{
    if(genCodeActive && typeof ideOpenFile === "function") ideOpenFile(genCodeActive);
  };
  renderCodePreview();
}
/* ==================== 改动文件追踪（TRAE 式）====================
   AI 每次真实写盘（fs_write/fs_append/fs_remove）都会注册进来：
   上下文条出现「改动 N · +a -d」徽标，点开是文件明细（±行数），点击文件直接在
   编辑器打开。这是"有没有真的写到本地项目"的直观证据——没有徽标就等于没落盘。 */
const workChangedFiles = new Map();          // path -> {add, del, op, ts, oldText, newText, state}
function workChangedFilesReset(){
  workChangedFiles.clear();
  renderChangedBar();
  renderChangeList();
}
function registerFileChange(path, add, del, op, oldText, newText){
  if(!path) return;
  const prev = workChangedFiles.get(path);
  workChangedFiles.set(path, {
    add: Math.max(add|0, prev ? prev.add : 0), del: Math.max(del|0, prev ? prev.del : 0),
    op: op || "write", ts: Date.now(),
    oldText: oldText != null ? String(oldText) : (prev ? prev.oldText : ""),
    newText: newText != null ? String(newText) : (prev ? prev.newText : ""),
    state: prev && prev.state === "reverted" ? prev.state : "accepted"   // accepted（默认已接受）| reverted
  });
  renderChangedBar();
  renderChangeList();
  scheduleSummaryRefresh();          // 右侧「对话产物」实时显示 AI 写入的文件
}
function changedTotals(){
  let add = 0, del = 0;
  for(const v of workChangedFiles.values()){ add += v.add; del += v.del; }
  return {add, del};
}
function renderChangedBar(){
  const btn = document.getElementById("wv-ctx-changes");
  if(!btn) return;
  if(!workChangedFiles.size){ btn.hidden = true; btn.classList.remove("open"); const pop = document.getElementById("wv-chg-pop"); if(pop) pop.remove(); return; }
  const {add, del} = changedTotals();
  btn.hidden = false;
  btn.innerHTML = '<span class="wv-chg-ico">✎</span>改动 ' + workChangedFiles.size +
    ' <span class="wv-chg-add">+' + add + '</span><span class="wv-chg-del">-' + del + '</span>';
}
function wvChgPop(){
  let pop = document.getElementById("wv-chg-pop");
  if(pop){ pop.remove(); return; }
  const btn = document.getElementById("wv-ctx-changes");
  if(!btn) return;
  pop = document.createElement("div");
  pop.className = "wv-chg-pop"; pop.id = "wv-chg-pop";
  const rows = [...workChangedFiles.entries()].sort((a,b)=> b[1].ts - a[1].ts).map(([p, v])=>{
    const name = p.split("/").pop();
    const [txt, cls] = ideFileBadge(name);
    return '<div class="wv-chg-row" data-p="'+wvEsc(p)+'">'
      + '<span class="wv-ft '+cls+'">'+txt+'</span>'
      + '<span class="wv-chg-path" title="'+wvEsc(p)+'">'+wvEsc(p)+'</span>'
      + '<span class="wv-chg-add">+'+v.add+'</span><span class="wv-chg-del">-'+v.del+'</span></div>';
  }).join("");
  pop.innerHTML = '<div class="wv-chg-head">本次任务改动 ' + workChangedFiles.size + ' 个文件</div>' + rows
    + '<div class="wv-chg-foot">以上文件已真实写入工作区「'+wvEsc(FS_LABEL||"")+'」</div>';
  document.body.appendChild(pop);
  const r = btn.getBoundingClientRect();
  pop.style.top = (r.bottom + 8) + "px";
  pop.style.left = Math.min(r.left, window.innerWidth - 380) + "px";
  pop.querySelectorAll(".wv-chg-row").forEach(el=>{
    el.onclick = ()=>{
      const p = el.getAttribute("data-p");
      pop.remove();
      // 优先在任务面板右侧代码预览里定位该文件；若该会话没有内容则在编辑器打开
      if(p && genCodeFiles.has(p) && typeof showWorkTask === "function"){ showWorkTask(); genCodeActive = p; renderCodePreview(); }
      else if(p && typeof ideOpenFile === "function") ideOpenFile(p);
    };
  });
  const close = e=>{ if(!pop.contains(e.target) && e.target !== btn && !btn.contains(e.target)){ pop.remove(); document.removeEventListener("mousedown", close); } };
  document.addEventListener("mousedown", close);
}

/* ==================== 任务面板：对话 / 改动列表 双标签 ==================== */
let wvTpView = "chat";                      // chat | changes
function wvTpTab(view){
  wvTpView = view;
  const msgs = document.getElementById("wv-msgs"), list = document.getElementById("wv-changelist");
  const code = document.getElementById("wv-tp-code"), sash = document.querySelector('.wv-sash[data-sash="code"]');
  if(msgs) msgs.hidden = view !== "chat";
  if(list){ list.hidden = view !== "changes"; if(view === "changes") renderChangeList(); }
  // 改动列表标签：占满整个任务面板宽度（隐藏代码预览与分隔条），与参考 IDE 一致
  if(code) code.hidden = view !== "chat";
  if(sash) sash.style.display = view === "chat" ? "" : "none";
  if(typeof renderLiveCode === "function") renderLiveCode();   // 折叠卡片随对话/改动 tab 显隐
  document.querySelectorAll("#wv-tp-tabs .wv-tp-tab").forEach(b=> b.classList.toggle("active", b.getAttribute("data-vt") === view));
}
/* 改动说明：根据扩展名 + 行数差生成中文「改了什么」描述 */
function changeDesc(p, v){
  const name = p.split("/").pop();
  const ext = (name.split(".").pop() || "").toLowerCase();
  const KIND = {java:"Java 源码", js:"JavaScript 脚本", ts:"TypeScript 代码", vue:"Vue 组件",
    html:"HTML 页面", css:"样式表", json:"配置数据", xml:"配置文件", yml:"配置", yaml:"配置",
    md:"文档", py:"Python 脚本", go:"Go 源码", sql:"SQL 脚本", properties:"属性配置", txt:"文本"};
  const kind = KIND[ext] || (ext ? ext.toUpperCase() + " 文件" : "文件");
  if(v.op === "fs_remove" || v.op === "remove") return "删除该" + kind;
  const bits = [];
  if(v.state === "accepted") bits.push("已接受");
  if(v.state === "reverted") bits.push("已撤销");
  if(v.add && v.del) bits.push("修改 " + kind + "（+" + v.add + " / -" + v.del + " 行）");
  else if(v.add) bits.push((v.oldText ? "补充 " : "新建 ") + kind + "（+" + v.add + " 行）");
  else if(v.del) bits.push("精简 " + kind + "（-" + v.del + " 行）");
  else bits.push("更新 " + kind);
  return bits.join(" · ");
}
/* 改动列表：TRAE 式「文件 / 改动数 / 改了什么」表格 + 撤销/接受操作 */
function renderChangeList(){
  const box = document.getElementById("wv-changelist");
  if(!box) return;
  const badge = document.getElementById("wv-tp-tab-n");
  const totalAdd = [...workChangedFiles.values()].reduce((s,v)=>s+v.add, 0);
  const totalDel = [...workChangedFiles.values()].reduce((s,v)=>s+v.del, 0);
  if(badge) badge.textContent = workChangedFiles.size ? "(" + workChangedFiles.size + ")" : "";
  if(!workChangedFiles.size){
    box.innerHTML = '<div class="wv-cl-empty">'+wvIco(WV_ICO.code)+
      '<b>本次任务还没有改动文件</b><span>AI 真实写入工作区后，这里会列出每个文件的改动明细</span></div>';
    return;
  }
  const rows = [...workChangedFiles.entries()].sort((a,b)=> b[1].ts - a[1].ts).map(([p, v])=>{
    const name = p.split("/").pop();
    const [txt, cls] = ideFileBadge(name);
    const st = v.state === "reverted" ? " reverted" : v.state === "accepted" ? " accepted" : "";
    const acts = v.state === "reverted"
      ? '<button class="wv-cl-act" data-act="accept" data-p="'+wvEsc(p)+'" title="重新应用该改动">重做</button>'
      : '<button class="wv-cl-act" data-act="revert" data-p="'+wvEsc(p)+'" title="恢复写入前的内容">撤销</button>';
    return '<div class="wv-cl-row'+st+'" data-p="'+wvEsc(p)+'">'
      + '<span class="wv-cl-file" title="'+wvEsc(p)+'"><span class="wv-ft '+cls+'">'+txt+'</span><span class="wv-cl-fname">'+wvEsc(name)+'</span></span>'
      + '<span class="wv-cl-num"><span class="wv-chg-add">+'+v.add+'</span><span class="wv-chg-del">-'+v.del+'</span></span>'
      + '<span class="wv-cl-desc">'+wvEsc(changeDesc(p, v))+'</span>'
      + '<span class="wv-cl-acts">'+acts+'</span></div>';
  }).join("");
  box.innerHTML = '<div class="wv-cl-head"><span>修改汇总（' + workChangedFiles.size + ' 个文件，' + totalAdd + ' 处新增）</span>'
    + '<button class="wv-cl-all" data-act="revertall" title="把所有文件恢复到写入前">全部撤销</button></div>'
    + '<div class="wv-cl-table"><div class="wv-cl-th"><span>文件</span><span>改动数</span><span>改了什么</span><span></span></div>'
    + rows + '</div>'
    + '<div class="wv-cl-foot">以上文件已真实写入工作区「'+wvEsc(FS_LABEL||"")+'」· 点击「撤销」可恢复到写入前内容</div>';
  box.querySelectorAll(".wv-cl-row").forEach(el=>{
    el.onclick = e=>{
      if(e.target.closest(".wv-cl-act")) return;
      const p = el.getAttribute("data-p");
      if(p && typeof showWorkTask === "function"){ showWorkTask(); genCodeActive = p; renderCodePreview(); }
    };
  });
  box.querySelectorAll(".wv-cl-act").forEach(b=> b.onclick = e=>{
    e.stopPropagation();
    const p = b.getAttribute("data-p"), act = b.getAttribute("data-act");
    if(act === "revert") revertFileChange(p);
    else if(act === "accept") redoFileChange(p);
    else if(act === "revertall") revertAllChanges();
  });
}
/* 撤销单个文件：把写入前内容真实写回工作区；新文件则删除 */
async function revertFileChange(path){
  const v = workChangedFiles.get(path);
  if(!v || typeof fsOp !== "function") return;
  try{
    if(v.op === "fs_remove"){
      if(v.oldText) await fsOp("write", [path, v.oldText]);
    }else if(v.oldText){
      await fsOp("write", [path, v.oldText]);
    }else{
      await fsOp("remove", [path, false]);              // 原本是新建的文件 → 删除
    }
    v.state = "reverted";
    genCodeFiles.delete(path);
    if(genCodeActive === path) genCodeActive = null;
    if(typeof ideAfterWrite === "function") await ideAfterWrite(path);
    renderCodePreview(); renderChangeList();
    if(typeof addError === "function") addError("已撤销改动：" + path.split("/").pop());
  }catch(e){ if(typeof addError === "function") addError("撤销失败：" + (e.message || e)); }
}
/* 重做：重新应用写入的内容 */
async function redoFileChange(path){
  const v = workChangedFiles.get(path);
  if(!v || typeof fsOp !== "function") return;
  try{
    if(v.op === "fs_remove") await fsOp("remove", [path, false]);
    else await fsOp("write", [path, v.newText]);
    v.state = "accepted";
    genCodeFiles.set(path, {content: v.newText, add: v.add, del: v.del, ts: Date.now()});
    genCodeActive = path;
    if(typeof ideAfterWrite === "function") await ideAfterWrite(path);
    renderCodePreview(); renderChangeList();
  }catch(e){ if(typeof addError === "function") addError("重做失败：" + (e.message || e)); }
}
async function revertAllChanges(){
  const paths = [...workChangedFiles.keys()];
  for(const p of paths){ if(workChangedFiles.get(p)?.state !== "reverted") await revertFileChange(p); }
}

/* ==================== AI 回复内的修改汇总卡 + 快捷回复 ====================
   任务完成时在最终回复气泡里追加「N 个文件已更改 +a -d」卡片（可展开到改动列表），
   并给出 2 条可点击的快捷回复 chip（点击即填入工作输入框并发送）。 */
function addWorkChangeSummary(bubble){
  if(!bubble || !workChangedFiles.size) return;
  const {add, del} = changedTotals();
  const card = document.createElement("div"); card.className = "wv-sumcard";
  card.innerHTML = '<button class="wv-sumcard-main">'
    + '<span class="wv-sumcard-ico">▤</span>'
    + '<span class="wv-sumcard-txt">' + workChangedFiles.size + ' 个文件已更改</span>'
    + '<span class="wv-chg-add">+' + add + '</span><span class="wv-chg-del">-' + del + '</span>'
    + '<span class="wv-sumcard-arrow">↗</span></button>'
    + '<div class="wv-sumcard-acts">'
    + '<button data-sa="copy" title="复制改动汇总">⧉</button>'
    + '<button data-sa="refresh" title="刷新改动列表">↻</button>'
    + '<button data-sa="revert" title="全部撤销">↶</button>'
    + '<button data-sa="up" title="好评">♡</button>'
    + '<button data-sa="down" title="差评">✕</button>'
    + '<span class="wv-sumcard-sp"></span><span class="wv-sumcard-pct" id="wv-sumcard-pct">100%</span></div>';
  bubble.appendChild(card);
  card.querySelector(".wv-sumcard-main").onclick = ()=>{
    showWorkTask(); wvTpTab("changes");
  };
  card.querySelectorAll("[data-sa]").forEach(b=> b.onclick = ()=>{
    const a = b.getAttribute("data-sa");
    if(a === "copy"){
      const lines = [...workChangedFiles.entries()].map(([p,v])=> p + "  +" + v.add + " -" + v.del + "  " + changeDesc(p,v));
      navigator.clipboard.writeText("修改汇总（" + workChangedFiles.size + " 个文件）：\n" + lines.join("\n"))
        .then(()=>{ b.textContent = "✓"; setTimeout(()=> b.textContent = "⧉", 1500); });
    }else if(a === "refresh"){ renderChangeList(); renderTimeline(); b.textContent = "✓"; setTimeout(()=> b.textContent = "↻", 1200); }
    else if(a === "revert"){ revertAllChanges(); }
    else if(a === "up"){ b.textContent = "♥"; b.style.color = "var(--success)"; }
    else if(a === "down"){ b.textContent = "✖"; }
  });
}
/* 工作模式快捷回复：点击直接填入输入框并发送 */
function addWorkFollowups(bubble){
  if(!bubble) return;
  const box = document.createElement("div"); box.className = "wv-quickreplies";
  const suggestions = ["好的，执行吧", "请帮我继续完善，并运行项目验证"];
  for(const s of suggestions){
    const b = document.createElement("button"); b.className = "wv-quick-chip";
    b.innerHTML = '<span>' + wvEsc(s) + '</span><span class="wv-quick-arrow">→</span>';
    b.onclick = ()=>{
      const wi = document.getElementById("work-input");
      if(wi){ wi.value = s; workSend(); }
    };
    box.appendChild(b);
  }
  bubble.appendChild(box);
}
/* 刷新 / 切换会话后重建工作态产物：
   工具结果里的 __change 元数据随会话持久化，据此恢复改动列表、撤销能力和汇总卡。
   没有它时，磁盘上的文件明明改了，界面却显示"本次任务还没有改动文件"。 */
function restoreWorkArtifacts(messages, container){
  if(typeof workMode === "undefined" || !workMode) return;
  if(typeof workChangedFilesReset === "function") workChangedFilesReset();
  const changes = [];
  for(const m of (Array.isArray(messages) ? messages : [])){
    if(!m || m.role !== "assistant" || !Array.isArray(m.tools)) continue;
    for(const t of m.tools){
      const ch = t && t.result && t.result.__change;
      if(ch && ch.path) changes.push(ch);
    }
  }
  for(const ch of changes){
    workChangedFiles.set(ch.path, {
      add: ch.add|0, del: ch.del|0, op: ch.op || "write", ts: ch.ts || Date.now(),
      oldText: String(ch.oldText || ""), newText: String(ch.newText || ""), state: "accepted"
    });
    // 历史工具卡片可能缺失，但改动元数据足够重建代码预览
    if(ch.op !== "fs_remove" && ch.newText && !genCodeFiles.has(ch.path))
      genCodeFiles.set(ch.path, {content:String(ch.newText), add:ch.add|0, del:ch.del|0, ts:ch.ts || Date.now()});
  }
  renderChangedBar(); renderChangeList(); renderTimeline(); renderCodePreview();
  scheduleSummaryRefresh();          // 刷新后对话产物区也要重建
  if(!changes.length) return;
  // 汇总卡与快捷回复挂在最后一条 assistant 气泡上（与任务正常结束时的表现一致）
  const scope = (container && container.nodeType === 1) ? container : document;
  const msgs = [...scope.querySelectorAll(".msg.assistant")];
  const last = msgs[msgs.length - 1];
  const bubble = last && last.querySelector(".bubble");
  if(!bubble || bubble.querySelector(".wv-sumcard")) return;
  if(typeof addWorkChangeSummary === "function") addWorkChangeSummary(bubble);
  if(typeof addWorkFollowups === "function") addWorkFollowups(bubble);
}

/* ==================== 右侧栏：资源管理器 / 大纲 / 时间线 ==================== */
let wvSideView = "tree";
function wvSideTab(view){
  wvSideView = view;
  const tree = document.getElementById("wv-ide-tree"), ol = document.getElementById("wv-side-outline"), tl = document.getElementById("wv-side-timeline");
  if(tree) tree.hidden = view !== "tree";
  if(ol){ ol.hidden = view !== "outline"; if(view === "outline") renderOutline(); }
  if(tl){ tl.hidden = view !== "timeline"; if(view === "timeline") renderTimeline(); }
  document.querySelectorAll("#wv-side-tabs .wv-side-tab").forEach(b=> b.classList.toggle("active", b.getAttribute("data-st") === view));
}
/* 大纲：从当前预览/编辑器文件的真实文本里提取函数、类、方法声明。
   项目文件用 fsOp('read') 从工作区读取；AI 生成文件优先用内存预览（已是最新内容）。 */
async function renderOutline(){
  const ol = document.getElementById("wv-side-outline"); if(!ol) return;
  const path = genCodeActive || ideActivePath;
  let text = "";
  if(path && genCodeFiles.has(path)) text = genCodeFiles.get(path).content;
  else if(path && typeof fsOp === "function"){
    try{ text = await fsOp("read", [path]); }catch(e){ text = ""; }
  }
  if(!text){
    ol.innerHTML = '<div class="wv-side-empty">当前没有打开的代码文件<br><small>从左侧文件树打开项目文件，或让 AI 生成代码后显示大纲</small></div>';
    return;
  }
  const RE = /^\s*(?:export\s+|public\s+|private\s+|protected\s+|static\s+|async\s+|abstract\s+)*(?:class|interface|enum|struct|function|def|method|const|let|var)\s+([A-Za-z_$][\w$]*)/;
  // Java/C# 等方法：public void hello() / private static String name( 等
  const RE_METHOD = /^\s*(?:public|private|protected|internal|static|final|abstract|synchronized|native|async|override|virtual|@\w+\s+)*(?:[\w<>\[\],.?]+\s+)+([A-Za-z_$][\w$]*)\s*\(/;
  const items = [];
  text.split("\n").forEach((line, i)=>{
    const m = line.match(RE) || line.match(RE_METHOD);
    if(m){
      const kind = (line.match(/\b(class|interface|enum|struct|function|def|method)\b/) || (RE_METHOD.test(line) ? ["function"] : ["symbol"]))[1];
      items.push({name: m[1], line: i + 1, kind});
    }
  });
  if(!items.length){
    ol.innerHTML = '<div class="wv-side-empty">该文件中没有识别到函数 / 类声明</div>';
    return;
  }
  ol.innerHTML = '<div class="wv-side-pane-h">'+wvEsc((path||"").split("/").pop())+' · '+items.length+' 个符号</div>'
    + items.map(it=>'<div class="wv-ol-item" data-line="'+it.line+'">'
      + '<span class="wv-ol-ico '+(it.kind==="function"||it.kind==="def"?"fn":"cl")+'">'+(it.kind==="function"||it.kind==="def"?"ƒ":"◈")+'</span>'
      + '<span>'+wvEsc(it.name)+'</span><span class="wv-ol-ln">'+it.line+'</span></div>').join("");
  ol.querySelectorAll(".wv-ol-item").forEach(el=> el.onclick = async ()=>{
    const ln = +el.getAttribute("data-line");
    // AI 生成的文件在代码预览里定位；工作区项目文件则打开编辑器标签再定位
    if(path && genCodeFiles.has(path)){
      const body = document.getElementById("wv-tp-code-body");
      const row = body && body.querySelectorAll(".wv-cl")[ln-1];
      if(row) row.scrollIntoView({block:"center"});
    }else if(path && typeof ideOpenFile === "function"){
      await ideOpenFile(path);
      const body = document.getElementById("wv-ed-body");
      const row = body && body.querySelectorAll(".wv-cl")[ln-1];
      if(row) row.scrollIntoView({block:"center"});
    }
  });
}
/* 时间线：本次任务的改动记录（按时间倒序） */
function renderTimeline(){
  const tl = document.getElementById("wv-side-timeline"); if(!tl) return;
  if(!workChangedFiles.size){
    tl.innerHTML = '<div class="wv-side-empty">本次任务还没有改动记录</div>';
    return;
  }
  const rows = [...workChangedFiles.entries()].sort((a,b)=> b[1].ts - a[1].ts).map(([p,v])=>{
    const name = p.split("/").pop();
    const tm = new Date(v.ts).toLocaleTimeString("zh-CN", {hour:"2-digit", minute:"2-digit", second:"2-digit"});
    const icon = v.state === "reverted" ? "↶" : v.state === "accepted" ? "✓" : "✎";
    return '<div class="wv-tl-item" data-p="'+wvEsc(p)+'">'
      + '<span class="wv-tl-ico '+v.state+'">'+icon+'</span>'
      + '<span class="wv-tl-body"><b>'+wvEsc(name)+'</b><small>'+wvEsc(changeDesc(p,v))+'</small></span>'
      + '<span class="wv-tl-time">'+tm+'</span></div>';
  }).join("");
  tl.innerHTML = '<div class="wv-side-pane-h">本次任务 · '+workChangedFiles.size+' 条改动</div>' + rows;
  tl.querySelectorAll(".wv-tl-item").forEach(el=> el.onclick = ()=>{
    const p = el.getAttribute("data-p");
    if(p && typeof showWorkTask === "function"){ showWorkTask(); genCodeActive = p; renderCodePreview(); }
  });
}
/* 写盘后同步 IDE：失效受影响的目录缓存 → 刷新文件树 → 若该文件已打开则重载标签页 */
async function ideAfterWrite(path){
  const parts = String(path||"").split("/").filter(Boolean);
  for(let i = 0; i < parts.length; i++) ideTreeCache.delete(parts.slice(0, i).join("/"));
  ideTreeCache.delete("");
  try{ if(typeof renderIdeTree === "function") await renderIdeTree(); }catch{}
  if(ideTabs && ideTabs.find(t=>t.path === path)){ ideRenderTabs(); ideLoadTab(path); }
  else ideRenderTabs();
}
/* ==================== IDE 程序开发视图 ====================
   左侧资源管理器文件树（懒展开 + 类型彩色标识）、中间文件预览标签页、
   底部终端面板（工具命令与输出实时滚动）。数据全部来自浏览器工作区 fsOp。 */
const wvEsc = s=>String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const ideExpanded = new Set();          // 已展开的目录路径
const ideTreeCache = new Map();         // path -> 目录项（刷新时清空）
const IDE_MAX_ITEMS = 300;              // 单目录最多渲染条目（防 node_modules 卡死）
const IDE_IMG_EXT = /^(png|jpe?g|gif|webp|bmp|ico|svg)$/;
const IDE_FT_MAP = {
  js:["JS","ft-js"], mjs:["JS","ft-js"], cjs:["JS","ft-js"], jsx:["JS","ft-js"],
  ts:["TS","ft-ts"], tsx:["TS","ft-ts"],
  json:["{}","ft-json"], html:["<>","ft-html"], htm:["<>","ft-html"], xml:["<>","ft-html"], vue:["<>","ft-html"],
  css:["#","ft-css"], scss:["#","ft-css"], less:["#","ft-css"],
  md:["MD","ft-md"], markdown:["MD","ft-md"], txt:["TXT","ft-txt"], log:["LOG","ft-txt"],
  py:["PY","ft-py"], java:["JV","ft-java"], cs:["CS","ft-java"], cpp:["C++","ft-java"], c:["C","ft-java"], h:["H","ft-java"],
  yml:["Y","ft-yaml"], yaml:["Y","ft-yaml"], toml:["T","ft-yaml"], ini:["INI","ft-txt"],
  bat:["BAT","ft-bat"], cmd:["BAT","ft-bat"], ps1:["PS","ft-bat"], sh:["SH","ft-sh"],
  png:["IMG","ft-img"], jpg:["IMG","ft-img"], jpeg:["IMG","ft-img"], gif:["IMG","ft-img"], webp:["IMG","ft-img"], svg:["SVG","ft-img"], ico:["ICO","ft-img"],
  pdf:["PDF","ft-pdf"], xlsx:["XL","ft-xls"], xls:["XL","ft-xls"], csv:["CSV","ft-csv"], doc:["DOC","ft-md"], docx:["DOC","ft-md"],
  zip:["ZIP","ft-zip"], rar:["ZIP","ft-zip"], "7z":["ZIP","ft-zip"], lock:["LCK","ft-txt"]
};
function ideFileBadge(name){
  const ext = (String(name).split(".").pop()||"").toLowerCase();
  const hit = IDE_FT_MAP[ext];
  return hit || [(ext||"·").slice(0,3).toUpperCase(), "ft-def"];
}
function ideFsAvailable(){
  return typeof fsOp === "function" && (typeof FS_DIR !== "undefined" && (FS_DIR || FS_MEM));
}
async function ideList(path){
  if(ideTreeCache.has(path)) return ideTreeCache.get(path);
  const items = await fsOp("list", [path]);
  items.sort((a,b)=>{
    if((a.kind==="directory") !== (b.kind==="directory")) return a.kind==="directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  ideTreeCache.set(path, items);
  return items;
}
async function ideLevelHtml(path, depth){
  const items = await ideList(path);
  if(!items.length) return depth === 0 ? '<div class="wv-tree-empty">（空文件夹）</div>' : "";
  let html = "";
  const show = items.slice(0, IDE_MAX_ITEMS);
  for(const it of show){
    const p = path ? path + "/" + it.name : it.name;
    const isDir = it.kind === "directory";
    const pl = 'style="padding-left:' + (6 + depth*14) + 'px"';
    if(isDir){
      const open = ideExpanded.has(p);
      html += '<div class="wv-tree-row dir'+(open?" open":"")+'" data-path="'+wvEsc(p)+'" data-dir="1" '+pl+'>'
        + '<span class="wv-chev'+(open?" open":"")+'">▸</span>'
        + wvIco(WV_ICO.folder)
        + '<span class="wv-tree-nm">'+wvEsc(it.name)+'</span></div>';
      if(open) html += await ideLevelHtml(p, depth+1);
    }else{
      const [txt, cls] = ideFileBadge(it.name);
      const mod = workChangedFiles.has(p);
      html += '<div class="wv-tree-row" data-path="'+wvEsc(p)+'" data-dir="0" '+pl+'>'
        + '<span class="wv-chev none"></span>'
        + '<span class="wv-ft '+cls+'">'+txt+'</span>'
        + '<span class="wv-tree-nm">'+wvEsc(it.name)+'</span>'
        + (mod ? '<span class="wv-mod-dot" title="本次任务已修改"></span>' : '')
        + '</div>';
    }
  }
  if(items.length > IDE_MAX_ITEMS) html += '<div class="wv-tree-more">…还有 ' + (items.length - IDE_MAX_ITEMS) + ' 项未显示</div>';
  return html;
}
async function renderIdeTree(){
  const tree = document.getElementById("wv-ide-tree"), wsName = document.getElementById("wv-ide-ws");
  if(!tree) return;
  if(!ideFsAvailable()){
    if(wsName) wsName.textContent = "";
    tree.innerHTML = '<div class="wv-tree-empty">选择工作区文件夹后，<br>这里会显示项目文件树</div>'
      + '<button class="wv-tree-pick" id="wv-tree-pick">📂 选择文件夹</button>';
    const pk = tree.querySelector("#wv-tree-pick");
    if(pk) pk.onclick = ()=> pickFolder();
    return;
  }
  if(wsName) wsName.textContent = FS_LABEL || "";
  tree.innerHTML = '<div class="wdloading">读取目录…</div>';
  try{
    tree.innerHTML = '<div class="wv-tree-root">'+wvIco(WV_ICO.folder)+'<span>'+wvEsc(FS_LABEL||"工作区")+'</span></div>' + await ideLevelHtml("", 0);
    tree.onclick = ideTreeClick;
  }catch(e){ tree.innerHTML = '<div class="wv-tree-empty">'+wvEsc(e.message||e)+'</div>'; }
}
async function ideTreeClick(e){
  const row = e.target.closest(".wv-tree-row");
  if(!row) return;
  const p = row.getAttribute("data-path") || "";
  if(row.getAttribute("data-dir") === "1"){
    if(ideExpanded.has(p)) ideExpanded.delete(p); else ideExpanded.add(p);
    renderIdeTree();
  }else{
    ideOpenFile(p);
  }
}
/* 多标签编辑器：与参考 IDE 一致——标签页、行号、语法着色、状态栏 */
let ideTabs = [];                       // 已打开的文件标签 [{path, name}]
let ideActivePath = null;
async function ideOpenFile(path){
  if(!ideTabs.find(t=>t.path === path)) ideTabs.push({path, name: path.split("/").pop()});
  ideActivePath = path;
  ideRenderTabs();
  const ed = document.getElementById("wv-editor"), body = document.getElementById("wv-ed-body");
  const wb = document.getElementById("wv-body");
  if(!ed || !body) return;
  ed.hidden = false;
  if(wb) wb.hidden = true;
  await ideLoadTab(path);
}
function ideRenderTabs(){
  const tabs = document.getElementById("wv-ed-tabs");
  if(!tabs) return;
  tabs.innerHTML = ideTabs.map(t=>{
    const [txt, cls] = ideFileBadge(t.name);
    const act = t.path === ideActivePath;
    const mod = workChangedFiles.has(t.path);
    return '<div class="wv-ed-tab'+(act?" active":"")+'" data-p="'+wvEsc(t.path)+'">'
      + '<span class="wv-ft '+cls+'">'+txt+'</span>'
      + '<span class="wv-ed-nm">'+wvEsc(t.name)+'</span>'
      + (mod ? '<span class="wv-mod-dot t" title="本次任务已修改"></span>' : '')
      + (act ? '<button class="wv-ed-x" title="关闭标签页">×</button>' : '')
      + '</div>';
  }).join("");
  tabs.querySelectorAll(".wv-ed-tab").forEach(el=>{
    const p = el.getAttribute("data-p") || "";
    el.onclick = e=>{
      if(e.target.classList.contains("wv-ed-x")) ideCloseTab(p);
      else if(p !== ideActivePath) ideOpenFile(p);
    };
  });
}
function ideCloseTab(p){
  const i = ideTabs.findIndex(t=>t.path === p);
  if(i < 0) return;
  ideTabs.splice(i, 1);
  if(ideActivePath === p){
    if(ideTabs.length){
      ideActivePath = ideTabs[Math.min(i, ideTabs.length-1)].path;
      ideRenderTabs(); ideLoadTab(ideActivePath);
      return;
    }
    ideCloseFile();
    return;
  }
  ideRenderTabs();
}
async function ideLoadTab(path){
  const body = document.getElementById("wv-ed-body"), stF = document.getElementById("wv-st-file"), stL = document.getElementById("wv-st-lines");
  const stLang = document.getElementById("wv-st-lang");
  if(!body) return;
  const name = path.split("/").pop();
  body.innerHTML = '<div class="wv-cl"><span class="wv-ln"></span><span class="wdloading">读取文件…</span></div>';
  try{
    const ext = (name.split(".").pop()||"").toLowerCase();
    let lineCount = 0;
    if(IDE_IMG_EXT.test(ext)){
      const b64 = await fsOp("readBase64", [path]);
      body.innerHTML = '<div class="wv-ed-imgwrap"><img class="wv-ed-img" alt="'+wvEsc(name)+'"></div>';
      body.querySelector("img").src = "data:image/" + (ext==="jpg"?"jpeg":ext) + ";base64," + b64;
      if(stF) stF.textContent = name;
      if(stL) stL.textContent = "";
      updateFileFormat("");
    }else{
      let t = await fsOp("read", [path]);
      if(t.length > 300000) t = t.slice(0, 300000) + "\n\n…（文件过大，仅显示前 30 万字符）";
      const lines = t.split("\n");
      lineCount = lines.length;
      if(lines.length > 4000){ lines.length = 4000; lines.push("…（仅显示前 4000 行）"); }
      body.innerHTML = lines.map((l,i)=>'<div class="wv-cl"><span class="wv-ln">'+(i+1)+'</span><span class="wv-lc">'+ideHi(l)+'</span></div>').join("");
      if(stF) stF.textContent = name + (ext ? " · " + ext.toUpperCase() : "");
      if(stL) stL.textContent = "行 " + lineCount;
      if(stLang) stLang.textContent = ({java:"Java",js:"JavaScript",ts:"TypeScript",vue:"Vue",html:"HTML",css:"CSS",json:"JSON",py:"Python",go:"Go",sql:"SQL",xml:"XML",md:"Markdown"})[ext] || (ext ? ext.toUpperCase() : "纯文本");
      updateFileFormat(t);
    }
    body.scrollTop = 0;
  }catch(e){
    body.innerHTML = '<div class="wv-cl"><span class="wdloading err">'+wvEsc(e.message||String(e))+'</span></div>';
    if(stF) stF.textContent = name;
    if(stL) stL.textContent = "";
  }
}
/* 轻量语法着色：字符串 / 注释 / 关键字 / 数字（占位符不含数字，防被数字规则污染） */
function ideHi(line){
  if(!line) return "&nbsp;";
  const slots = [];
  const mark = i=>"\u0001" + String.fromCharCode(0xE000 + i) + "\u0002";
  let s = wvEsc(line);
  s = s.replace(/(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;|'[^']*?')/g, m=>{
    slots.push('<span class="tok-str">'+m+'</span>'); return mark(slots.length-1);
  });
  s = s.replace(/((?:\/\/|#).*$)/, m=>{
    slots.push('<span class="tok-com">'+m+'</span>'); return mark(slots.length-1);
  });
  s = s.replace(/\b(function|return|const|let|var|if|else|elif|for|while|import|from|class|def|await|async|new|export|try|catch|except|finally|switch|case|break|continue|in|of|not|and|or|this|self|true|false|null|None|True|False|undefined)\b/g,
    '<span class="tok-kw">$1</span>');
  s = s.replace(/\b(0x[\da-fA-F]+|\d+(?:\.\d+)?)\b/g, '<span class="tok-num">$1</span>');
  s = s.replace(/\u0001([\uE000-\uF800])\u0002/g, (m,c)=>slots[c.charCodeAt(0)-0xE000]);
  return s || "&nbsp;";
}
function ideCloseFile(silent){
  ideTabs = []; ideActivePath = null;
  const ed = document.getElementById("wv-editor");
  if(ed) ed.hidden = true;
  const stF = document.getElementById("wv-st-file"), stL = document.getElementById("wv-st-lines");
  if(stF) stF.textContent = "就绪";
  if(stL) stL.textContent = "";
  if(!silent && typeof syncWorkDoc === "function") syncWorkDoc();
}
/* 终端面板：工具执行后由 chat-engine 回调，命令行 + 输出滚动（工作模式自动展开） */
function termLog(call, r){
  const term = document.getElementById("wv-ide-term"), body = document.getElementById("wv-term-body");
  if(!term || !body) return;
  const ok = r && r.ok && (r.exit === 0 || r.exit === undefined);
  const fsDesc = call && call.path
    ? (call.name || "").replace("fs_", "fs:") + " " + call.path + (call.name === "fs_write" ? "  (" + String(call.content || "").length + " 字符)" : "")
    : "";
  const cmdText = fsDesc || (call && (call.command || call.code || "")).toString().split("\n")[0].slice(0, 160) || (call && call.name) || "?";
  if(workMode){ term.hidden = false; term.classList.remove("min"); const tg = document.getElementById("wv-term-toggle"); if(tg) tg.textContent = "▾"; }
  const empty = body.querySelector(".wv-term-empty");
  if(empty) empty.remove();
  // 提示符跟随当前工作目录（cd 切换后回填的历史命令也要反映真实路径），
  // 不再写死为 D:\Strata\start World——否则会出现「当前目录：D:\Strata」却显示旧路径的矛盾。
  const psPath = (typeof termPromptPath === "function") ? termPromptPath()
    : ((typeof FS_LABEL !== "undefined" && FS_LABEL) ? "D:\\…\\" + FS_LABEL : "D:\\Strata\\start World");
  const line = document.createElement("div"); line.className = "wv-term-line";
  line.innerHTML = '<span class="wv-term-ps">PS '+wvEsc(psPath)+'&gt;</span> <span class="wv-term-cmd"></span><span class="wv-term-st '+(ok?"ok":"err")+'">'+(ok?"✓":"✗")+'</span>';
  line.querySelector(".wv-term-cmd").textContent = cmdText;
  const out = document.createElement("div");
  out.className = "wv-term-out" + (ok ? "" : " err");
  let txt = String((r && r.output || "") + (r && r.error ? "\n" + r.error : "")).trim();
  if(txt.length > 4000) txt = txt.slice(0, 4000) + "\n…（输出过长已截断）";
  out.textContent = txt || "(无输出)";
  body.appendChild(line); body.appendChild(out);
  while(body.children.length > 400) body.removeChild(body.firstChild);
  body.scrollTop = body.scrollHeight;
}
function syncWorkDoc(){
  const hero = document.getElementById("wv-hero"), body = document.getElementById("wv-body");
  if(!hero) return;
  const wzBtns = document.querySelectorAll(".wz-workzone");
  const hasFolder = (typeof FS_DIR !== "undefined" && (FS_DIR || FS_MEM));
  wzBtns.forEach(b=>{
    if(hasFolder){
      const nm = FS_LABEL || "文件夹";
      b.textContent = "📂 " + (nm.length > 12 ? nm.slice(0, 11) + "…" : nm);
      b.title = "工作区文件夹「" + nm + "」（" + (FS_MODE === "readwrite" ? "可读写" : "只读") + "）— 点击重新选择";
      b.classList.add("has-folder");
    }else{
      b.textContent = "📂 工作区";
      b.title = "选择本地文件夹作为工作区（可读写）";
      b.classList.remove("has-folder");
    }
  });
  syncWorkContext();
  const panel = document.getElementById("wv-taskpanel");
  const active = !!(taskInWork && panel && !panel.hidden);
  if(body) body.hidden = active;
  hero.hidden = active;
  if(!active) renderWorkHome();
  if(!hasFolder && typeof checkWorkRestore === "function") checkWorkRestore();   // 未挂载时检查是否有可恢复的上次工作区
  // IDE：文件树随工作区变化刷新；文件预览与任务面板互斥
  const treeKey = hasFolder ? (FS_LABEL || "mem") : "";
  if(syncWorkDoc.__treeKey !== treeKey){
    syncWorkDoc.__treeKey = treeKey;
    ideTreeCache.clear(); ideExpanded.clear();
    renderIdeTree();
  }
  const ed = document.getElementById("wv-editor");
  if(ed){
    ed.hidden = active || !ideActivePath;
    if(!ed.hidden && body) body.hidden = true;      // 预览打开时盖住工作首页
  }
}
function resetWorkView(){
  hideWorkTask();
  const wi = document.getElementById("work-input"); if(wi){ wi.value = ""; wi.focus(); }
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
    '<button class="ir-btn ir-mic" title="语音输入">◉</button>';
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
  initVoiceInput(row.querySelector(".ir-mic"), inputEl);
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

  // 豆包式顶部导航（精简）：新工作任务 / 新对话 / 工作 / AI 助手 / 更多…
  const nav = document.createElement("div"); nav.className = "snav";
  const NAV = [
    ["✎", "新工作任务", ()=>{ setMode("work"); resetWorkView(); }],
    ["✧", "新对话", ()=>{ setMode("chat"); newSession(); }],
    ["▦", "工作", ()=>setMode("work")],
    ["◫", "AI 助手", ()=>setMode("chat")],
    ["⋯", "更多", ()=>addError("文件/知识库/技能/定时任务：可在工作页底部功能行或对话输入框找到")],
  ];
  for(const [ico, label, fn] of NAV){
    const it = document.createElement("div"); it.className = "snav-item";
    it.innerHTML = '<span class="sni-ico">' + ico + '</span><span></span>';
    it.lastChild.textContent = label;
    it.onclick = fn;
    nav.appendChild(it);
  }
  side.appendChild(nav);

  // 豆包式「工作区」分组：最近选中的文件夹（带图标、可清除）
  const wslabel = document.createElement("div"); wslabel.className = "slabel ws-label"; wslabel.textContent = "工作区";
  side.appendChild(wslabel);
  const wslist = document.createElement("div"); wslist.className = "wslist"; wslist.id = "wslist";
  side.appendChild(wslist);

  // 「对话」分组：对话模式的会话固定挂在这里；工作任务会话在工作区树里（上一分组）
  const slabel = document.createElement("div"); slabel.className = "slabel"; slabel.textContent = "对话";
  side.appendChild(slabel);
  const slist = document.createElement("div"); slist.className = "slist"; slist.id = "slist";
  side.appendChild(slist);

  // 底部用户区（豆包式：头像 + 名称 + 设置）
  const user = document.createElement("div"); user.className = "sideuser";
  user.innerHTML = '<span class="su-avatar">影</span><span class="su-name">影子的光年</span>' +
    '<button class="su-set" title="设置 / 导出对话">⚙</button>';
  user.querySelector(".su-set").onclick = exportMd;
  side.appendChild(user);

  // 右侧「对话摘要」栏
  const summary = document.createElement("div"); summary.className = "summary"; summary.id = "summary";
  summary.innerHTML =
    '<div class="sum-head"><span class="sum-title">对话摘要</span><button class="sum-toggle" title="收起">›</button></div>' +
    '<div class="sum-body">' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>对话产物</span><span class="sum-add" title="上传文件">＋</span></div><div id="sum-artifacts"></div></div>' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>技能</span></div><div id="sum-skills"></div></div>' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>最近文件</span></div><div id="sum-files"></div></div>' +
      '<div class="sum-sec"><div class="sum-sec-h"><span>知识库</span><span class="sum-kb-n" id="sum-kb-n"></span></div><div id="sum-kb"></div></div>' +
    '</div>';
  const sumReopen = document.createElement("button"); sumReopen.className = "sum-reopen"; sumReopen.textContent = "☰ 摘要"; sumReopen.hidden = true;
  sumReopen.onclick = ()=>{ summary.classList.remove("collapsed"); sumReopen.hidden = true; };
  summary.querySelector(".sum-toggle").onclick = ()=>{ summary.classList.add("collapsed"); sumReopen.hidden = false; };
  summary.querySelector(".sum-add").onclick = ()=> document.getElementById("file")?.click();

  const kids = [...app.children];
  app.appendChild(side); app.appendChild(main); app.appendChild(summary); app.appendChild(sumReopen);
  kids.forEach(k=> main.appendChild(k));
  window.__renderSummary = renderSummary;
  if(typeof wvBackupRestore === "function") wvBackupRestore();   // 首屏：本地为空时用服务端落盘副本恢复（换浏览器/清缓存后）
  loadSessions(false);   // 显式声明初始化加载的是对话会话，不依赖 workMode 的赋值时序
  const cur = localStorage.getItem(SS_CUR);
  const s = sessions.find(x=>x.id === cur);
  if(s){ curSid = s.id; history = JSON.parse(JSON.stringify(s.history)); history.forEach(renderLoadedMessage);
    if(typeof restoreWorkArtifacts === "function") restoreWorkArtifacts(history, msgsEl); }
  tokSession = s && s.tok ? {in:s.tok.in||0, out:s.tok.out||0} : {in:0, out:0};
  setActiveExpert(s && s.expert ? s.expert : null, false);
  if(!history.length){ curSid = curSid || String(Date.now()); showEmpty(); }
  renderSessionList();
  renderWorkspaceList();
  renderSummary();
  if(typeof initSashes === "function") initSashes();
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
  // 对话产物：用户上传附件 + 已导入文件 + AI 通过 fs_write/fs_append/<<<FILE>>> 真实写入的文件。
  // 产物路径随会话历史的 __change 元数据持久化，刷新后仍可恢复；并合并当前会话的实时追踪表。
  const products = new Map();                       // key: 路径或附件名 -> {name, path, add, del}
  const putProduct = (key, name, path, add, del)=>{
    if(!key) return;
    const prev = products.get(key);
    products.set(key, {
      name: name || key, path: path || (prev && prev.path) || null,
      add: add || (prev && prev.add) || 0, del: del || (prev && prev.del) || 0
    });
  };
  for(const m of history){
    if(m.role === "user"){
      const t = typeof m.content === "string" ? m.content : (m.content||[]).filter(c=>c.type==="text").map(c=>c.text).join(" ");
      // 实际格式为 [附件 名字｜系统已完整读取…]，旧格式 [附件:名字] 也兼容
      const mm = t.match(/\[附件[：:\s]+[^\]]+\]/g) || [];
      mm.forEach(x=>{
        const n = x.replace(/^\[附件[：:\s]+/, "").replace(/\]$/, "").split(/[｜|]/)[0].trim();
        putProduct(n, n, null);
      });
    }else if(m.role === "assistant" && Array.isArray(m.tools)){
      for(const t of m.tools){
        const ch = t && t.result && t.result.__change;
        if(ch && ch.path) putProduct(ch.path, ch.path.split("/").pop(), ch.path, ch.add, ch.del);
      }
    }
  }
  if(typeof FS_MEM !== "undefined" && FS_MEM){
    for(const [p] of FS_MEM) putProduct(p, p.split("/").pop(), p);
  }
  if(typeof workChangedFiles !== "undefined"){
    for(const [p,v] of workChangedFiles) putProduct(p, p.split("/").pop(), p, v.add, v.del);
  }
  if(typeof genCodeFiles !== "undefined"){
    for(const [p,v] of genCodeFiles) putProduct(p, p.split("/").pop(), p, v.add, v.del);
  }
  const arts = [...products.values()].slice(0, 12);
  if(!arts.length){
    artEl.innerHTML = '<div class="sum-empty">对话中产生的文件会显示在这里</div>';
  }else{
    artEl.innerHTML = "";
    arts.forEach(it=>{
      const row = document.createElement("div"); row.className = "sum-item";
      const ext = (it.name.split(".").pop()||"").toLowerCase();
      const ico = /^(png|jpg|jpeg|gif|webp)$/.test(ext) ? "▧" : /^(pdf)$/.test(ext) ? "▤" : /^(xlsx?|csv)$/.test(ext) ? "▦" : "▤";
      row.innerHTML = '<span class="sum-ico">' + ico + '</span><span class="sum-txt"></span>'
        + ((it.add || it.del) ? '<span class="sum-sub">+' + it.add + ' -' + it.del + '</span>' : '');
      row.querySelector(".sum-txt").textContent = it.name;
      row.title = it.path ? it.path + ((it.add || it.del) ? "（+" + it.add + " -" + it.del + " 行）" : "")
        : it.name + "（上传附件）";
      row.onclick = ()=>{
        const p = it.path;
        if(!p){ fileEl?.click(); return; }
        if(!workMode && typeof setMode === "function") setMode("work");
        if(typeof genCodeFiles !== "undefined" && genCodeFiles.has(p)){
          genCodeActive = p;
          if(typeof showWorkTask === "function") showWorkTask();
          if(typeof wvTpTab === "function") wvTpTab("chat");
          if(typeof renderCodePreview === "function") renderCodePreview();
        }else if(typeof ideOpenFile === "function") ideOpenFile(p);
      };
      artEl.appendChild(row);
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
  // 知识库：localStorage 持久化，点击条目在新窗口查看完整正文与改动清单
  const kbEl = document.getElementById("sum-kb"), kbN = document.getElementById("sum-kb-n");
  if(kbEl){
    const items = kbItems();
    if(kbN) kbN.textContent = items.length ? items.length + " 条" : "";
    if(!items.length) kbEl.innerHTML = '<div class="sum-empty">点任务面板「☆ 存知识库」保存本次任务</div>';
    else{
      kbEl.innerHTML = items.slice(0,6).map((_,i)=>'<div class="sum-item" data-kb="'+i+'"><span class="sum-ico">▤</span><span class="sum-txt"></span></div>').join("");
      kbEl.querySelectorAll(".sum-item").forEach(el=>{
        const it = items[+el.getAttribute("data-kb")];
        el.querySelector(".sum-txt").textContent = it.title;
        el.title = it.title + " · " + new Date(it.ts).toLocaleString("zh-CN");
        el.onclick = ()=>{
          const w = window.open("", "_blank");
          if(!w) return;
          const pre = w.document.createElement("pre");
          pre.style.cssText = "white-space:pre-wrap;font:13px/1.6 Consolas,monospace;padding:24px";
          pre.textContent = "# " + it.title + "\n\n" + it.text + "\n\n--- 改动清单 ---\n"
            + (it.changes||[]).map(c=> c.path + "  +" + c.add + " -" + c.del + "  " + c.desc).join("\n");
          w.document.body.appendChild(pre);
        };
      });
    }
  }
}

/* ==================== 全页可拖拽分隔条（Sash） ====================
   全页布局：会话栏 | 主区 | 摘要栏；主区内：资源管理器 | 编辑区（对话+代码）；底部终端。
   每条分隔条拖拽实时改写 :root 上的 CSS 变量，localStorage 记住，双击复位。 */
const SASH_KEY = "ps.sash.v1";
const SASH_DEFS = [
  {key:"sidebar", axis:"x", varName:"--sb-w",        target:".sidebar",      min:180, max:460, def:250, unit:"px", invert:false, parent:".chatapp"},
  {key:"summary", axis:"x", varName:"--sum-w",       target:".summary",      min:220, max:520, def:286, unit:"px", invert:true,  parent:".chatapp"},
  {key:"ideside", axis:"x", varName:"--ide-side-w",  target:".wv-ide-side",  min:160, max:440, def:232, unit:"px", invert:true,  parent:".chatapp"},
  {key:"code",    axis:"x", varName:"--code-w",      target:".wv-tp-code",   min:20,  max:80,  def:50,  unit:"%",  invert:true,  parent:".chatapp"},
  {key:"term",    axis:"y", varName:"--term-h",      target:".wv-ide-term",  min:34,  max:520, def:188, unit:"px", invert:true,  parent:".chatapp"},
];
function sashStored(){
  try{ return JSON.parse(localStorage.getItem(SASH_KEY) || "{}"); }catch{ return {}; }
}
function sashApplyVar(d, val){
  const root = document.querySelector(d.parent) || document.documentElement;
  root.style.setProperty(d.varName, val + d.unit);
}
function sashRestore(){
  const saved = sashStored();
  for(const d of SASH_DEFS){
    const v = saved[d.key];
    if(v != null && !isNaN(Number(v))) sashApplyVar(d, Number(v));
  }
}
function initSashes(){
  const app = document.querySelector(".chatapp");
  if(!app) return;
  if(!app.__sashes) app.__sashes = {};
  sashRestore();
  for(const d of SASH_DEFS){
    if(app.__sashes[d.key]) continue;                 // 已挂载（可重复调用，供 shell / workview 两个初始化阶段）
    const target = document.querySelector(d.target);
    if(!target) continue;                              // 目标尚未创建：等下一次调用
    app.__sashes[d.key] = true;
    const sash = document.createElement("div");
    sash.className = "wv-sash"; sash.dataset.sash = d.key; sash.dataset.axis = d.axis;
    sash.title = "拖拽调整宽度 · 双击复位";
    // 插到目标元素紧邻位置：invert=true 表示分隔条在目标左侧/上侧（向左拖目标变大）
    if(d.invert) target.parentNode.insertBefore(sash, target);
    else target.parentNode.insertBefore(sash, target.nextSibling);
    let dragging = false, startPos = 0, startSize = 0, startPct = 0;
    const sizeOf = el => d.axis === "x" ? el.getBoundingClientRect().width : el.getBoundingClientRect().height;
    sash.addEventListener("pointerdown", e=>{
      if(target.classList.contains("min") || target.hidden) return;   // 折叠态不拖
      dragging = true; startPos = d.axis === "x" ? e.clientX : e.clientY;
      startSize = sizeOf(target);
      if(d.unit === "%"){
        const par = target.parentNode.getBoundingClientRect()[d.axis === "x" ? "width" : "height"];
        startPct = par ? startSize / par * 100 : d.def;
      }
      sash.classList.add("drag");
      document.body.classList.add("wv-resizing");
      document.body.dataset.axis = d.axis;
      try{ sash.setPointerCapture(e.pointerId); }catch{}
      e.preventDefault();
    });
    sash.addEventListener("pointermove", e=>{
      if(!dragging) return;
      const cur = d.axis === "x" ? e.clientX : e.clientY;
      const delta = cur - startPos;
      let v;
      if(d.unit === "%"){
        const par = target.parentNode.getBoundingClientRect()[d.axis === "x" ? "width" : "height"];
        v = par ? (startPct + (d.invert ? -delta : delta) / par * 100) : d.def;
        v = Math.max(d.min, Math.min(d.max, v));
        sashApplyVar(d, Math.round(v * 10) / 10);
      }else{
        v = startSize + (d.invert ? -delta : delta);
        v = Math.max(d.min, Math.min(d.max, v));
        sashApplyVar(d, Math.round(v));
      }
    });
    const end = ()=>{
      if(!dragging) return;
      dragging = false; sash.classList.remove("drag");
      document.body.classList.remove("wv-resizing"); delete document.body.dataset.axis;
      const saved = sashStored();
      const cur = getComputedStyle(target)[d.axis === "x" ? "width" : "height"];
      const num = parseFloat(cur);
      if(!isNaN(num)){
        saved[d.key] = d.unit === "%" ? Math.round(num) : num;   // % 存比例；拖拽后由 getComputedStyle 需换算
        if(d.unit === "%"){
          const par = target.parentNode.getBoundingClientRect()[d.axis === "x" ? "width" : "height"];
          saved[d.key] = par ? Math.round(num / par * 1000) / 10 : d.def;
        }
        try{ localStorage.setItem(SASH_KEY, JSON.stringify(saved)); }catch{}
      }
    };
    sash.addEventListener("pointerup", end);
    sash.addEventListener("pointercancel", end);
    sash.addEventListener("dblclick", ()=>{
      sashApplyVar(d, d.def);
      const saved = sashStored(); delete saved[d.key];
      try{ localStorage.setItem(SASH_KEY, JSON.stringify(saved)); }catch{}
    });
  }
}

/* ==================== 交互式控制台（在终端里直接运行项目） ====================
   命令在你选择的目标上真实执行：本机探针（你的电脑）或服务端 /api/exec。
   与 AI 任务的工具执行完全隔离（独立 AbortController），Ctrl+C 只终止终端命令。 */
let termCwd = null;                 // 延迟到 initTerminal 初始化（脚本加载顺序：workDir 在此文件之后定义）
let termHist = [], termHistIdx = 0;
let termTarget = null;              // auto | client | server
let termShellMode = "powershell";   // powershell | cmd —— 真正调用的本机 shell 引擎
let termCtrl = null;

/* 终端固定为本机 Windows PowerShell / cmd：只控制这台电脑，不连服务端。
   （AI 任务里的 exec 工具仍可按需走服务端，这是两回事；这里仅指手动命令窗。） */
function termIsClient(){ return true; }
function termShellName(){ return termShellMode === "cmd" ? "Command Prompt" : "Windows PowerShell"; }
function termShellExe(){ return termShellMode === "cmd" ? "cmd.exe" : "powershell.exe"; }
function termTargetLabel(){ return termShellName(); }
/* 桌面壳已移除：本机命令统一走常驻本机 8095 的 /api/exec（服务端在本机 subprocess 执行，等价于控制本机）。 */
function termIsDesktop(){ return false; }
/* 本机终端就绪 = 8095 服务在跑（由顶部会话健康检测保证）；不再依赖探针。 */
function termProbeReady(){ return true; }
function termProbeHint(){ return "本机执行接口 /api/exec 不可达，请确认 8095 后端服务在运行。"; }
function termCwdPersist(){ try{ localStorage.setItem("ps.term.cwd", termCwd || ""); }catch{} }
function termWorkRoot(){
  // 已选中的文件夹优先：浏览器授权只给文件夹名，fsPath 绑定里存的是它的本机真实路径。
  if(typeof fsBoundRoot === "function"){ const p = fsBoundRoot(); if(p) return p; }
  return (typeof workDir !== "undefined" && workDir && workDir !== ".") ? workDir : "D:\\Strata\\start World";
}
function termPromptPath(){ return termCwd && termCwd !== "." ? termCwd : termWorkRoot(); }
/* 归一化路径：/ → \，折叠重复斜杠，去尾部斜杠，去引号。像 cmd 一样容忍混用分隔符。 */
function termNormPath(p){
  let s = String(p == null ? "" : p).trim();
  if(s.length >= 2 && ((s[0] === '"' && s[s.length-1] === '"') || (s[0] === "'" && s[s.length-1] === "'")))
    s = s.slice(1, -1);
  s = s.replace(/\//g, "\\");                 // 统一分隔符
  const unc = s.indexOf("\\\\") === 0;        // UNC 网络路径 \\server\share
  s = s.replace(/\\{2,}/g, "\\");
  if(unc) s = "\\\\" + s.replace(/^\\+/, "");
  if(!/^[a-zA-Z]:\\$/.test(s)) s = s.replace(/\\+$/, ""); // 保留盘符根尾斜杠
  return s;
}
/* 把（可能相对的）路径按当前目录解析成绝对路径，支持 . .. 盘符、UNC、绝对路径。 */
function termResolveCD(raw){
  let p = termNormPath(raw);
  if(!p) return termWorkRoot();
  if(p === "~") return termWorkRoot();
  if(/^[a-zA-Z]:$/.test(p)) return p + "\\";            // D: → D:\
  if(/^[a-zA-Z]:\\/.test(p)) return p;                  // 绝对路径 D:\...
  if(p.indexOf("\\\\") === 0) return p;                 // UNC
  const base = termCwd.replace(/\\+$/, "");
  const parts = base.split("\\");
  for(const seg of p.split("\\")){
    if(!seg || seg === ".") continue;
    if(seg === ".."){ parts.pop(); continue; }
    parts.push(seg);
  }
  let out = parts.join("\\");
  if(/^[a-zA-Z]:$/.test(out)) out += "\\";
  return out || "\\";
}
/* 静默执行通道（供 cd 校验 / Tab 补全用）：统一走常驻本机 8095 的 /api/exec。
   返回 {ok, exit, output, error}，不可用时抛出由调用方 catch。 */
async function termRunSilent(command, cwd, shell, timeout){
  const url = AGENT + "/api/exec";
  const payload = {command, timeout: timeout || 30, cwd: cwd || termCwd || termWorkRoot()};
  const r = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify(payload), signal: AbortSignal.timeout(8000)});
  return await r.json();
}
/* 向执行目标探测目录是否存在。存在 true，明确不存在 false，探测不可用 null。 */
async function termDirExists(path){
  // PowerShell：用一个不会和路径内容冲突的哨兵串报告结果
  // 用绝对路径直接探测，不先 Set-Location 到工作区根目录：
  // 工作区根目录（如 D:\Strata\start World）在当前盘符不可达时会让整条命令失败，
  // 导致明明能切换的目录被误报「执行目标未响应」。
  const probe = "$__p=" + JSON.stringify(path) + "; if(Test-Path -LiteralPath $__p -PathType Container){'__WVDIR_OK__'}else{'__WVDIR_NO__'}";
  const j = await termRunSilent(probe, termCwd, "powershell", 30);
  const txt = String(j.output || "") + String(j.error || "");
  if(txt.indexOf("__WVDIR_OK__") >= 0) return true;
  if(txt.indexOf("__WVDIR_NO__") >= 0) return false;
  return null;
}
/* 像 cmd 一样切换目录：解析 + 存在性校验；失败保持原目录并报错。 */
async function termCD(raw){
  const target = termResolveCD(raw);
  let exists = null;
  try{ exists = await termDirExists(target); }catch{}
  if(exists === false){
    termPrint("系统找不到指定的路径：" + target + "（目录未改变）", "wv-term-err");
    return false;
  }
  // 探测不可用（本机探针未响应）时像 cmd 一样安静切换，不再用警告打扰用户
  termCwd = target;
  termCwdPersist(); termUpdatePrompt();
  termPrint("当前目录：" + termPromptPath());
  return true;
}
function termUpdatePrompt(){
  const el = document.getElementById("wv-term-ps");
  if(el) el.textContent = (termShellMode === "cmd" ? "" : "PS ") + termPromptPath() + ">";
  const t = document.getElementById("wv-term-title");
  if(t) t.textContent = termShellName() + " ⌄";
}
/* UTF-8 字符串 → base64（btoa 只支持 Latin-1，中文需先经 TextEncoder）。 */
function wvUtf8B64(s){
  const bytes = new TextEncoder().encode(String(s));
  let bin = "";
  for(const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
/* 切换本机 shell 引擎：cmd.exe ⇄ powershell.exe（只影响手动命令窗，绝不切到服务端）。 */
function termSwitchShell(){
  termShellMode = termShellMode === "cmd" ? "powershell" : "cmd";
  try{ localStorage.setItem("ps.term.shell", termShellMode); }catch{}
  termUpdatePrompt();
  termPrint("● 已切换到本机 " + termShellName() + "（" + termShellExe() + "）——命令将真正由它执行", "wv-term-hint");
}
function termPrint(text, cls){
  const body = document.getElementById("wv-term-body");
  if(!body) return;
  const empty = body.querySelector(".wv-term-empty"); if(empty) empty.remove();
  const out = document.createElement("div");
  out.className = "wv-term-out" + (cls ? " " + cls : "");
  out.textContent = text;
  body.appendChild(out);
  while(body.children.length > 500) body.removeChild(body.firstChild);
  body.scrollTop = body.scrollHeight;
}
function termPrintCmd(cmd){
  const body = document.getElementById("wv-term-body");
  if(!body) return;
  const empty = body.querySelector(".wv-term-empty"); if(empty) empty.remove();
  const line = document.createElement("div"); line.className = "wv-term-line";
  line.innerHTML = '<span class="wv-term-ps">' + (termShellMode === "cmd" ? "" : "PS ") + wvEsc(termPromptPath()) + '&gt;</span> <span class="wv-term-cmd"></span>';
  line.querySelector(".wv-term-cmd").textContent = cmd;
  body.appendChild(line);
  while(body.children.length > 500) body.removeChild(body.firstChild);
  body.scrollTop = body.scrollHeight;
}
/* Tab 补全：查询当前目录下匹配输入前缀的文件/子目录，唯一则补全，多个则列出候选。 */
async function termTabComplete(){
  const input = document.getElementById("wv-term-cmd");
  if(!input || input.dataset.busy === "1") return;
  const val = input.value;
  const m = val.match(/(?:^|\s)([^\s]*)$/);          // 取最后一个 token（简化：不支持引号内空格补全）
  if(!m) return;
  const frag = m[1];
  const slash = Math.max(frag.lastIndexOf("\\"), frag.lastIndexOf("/"));
  const dirPart = slash >= 0 ? frag.slice(0, slash + 1) : "";
  const namePart = slash >= 0 ? frag.slice(slash + 1) : frag;
  const base = dirPart ? termResolveCD(dirPart) : termCwd;
  let entries = [];
  try{
    const probe = "$__d=" + JSON.stringify(base) + "; Get-ChildItem -LiteralPath $__d -Force -ErrorAction SilentlyContinue | ForEach-Object { if($_.PSIsContainer){$_.Name+'\\'}else{$_.Name} }";
    const j = await termRunSilent(probe, base, "powershell", 30);
    entries = String(j.output || "").split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  }catch{}
  const matches = entries.filter(x=> x.toLowerCase().indexOf(namePart.toLowerCase()) === 0);
  if(!matches.length) return;
  const head = val.slice(0, val.length - namePart.length);
  if(matches.length === 1){
    input.value = head + matches[0];
  }else{
    let common = matches[0];
    for(const x of matches){ while(common && x.toLowerCase().indexOf(common.toLowerCase()) !== 0) common = common.slice(0, -1); }
    if(common.length > namePart.length) input.value = head + common;
    termPrintCmd(val);
    termPrint(matches.join("   "), "wv-term-hint");
  }
  input.focus();
}
function termSwitchTarget(){
  // 不再切换目标：本机终端只控制这台电脑。点标题改为切换 shell 引擎。
  termSwitchShell();
}
const TERM_HELP = [
  "本机终端 · 真正调用 cmd.exe / powershell.exe（只控制这台电脑，不能控制服务端）",
  "  shell             切换 Shell：Windows PowerShell ⇄ Command Prompt",
  "  help              显示本帮助",
  "  clear / cls       清空终端",
  "  pwd               显示当前目录",
  "  cd <目录>         切换目录（支持 .. / 绝对路径 / 盘符 / 含空格用引号）",
  "  cd                回到工作区根目录    cd ~ 同效",
  "  dir / ls          列出当前目录内容",
  "  Tab               补全当前目录下的文件名 / 子目录",
  "  <任意命令>        如 npm run dev / mvn spring-boot:run / python app.py",
  "  ↑ / ↓             浏览历史命令    Ctrl+C 终止正在运行的命令",
  "提示：点标题「Windows PowerShell ⌄」可切换 cmd / PowerShell。",
  "命令由常驻本机 8095 服务在本机执行（请确认服务在运行）。"
].join("\n");

async function termExec(raw){
  const cmd = String(raw || "").trim();
  if(!cmd) return;
  const input = document.getElementById("wv-term-cmd"), runBtn = document.getElementById("wv-term-run");
  if(input && input.dataset.busy === "1"){ termPrint("有命令正在运行，请按 Ctrl+C 停止后再执行。", "wv-term-err"); return; }
  termPrintCmd(cmd);
  termHist.push(cmd); termHistIdx = termHist.length;
  if(input) input.value = "";
  const low = cmd.toLowerCase();
  if(low === "help" || low === "?"){ termPrint(TERM_HELP, "wv-term-hint"); return; }
  if(low === "clear" || low === "cls"){ const b = document.getElementById("wv-term-body"); if(b) b.innerHTML = ""; return; }
  if(low === "pwd"){ termPrint(termPromptPath()); return; }
  if(low === "shell" || low === "sh"){ termSwitchShell(); return; }  // cmd ⇄ PowerShell 切换
  if(low === "target"){ termSwitchTarget(); return; }                 // 兼容旧命令：切到 shell 切换
  if(low === "cd" || low === "cd ~"){ await termCD("~"); return; }   // cd 无参数 / ~ → 工作区根目录
  const cdM = cmd.match(/^cd\s+(.+)$/i);
  if(cdM){ await termCD(cdM[1]); return; }

  // 本机终端：统一走常驻本机 8095 的 /api/exec。
  if(!termProbeReady()){ termPrint("✗ 本机终端未就绪：" + termProbeHint(), "wv-term-err"); return; }

  if(input) input.dataset.busy = "1";
  if(runBtn){ runBtn.disabled = true; runBtn.textContent = "运行中…"; }
  termCtrl = new AbortController();
  const sig = termCtrl.signal;
  termPrint("⏳ 正在你的电脑上用 " + termShellExe() + " 执行…", "wv-term-hint");
  try{
    // 桌面壳已移除：统一经常驻本机 8095 的 /api/exec，服务端在本机 subprocess 执行。
    const prefix = "Set-Location -LiteralPath '" + termCwd.replace(/'/g, "''") + "'; ";
    let fullCmd;
    if(termShellMode === "cmd"){
      const b64 = wvUtf8B64(cmd);
      fullCmd = prefix +
        "$__c=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('" + b64 + "')); " +
        "$global:LASTEXITCODE=0; & cmd.exe /d /s /c $__c 2>&1 | Out-String; " +
        "if($LASTEXITCODE -ne 0){ exit $LASTEXITCODE }";
    }else{
      fullCmd = prefix + cmd;
    }
    const url = AGENT + "/api/exec";
    const payload = {command: fullCmd, timeout: 300, cwd: termCwd};
    const combined = (window.AbortSignal && AbortSignal.timeout && AbortSignal.any)
      ? AbortSignal.any([sig, AbortSignal.timeout(310000)]) : sig;
    const r = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(payload), signal: combined});
    j = await r.json();
    const ok = j.ok && (j.exit === 0 || j.exit == null);
    let txt = String((j.output || "") + (j.error ? "\n[error] " + j.error : "")).trim();
    if(txt.length > 20000) txt = txt.slice(0, 20000) + "\n…（输出过长已截断）";
    termPrint(txt || ("(命令完成，无输出 · exit " + (j.exit == null ? "?" : j.exit) + ")"), ok ? "" : "wv-term-err");
  }catch(e){
    if(sig.aborted) termPrint("^C 已终止命令", "wv-term-err");
    else termPrint("执行失败：" + (e.message || e) + "（确认 8095 后端服务在运行）", "wv-term-err");
  }finally{
    if(input){ delete input.dataset.busy; input.focus(); }
    if(runBtn){ runBtn.disabled = false; runBtn.textContent = "↵ 运行"; }
    termCtrl = null;
  }
}

function initTerminal(){
  const input = document.getElementById("wv-term-cmd");
  if(!input || input.__termReady) return;
  input.__termReady = true;
  termTarget = (()=>{ try{ return localStorage.getItem("ps.term.target") || "auto"; }catch{ return "auto"; } })();
  termShellMode = (()=>{ try{ return localStorage.getItem("ps.term.shell") === "cmd" ? "cmd" : "powershell"; }catch{ return "powershell"; } })();
  // 恢复上次 cd 切换后的目录；但已绑定工作区文件夹时必须以它为准（旧的 ps.term.cwd 可能是默认目录）
  const bound = (typeof fsBoundRoot === "function") ? fsBoundRoot() : "";
  termCwd = bound || (()=>{ try{ const s = localStorage.getItem("ps.term.cwd"); if(s) return s; }catch{}
    return termWorkRoot(); })();
  termUpdatePrompt();
  const runBtn = document.getElementById("wv-term-run");
  if(runBtn) runBtn.onclick = ()=> termExec(input.value);
  input.addEventListener("keydown", e=>{
    if(e.key === "Enter"){ e.preventDefault(); termExec(input.value); }
    else if(e.key === "Tab"){ e.preventDefault(); termTabComplete(); }
    else if(e.key === "ArrowUp"){ e.preventDefault(); if(termHistIdx > 0) termHistIdx--; input.value = termHist[termHistIdx] || ""; }
    else if(e.key === "ArrowDown"){ e.preventDefault(); if(termHistIdx < termHist.length - 1) termHistIdx++; else termHistIdx = termHist.length; input.value = termHist[termHistIdx] || ""; }
    else if(e.key === "c" && e.ctrlKey){ e.preventDefault(); if(termCtrl) termCtrl.abort(); }
  });
  const title = document.getElementById("wv-term-title");
  if(title){ title.style.cursor = "pointer"; title.title = "点击切换本机 Shell：Command Prompt ⇄ Windows PowerShell（只控制这台电脑）"; title.onclick = termSwitchShell; }
}

/* ==================== 终端四标签：终端 / 问题 / 输出 / 调试控制台 ====================
   四个标签都是真实面板：问题扫描当前打开文件中的 TODO/FIXME 与调试语句；
   输出汇总终端历史输出；调试控制台显示运行时状态并支持表达式求值。 */
let wvTermView = "terminal";
let wvProblems = [];
function wvTermTab(view){
  wvTermView = view;
  const body = document.getElementById("wv-term-body"), input = document.getElementById("wv-term-input");
  if(body) body.hidden = view !== "terminal";
  if(input) input.hidden = view !== "terminal";
  for(const [k, id] of [["problems","wv-term-pane-problems"],["output","wv-term-pane-output"],["debug","wv-term-pane-debug"]]){
    const p = document.getElementById(id); if(p) p.hidden = view !== k;
  }
  document.querySelectorAll(".wv-term-head [data-vt]").forEach(b=> b.classList.toggle("active", b.getAttribute("data-vt") === view));
  if(view === "problems") renderProblems();
  else if(view === "output") renderTermOutput();
  else if(view === "debug") renderDebugConsole();
}
async function renderProblems(){
  const box = document.getElementById("wv-term-pane-problems"); if(!box) return;
  const sources = [];
  for(const [p, v] of genCodeFiles) sources.push([p, String(v.content || "")]);
  if(ideActivePath && !genCodeFiles.has(ideActivePath) && typeof fsOp === "function"){
    try{ sources.push([ideActivePath, String(await fsOp("read", [ideActivePath]) || "")]); }catch{}
  }
  wvProblems = [];
  const RE = /\b(TODO|FIXME|XXX|HACK)\b|\b(debugger)\b|(console\.log\s*\()/g;
  for(const [p, text] of sources){
    String(text).split("\n").forEach((line, i)=>{
      RE.lastIndex = 0;
      let m;
      while((m = RE.exec(line))){
        wvProblems.push({path:p, line:i+1, kind:m[1] || m[2] || "console.log", text:line.trim().slice(0,160)});
      }
    });
  }
  if(!wvProblems.length){
    box.innerHTML = '<div class="wv-term-pane-empty">✓ 当前打开的文件中没有 TODO / FIXME / 调试语句</div>';
  }else{
    box.innerHTML = '<div class="wv-prob-head">检测到 ' + wvProblems.length + ' 项 · 来自已打开的项目文件与 AI 生成代码</div>'
      + wvProblems.map((x,i)=>{
        const warn = /^(TODO|FIXME|XXX|HACK)$/.test(x.kind);
        return '<div class="wv-prob-row" data-i="'+i+'"><span class="wv-prob-mark '+(warn?"warn":"info")+'">'+(warn?"⚠":"ⓘ")+'</span>'
          + '<span class="wv-prob-file">'+wvEsc(x.path.split("/").pop())+':'+x.line+'</span>'
          + '<span class="wv-prob-txt">'+wvEsc(x.kind)+' · '+wvEsc(x.text)+'</span></div>';
      }).join("");
    box.querySelectorAll(".wv-prob-row").forEach(el=> el.onclick = async ()=>{
      const x = wvProblems[+el.getAttribute("data-i")]; if(!x) return;
      if(genCodeFiles.has(x.path)){
        genCodeActive = x.path; renderCodePreview();
        const row = document.querySelectorAll("#wv-tp-code-body .wv-cl")[x.line-1];
        if(row) row.scrollIntoView({block:"center"});
      }else if(typeof ideOpenFile === "function"){
        await ideOpenFile(x.path);
        const row = document.querySelectorAll("#wv-ed-body .wv-cl")[x.line-1];
        if(row) row.scrollIntoView({block:"center"});
      }
    });
  }
  updateStatusBar();
}
function renderTermOutput(){
  const box = document.getElementById("wv-term-pane-output"); if(!box) return;
  const body = document.getElementById("wv-term-body");
  const lines = body ? [...body.querySelectorAll(".wv-term-out")].map(e=>e.textContent) : [];
  box.innerHTML = lines.length
    ? '<div class="wv-prob-head">工具命令与终端输出（共 '+lines.length+' 条）</div>'
      + lines.map(t=>'<pre class="wv-out-row">'+wvEsc(t)+'</pre>').join("")
    : '<div class="wv-term-pane-empty">还没有输出。运行命令或让 AI 执行工具后，输出会显示在这里。</div>';
}
function renderDebugConsole(){
  const box = document.getElementById("wv-term-pane-debug"); if(!box) return;
  const rows = [
    ["执行目标", termTargetLabel ? termTargetLabel() : "服务端"],
    ["当前目录", termPromptPath ? termPromptPath() : "—"],
    ["工作区", (typeof FS_LABEL !== "undefined" && FS_LABEL) || "未选择"],
    ["改动文件", workChangedFiles.size + " 个"],
    ["代码预览", genCodeFiles.size + " 个"],
    ["打开文件", ideActivePath || "无"]
  ];
  box.innerHTML = '<div class="wv-dbg-state">'+rows.map(([k,v])=>'<div><span>'+wvEsc(k)+'</span><b>'+wvEsc(v)+'</b></div>').join("")+'</div>'
    + '<div class="wv-dbg-line"><span>›</span><input id="wv-dbg-expr" spellcheck="false" placeholder="输入 JavaScript 表达式并回车求值，例如 1+1"></div>'
    + '<pre class="wv-dbg-out">调试控制台已就绪。</pre>';
  const input = box.querySelector("#wv-dbg-expr"), out = box.querySelector(".wv-dbg-out");
  input.onkeydown = e=>{
    if(e.key !== "Enter") return;
    e.preventDefault();
    const expr = input.value.trim(); if(!expr) return;
    try{
      const val = Function('"use strict"; return (' + expr + ')')();
      out.textContent = "› " + expr + "\n" + (typeof val === "string" ? val : JSON.stringify(val, null, 2));
    }catch(err){ out.textContent = "› " + expr + "\n✗ " + (err && err.message || err); }
    input.value = "";
  };
}

/* ==================== 语音输入（Web Speech API，Chrome / Edge） ==================== */
function initVoiceInput(btn, input){
  if(!btn || !input) return;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!SR){
    btn.classList.add("off"); btn.title = "当前浏览器不支持语音输入（请用 Chrome / Edge）";
    btn.onclick = ()=> addError("当前浏览器不支持语音输入，请使用 Chrome / Edge，或用键盘输入");
    return;
  }
  let rec = null, active = false;
  btn.title = "点击开始语音输入，再次点击结束";
  btn.onclick = ()=>{
    if(active){ try{ rec && rec.stop(); }catch{} return; }
    try{
      rec = new SR();
      rec.lang = "zh-CN"; rec.continuous = true; rec.interimResults = true;
      const base = input.value ? input.value.replace(/\s+$/, "") + " " : "";
      let finalText = "";
      rec.onresult = e=>{
        let interim = "";
        for(let i = e.resultIndex; i < e.results.length; i++){
          const r = e.results[i];
          if(r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
        }
        input.value = base + finalText + interim;
        input.dispatchEvent(new Event("input"));
      };
      rec.onerror = e=>{
        active = false; btn.classList.remove("on"); btn.textContent = "◉";
        addError("语音识别失败：" + (e.error || "未知错误"));
      };
      rec.onend = ()=>{ active = false; btn.classList.remove("on"); btn.textContent = "◉"; try{ input.focus(); }catch{} };
      rec.start(); active = true; btn.classList.add("on"); btn.textContent = "■";
      addError("🎙 正在聆听…再次点击麦克风结束");
    }catch(e){ addError("无法启动语音输入：" + (e.message || e)); }
  };
}

/* ==================== 知识库（localStorage 真实持久化） ==================== */
const KB_KEY = "ps.kb.v1";
function kbItems(){
  try{ const a = JSON.parse(localStorage.getItem(KB_KEY) || "[]"); return Array.isArray(a) ? a : []; }catch{ return []; }
}
function saveToKnowledge(){
  const msgs = Array.isArray(history) ? history : [];
  const userText = msgs.find(m => m.role === "user");
  const last = [...msgs].reverse().find(m => m.role === "assistant" && typeof m.content === "string" && m.content.trim());
  const title = String((userText && userText.content) || "未命名任务").replace(/^\[[^\]]+\][\s\S]*$/, "").slice(0, 60);
  const {add, del} = changedTotals();
  const item = {
    id: "kb" + Date.now(), ts: Date.now(), title,
    text: String((last && last.content) || "").slice(0, 12000),
    changes: [...workChangedFiles.entries()].map(([p,v]) => ({path:p, add:v.add, del:v.del, desc:changeDesc(p,v)})),
    add, del
  };
  const all = kbItems(); all.unshift(item);
  try{ localStorage.setItem(KB_KEY, JSON.stringify(all.slice(0, 100))); }
  catch(e){ addError("知识库保存失败：" + (e.message || e)); return; }
  addError("已保存到知识库：「" + (title || "未命名任务") + "」（共 " + Math.min(all.length, 100) + " 条）");
  if(typeof renderSummary === "function") renderSummary();
}

/* ==================== 状态栏真实数据 ==================== */
function bindCaretStatus(body){
  if(!body || body.__caretBound) return;
  body.__caretBound = true;
  body.addEventListener("click", e=>{
    const row = e.target.closest(".wv-cl"); if(!row) return;
    const ln = row.querySelector(".wv-ln"); if(!ln || !ln.textContent) return;
    let col = 1;
    const lc = row.querySelector(".wv-lc");
    if(lc && document.caretRangeFromPoint){
      try{
        const r = document.caretRangeFromPoint(e.clientX, e.clientY);
        if(r && lc.contains(r.startContainer)){
          const pre = document.createRange(); pre.selectNodeContents(lc); pre.setEnd(r.startContainer, r.startOffset);
          col = pre.toString().length + 1;
        }
      }catch{}
    }
    const el = document.getElementById("wv-st-lncol");
    if(el) el.textContent = "行 " + ln.textContent + ", 列 " + col;
  });
}
function updateFileFormat(text){
  const ind = document.getElementById("wv-st-indent"), enc = document.getElementById("wv-st-enc"), eol = document.getElementById("wv-st-eol");
  const s = String(text || "");
  if(ind) ind.textContent = /\t/.test(s) ? "Tab: 4" : "空格: 2";
  if(enc) enc.textContent = s.charCodeAt(0) === 0xFEFF ? "UTF-8 BOM" : "UTF-8";
  if(eol) eol.textContent = /\r\n/.test(s) ? "CRLF" : "LF";
}
async function updateStatusBar(){
  const prob = document.getElementById("wv-st-prob");
  if(prob){
    const warn = wvProblems.filter(x => /^(TODO|FIXME|XXX|HACK)$/.test(x.kind)).length;
    prob.textContent = "⊗ 0 ⚠ " + warn + (wvProblems.length > warn ? " ⓘ " + (wvProblems.length - warn) : "");
  }
  const branch = document.getElementById("wv-st-branch");
  if(branch){
    if(typeof fsOp === "function" && typeof FS_DIR !== "undefined" && FS_DIR){
      try{
        const head = await fsOp("read", [".git/HEAD"]);
        const m = String(head).match(/ref:\s*refs\/heads\/([^\s]+)/);
        branch.textContent = "⑂ " + (m ? m[1] : String(head).trim().slice(0, 24));
      }catch{ branch.textContent = "⑂ —"; }
    }else branch.textContent = "⑂ —";
  }
}

