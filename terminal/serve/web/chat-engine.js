/* chat-engine.js — 从 chat.js 拆分出的模块（经典 script，保持全局作用域，按 index.html 顺序加载） */
/* ---------- 上下文自动压缩（256K 窗口，55% 触发，压到约 24K）----------
   对话历史逐轮 append 会逼近引擎上下文上限。达阈值时把较早历史序列化 → 独立非流式请求让模型
   写中文摘要（不进 history、不计前端账本、不显示气泡；服务端权威账本会记录这次真实消耗）→
   用「摘要消息 + 最近若干轮原文」替换 history，压到约 24K，再落盘。摘要失败则降级为硬截断，
   保证后续请求仍能继续。ctxCompacting 防并发/重复摘要。 */
const CTX_WINDOW = 262144;                 // 与 strata-gyro-gyro-s.json --max-context 一致
const CTX_COMPACT_AT = 0.55;               // 55% 触发（约 144K）：更早压缩，长会话维持高专家缓存命中率与生成速度
const CTX_COMPACT_KEEP = 6;                // 最近保留的原文消息条数（一问一答算 2 条 → 3 轮）
const CTX_TARGET_TOK = 24000;              // 压缩后目标上限（比 16K 保留更多细节）
let ctxCompacting = false;
function historyTokens(){
  return estTokens(history.map(m=>typeof m.content==="string"?m.content:
    (Array.isArray(m.content)?m.content.map(c=>c.text||"").join(""):"")).join("\n"));
}
/* 压缩过程可视化卡片：进行中 spinner + 阶段文字 + 流动进度条；完成后转绿勾并显示
   before→after token 对比，4.5s 后自动收成一行（点击可展开/收起）。data-state: running|done|fail。
   插在当前 AI 气泡之前——用户消息之后、模型回复之前，视觉顺序符合「先整理上下文再作答」。 */
function showCompactCard(before, anchorBubble){
  const card = document.createElement("div");
  card.className = "ctx-compact";
  card.setAttribute("data-state", "running");
  card.innerHTML =
    '<div class="ctx-ic"><span class="ctx-spin"></span></div>' +
    '<div class="ctx-body">' +
      '<div class="ctx-head"><span class="ctx-title">正在压缩上下文</span><span class="ctx-pct">' + Math.round(before/CTX_WINDOW*100) + '% 已满</span></div>' +
      '<div class="ctx-stage">正在分析对话历史…</div>' +
      '<div class="ctx-track"><div class="ctx-fill"></div></div>' +
      '<div class="ctx-foot"><span class="ctx-from">' + fmtTok(before) + ' tok</span><span class="ctx-arrow">→</span><span class="ctx-to">' + fmtTok(CTX_TARGET_TOK) + ' tok</span><span class="ctx-detail">目标上限</span></div>' +
    '</div>';
  const host = activeMsgsEl();
  const anchor = anchorBubble && anchorBubble.closest ? anchorBubble.closest(".msg") : null;
  if(anchor && anchor.parentNode === host) host.insertBefore(card, anchor);
  else host.appendChild(card);
  toBottom();
  const stageEl = card.querySelector(".ctx-stage");
  const icEl = card.querySelector(".ctx-ic");
  const pctEl = card.querySelector(".ctx-pct");
  const detailEl = card.querySelector(".ctx-detail");
  const toEl = card.querySelector(".ctx-to");
  const titleEl = card.querySelector(".ctx-title");
  let minTimer = null;
  return {
    setStage(txt){ if(stageEl) stageEl.textContent = txt; },
    finish(ok, after, keep){
      card.setAttribute("data-state", ok ? "done" : "fail");
      if(icEl) icEl.innerHTML = ok
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 8v5M12 17h.01"/><circle cx="12" cy="12" r="9"/></svg>';
      if(titleEl) titleEl.textContent = ok ? "上下文已压缩" : "上下文已截断（摘要失败）";
      if(stageEl) stageEl.textContent = ok
        ? "旧对话已写入摘要，最近 " + keep + " 条原文完整保留"
        : "摘要生成失败，已保留最近 " + keep + " 条原文继续对话";
      if(pctEl) pctEl.textContent = Math.round(after/CTX_WINDOW*100) + '% 已用';
      if(toEl) toEl.textContent = fmtTok(after) + " tok";
      if(detailEl) detailEl.textContent = "节省 " + Math.max(0, Math.round((1-after/before)*100)) + "%";
      card.onclick = ()=> card.classList.toggle("ctx-min");
      minTimer = setTimeout(()=> card.classList.add("ctx-min"), 4500);
      toBottom();
    }
  };
}
async function compactContextIfNeeded(anchorBubble){
  if(ctxCompacting || history.length < 8) return false;
  const before = historyTokens();
  if(before < CTX_WINDOW * CTX_COMPACT_AT) return false;
  ctxCompacting = true;
  const keep = CTX_COMPACT_KEEP;
  let card = null;
  try{
    card = showCompactCard(before, anchorBubble);   // 立即给出「正在压缩」反馈
    const recent = history.slice(-keep);
    const older = history.slice(0, -keep);
    const serialize = m => {
      const role = m.role === "user" ? "用户" : m.role === "assistant" ? "助手" : "系统";
      let c = typeof m.content === "string" ? m.content :
        (Array.isArray(m.content) ? m.content.map(x => x.text || (x.image_url ? "[图片]" : "")).join("") : "");
      if(c.length > 8000) c = c.slice(0, 8000) + "…（本条过长已截断）";
      return "【" + role + "】" + c;
    };
    let transcript = older.map(serialize).join("\n\n");
    // 摘要输入本身也不能撑爆上下文：若过大，只保留较近的旧历史（早期条目本就更可能被遗忘）
    if(estTokens(transcript) > CTX_WINDOW * 0.9){
      const half = older.slice(Math.floor(older.length / 2));
      transcript = half.map(serialize).join("\n\n");
    }
    let summary = "";
    try{
      if(card) card.setStage("正在生成摘要…");
      const res = await fetch("/v1/chat/completions", {
        method:"POST", headers:{"Content-Type":"application/json"},
        body: JSON.stringify({
          model:"strata", stream:false, max_tokens:4096, reasoning_effort:"none",
          messages:[
            {role:"system", content:"你是对话历史压缩器。把用户给出的多轮对话历史压缩成一份中文摘要，保留：用户目标与偏好、已完成的工作与关键结论、涉及的文件路径与代码要点、尚未完成的事项、重要数值与决策。用简洁条目输出，不要遗漏对继续任务有用的细节，不要复述寒暄。"},
            {role:"user", content:transcript}
          ]
        })
      });
      const j = await res.json();
      summary = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || "";
    }catch(e){ summary = ""; }
    if(card) card.setStage("正在重建上下文…");
    if(summary){
      history = [{role:"user", content:"【对话历史摘要（自动压缩，请据此继续）】\n" + summary}, ...recent];
    }else{
      // 摘要失败：硬截断降级——丢弃早期历史，只留最近原文，保证请求继续
      history = [{role:"user", content:"【提示】早期对话历史因上下文超限已被移除（摘要生成失败）。"}, ...recent];
    }
    // 摘要+最近原文仍超目标时，从最近原文里继续丢弃最早的消息（保留摘要 + 最后一条）
    while(history.length > 3 && historyTokens() > CTX_TARGET_TOK) history.splice(1, 1);
    const after = historyTokens();
    if(typeof saveSession === "function") saveSession();
    if(card) card.finish(!!summary, after, keep);
    return true;
  }finally{ ctxCompacting = false; }
}
/* ---------- 流式请求一轮 ---------- */
let lastPaint = 0;
/* 防卡死：流式阶段正文可能很长（长文档/工具结果回显），每 120ms 全量 md() 解析 +
   重建 DOM 会让主线程持续满载、Chrome 弹「页面无响应」。
   策略：生成中用纯文本 textContent 快速显示（O(n) 赋值、无正则/无 DOM 重建），
   仅在流结束（force=true）时做一次完整 markdown 渲染。短文本保持原体验。 */
function paintStream(bubble, answer, force){
  const now = performance.now();
  if(!force && now - lastPaint < 120) return;
  lastPaint = now;
  const prose = assistantProse(answer);
  if(!force && prose.length > 3000){
    if(bubble.textContent !== prose) bubble.textContent = prose;
  }else{
    bubble.innerHTML = md(prose);
  }
  scheduleBottom();
}

async function streamOnce(bubble, effortOverride){
  await compactContextIfNeeded(bubble);      // 请求前检查上下文，达 85% 先压缩历史再发本轮请求（卡片插在本条 AI 气泡前）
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
  let lastThinkPaint = 0;                            // 思考正文刷新节流（与 paintStream 同为 120ms）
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
        const tnow = performance.now();
        if(tnow - lastThinkPaint > 120){               // 折叠状态下也实时更新，展开即见最新（120ms 节流，流结束补齐）
          lastThinkPaint = tnow;
          tbodyEl.textContent = thinkShown;
        }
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
      scheduleBottom();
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
  // 兜底：正文为空但思考通道有实质内容时，把思考内容提升为正文。
  // 小模型（如 5.4B 档）在 thinking 档位常把整段答案写进 reasoning_content、content 留空，
  // 旧逻辑会判"输出为空"触发纠错循环、对话里弹出刺眼警告。这里直接在流结束时兜底，
  // 用户立刻看到答案，也不再空转一轮。阈值 60 字避免把"让我想想"这类短思考当正文。
  let promotedFromThink = false;
  if(!answer.trim() && thinkShown.trim().length >= 60){
    answer = thinkShown.trim();
    promotedFromThink = true;
  }
  if(thinkShown && !promotedFromThink){
    // 结束态：头部固定为"深度思考"，展开/折叠状态沿用用户的选择（默认折叠）
    tbodyEl.textContent = thinkShown;                  // 补齐节流期间最后一段思考正文
    head.textContent = thinkOpen ? "💭 深度思考（点击收起）" : "💭 深度思考（已折叠，点击展开）";
    tbodyEl.style.display = thinkOpen ? "block" : "none";
  }else{
    think.remove();                                     // 本轮没有思考内容 / 已提升为正文：撤掉思考块，避免重复
  }
  // 流结束：用完整 markdown 重渲染一次（生成中长文本走纯文本快速路径，这里补齐格式）
  paintStream(bubble, answer, true);
  return {answer, finish, think: promotedFromThink ? "" : thinkShown};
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
    activeMsgsEl().appendChild(d);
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
  // 自动命中专家：手动召唤优先，否则按本轮输入动态选对口专家（只作用于本轮 system，不改会话/手动状态）
  let autoHit = null;
  if(typeof setAutoExpertFor === "function") autoHit = setAutoExpertFor(text);
  history.push({role:"user", content});
  const bubble = add("user", "");
  // 轻量提示本轮自动命中的专家（仅提示，不注入历史、不影响手动召唤）
  if(autoHit && !ACTIVE_EXPERT){
    const tag = document.createElement("div");
    tag.className = "wv-auto-expert-tag";
    tag.textContent = "🎯 本轮自动匹配：" + expTitle(autoHit) + "（" + (autoHit.profession || "对口专家") + "）";
    tag.title = "根据消息内容自动选择；你也可以在「✧ 技能」面板手动指定专家，手动优先";
    bubble.appendChild(tag);
  }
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
    if(typeof termLog === "function") termLog(call, r);   // IDE 终端面板同步记录命令与输出
    toolRecords.push({call, result: r, elapsed});
    results.push(fmtResult(call, r));
    if(r.image) shots.push(r.image);
  }
  return {results, shots, clientExecFailed, toolRecords};
}
function pushToolResults(results, shots, extra, clientExecFailed){
  // 本机 exec 失败：真实原因=常驻本机 8095 服务的 /api/exec 不可达（服务未启动/被关闭）。
  // 必须如实引导确认服务，绝不允许编造"网页环境做不到/我没能力"。
  const probeNote = clientExecFailed
    ? "\n\n<system>⚠️ 刚才 exec 带 \"target\":\"client\" 的命令失败，真实原因是【本机 8095 后端服务未运行或不可达，本机命令由该服务在本机执行】。你在回答时必须：① 如实说明本机执行依赖常驻的 8095 后端服务，当前它没连上；② 明确引导用户确认 8095 服务在运行（必要时双击运行「启动后端守护.vbs」或重启守护）；③ 严禁说『因为是网页/浏览器环境所以做不到』『我不具备在你电脑执行命令的能力』『请自己复制命令去运行』这类话——那是编造的借口，用户会以为功能坏了。服务恢复后这类命令就能真正执行。</system>"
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
  if(taskInWork){
    if(typeof workChangedFilesReset === "function") workChangedFilesReset();   // 新任务：清空改动文件追踪
    if(typeof genCodeReset === "function") genCodeReset();                     // 新任务：清空代码预览
    if(typeof setWorkStatus === "function") setWorkStatus("running", "执行中 · 第 1 轮");
  }
  sendEl.disabled = true; stopEl.style.display = "";
  inputEl.placeholder = "AI 处理中…再输入的消息会插队处理（发送即排队）";
  try{
    let lastWasTool = false, contCount = 0, fakeErrFix = 0, degenFix = 0, lazyFix = 0, stopFix = 0, effortBoost = null;
    let lastFailSig = "", repeatFail = 0, loopFix = 0;   // 重复失败命令护栏：同一命令连续失败→制止死循环
    let giveupFix = 0, prevClientFail = false;           // 本机 exec 失败后模型编造"网页做不到"的纠错
    let browserExcuseFix = 0;                            // 模型编造"浏览器做不到/要外部 IDE"的纠错
    let toolFailHint = "";                               // 上一轮工具失败的原因（跨轮），供空回复纠错对症下药
    let workWriteFix = 0;                                // 工作模式：只贴代码不真实写盘的纠错
    let executedSteps = 0;                               // 已执行轮数（无上限时用于任务结束提示）
    for(let step = 0; step < MAX_STEPS; step++){
      executedSteps = step + 1;
      inputEl.placeholder = "AI 处理中…第 " + stepLabel(step + 1) +
        " 轮" + (queue.length ? "（有 " + queue.length + " 条排队，本轮结束即处理）" : "；再输入的消息会插队处理");
      if(taskInWork && typeof setWorkStatus === "function") setWorkStatus("running",
        "执行中 · 第 " + stepLabel(step + 1) + " 轮" + (queue.length ? " · 排队 " + queue.length : ""));
      // 用户插队：每轮开始前检查队列，有排队消息就结束当前任务优先处理
      if(step > 0 && queue.length){
        const meta = document.createElement("div"); meta.className = "meta";
        meta.textContent = "📬 检测到你的新消息，当前任务到此暂停，马上处理你的消息…";
        activeMsgsEl().appendChild(meta);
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
          // 上一轮工具失败后模型卡住：注入对症纠错（失败原因 + 替代方案），避免机械地只说"输出正文"导致反复空转
          if(toolFailHint){
            meta.textContent = "⚠️ 上一轮工具调用失败，模型未给出正文，已带着失败原因要求换一种方式重答…（" + degenFix + "/2）";
            bubble.appendChild(meta);
            history.push({role:"user", content:
              "<system>纠错：你上一条回复正文为空，而且你上一轮的工具调用失败了。失败原因：" + toolFailHint +
              "。不要反复生成同样的超长/复杂调用，也不要只思考不回答。换一种更简单可靠的方式完成任务：把要执行的 JavaScript 写成一个普通文件（用 <<<FILE:相对路径>>> 裸块，块内原样书写无需转义），再用简短的 exec 命令运行它；或直接把结论用中文写在正文里。现在必须输出正文内容。</system>"});
            toolFailHint = "";
            lastWasTool = false;
            continue;
          }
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
            "<system>纠错：你上一条说『无法控制/访问浏览器环境、需要 WebContainer/StackBlitz/CodeSandbox/云端 IDE、请用户自己安装 Python/Node/Go 工具』——全部是编造的借口，严禁！本聊天页内置 browser 工具，能在用户浏览器沙盒内纯前端执行 JavaScript，零安装、换任何电脑都能用。如果你要完成的是计算/数据处理/算法/文本转换/可视化/小工具，请立刻输出 `<tool>{\"name\":\"browser\",\"code\":\"...\"}</tool>` 真正执行（console.log 和返回值会回传给你），再据结果回答。只有需要读用户电脑真实文件/软件/进程时才用 exec+\"target\":\"client\"（由常驻本机 8095 服务在本机执行）。不要再说网页做不到，也不要让用户自己装工具。</system>"});
          lastWasTool = false;
          continue;
        }
        // 放弃话术纠错：本机 exec 因 8095 服务不可达失败后，模型却编造"网页环境做不到/我没能力/请自己跑命令"——
        // 弹掉并强制如实转达服务指引（最多 2 次）。
        if(prevClientFail && giveupFix < 2 && CLIENT_GIVEUP_RE.test(answer)){
          giveupFix++;
          history.pop();                                   // 编造的借口不进历史
          const meta = document.createElement("div"); meta.className = "meta";
          meta.style.color = "var(--err)";
          meta.textContent = "⚠️ 模型把「本机命令执行失败」误说成「网页做不到」，已自动纠正并要求如实说明服务状态…（" + giveupFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：你上一条把本机命令失败说成『网页/浏览器环境做不到、我不具备在你电脑执行命令的能力、请你自己复制命令运行』——这是编造的借口，严禁！真实原因是：本机执行依赖常驻的 8095 后端服务，当前它没连上。请重写回答：如实说明本机命令由 8095 服务在本机执行、当前服务不可达，明确引导用户确认 8095 服务在运行（必要时双击「启动后端守护.vbs」）。语气肯定，不要推脱或道歉式解释。</system>"});
          prevClientFail = false;
          lastWasTool = false;
          continue;
        }
        // 工作模式"只贴代码不落盘"纠错：回复里给了代码块、任务也是开发类，但本次任务没有
        // 任何真实写盘（fs_write/fs_append/FILE 块）——用户打开文件夹什么都看不到，等于没干活。
        // 弹掉并强制用 fs_write / <<<FILE:路径>>> 裸块写入工作区（最多 2 次，防循环）
        if(taskInWork && workMode && workWriteFix < 2 && (!workChangedFiles || workChangedFiles.size === 0) &&
           /```/.test(answer) && DEV_TASK_RE.test(lastUserText())){
          workWriteFix++;
          history.pop();   // 空谈不进历史
          const meta = document.createElement("div"); meta.className = "meta";
          meta.style.color = "var(--err)";
          meta.textContent = "⚠️ 检测到只在回复里贴了代码、没有真实写入工作区文件，已要求落盘…（" + workWriteFix + "/2）";
          bubble.appendChild(meta);
          history.push({role:"user", content:
            "<system>纠错：你上一条回复把修改后的代码贴在正文里就算完成了，但本次任务你没有调用任何写盘工具，工作区文件夹里一个文件都没变——用户打开项目什么都看不到，这是不合格交付。工作模式下代码必须真实写进文件。二选一：① 推荐：用免转义裸块 <<<FILE:相对路径>>>（块内放文件完整最终内容，原样书写、无需任何转义）<<<END>>>，系统会真实写入工作区；② 或调用 <tool>{\"name\":\"fs_write\",\"path\":\"相对路径\",\"content\":\"完整最终内容\"}</tool>。每个被修改/新建的文件都要单独写一次，全部写完后在正文里用中文简要说明改了哪些文件即可，不要再贴大段代码。</system>"});
          lastWasTool = false;
          continue;
        }
        // 正常完成：渲染 Markdown + 操作按钮
        const prose = renderAssistant(bubble, answer, true);
        const dt = "· 本地 startWorld";
        addActions(bubble, prose || answer, true);
        if(taskInWork && workMode){
          // 工作模式：改动汇总卡 + 快捷回复（参考 IDE 的「N 个文件已更改」卡与追问 chip）
          if(typeof addWorkChangeSummary === "function") addWorkChangeSummary(bubble);
          if(typeof addWorkFollowups === "function") addWorkFollowups(bubble);
        }else{
          fetchFollowups(bubble, answer);          // 对话模式：豆包式「猜你想问」
        }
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
      // 记录本轮工具失败原因（供下一轮空回复纠错对症下药）；有成功结果则清空
      const hadBad = calls.some(c => c.name === "_bad");
      const allFailed2 = results.length > 0 && results.every(r => r && r.ok === false);
      toolFailHint = (hadBad || allFailed2)
        ? (hadBad ? "工具调用格式无法被识别（调用写得过于复杂或含非法转义/被截断）。" : "工具执行失败。")
          + "失败输出摘要：" + results.map(r => String((r && (r.error || r.output)) || "").slice(0, 200)).join(" | ")
        : "";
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
    else if(lastWasTool && Number.isFinite(MAX_STEPS))
      addError("⏸ 已连续执行 " + executedSteps + " 轮（达到手动设置的上限）。任务上下文都在，输入「继续」AI 会接着处理；也可以让它先汇报当前进度。");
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
    if(taskInWork && typeof setWorkStatus === "function") setWorkStatus(
      queue.length ? "queued" : "done", queue.length ? "排队中 · " + queue.length + " 条" : "已完成");
    inputEl.placeholder = "输入消息，Enter 发送，Shift+Enter 换行；可直接粘贴截图";
    if(taskInWork){
      const wi = document.getElementById("work-input"); if(wi) wi.focus();
      setTimeout(()=>{ if(taskInWork) syncWorkDoc(); }, 200);   // 任务结束后刷新工作区文件列表
    }else inputEl.focus();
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

