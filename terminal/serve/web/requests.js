// serve/web/requests.js - startWorld 请求页：页内浏览 /metrics?requests=all 保留的最近请求记录。
// 不依赖 api_monitor：metrics 一直有 token 数/耗时/命中率等遥测，只有逐条提示词与回答正文才需要单独开启监控。
// 自动刷新只在本标签页可见时进行；CSV 导出与详情只使用已取到的数据，不上传任何内容。
"use strict";
(function (root) {
  const POLL_MS = 5000;
  let deps = {headers: () => ({})}, timer = null, retryTimer = null, view = null;
  let rows = [], totals = null, kept = 0, selected = null, sortKey = "time", sortDir = -1;
  let query = "", statusFilter = "all", lastError = "", lastLoad = 0;

  const $ = (id) => view && view.querySelector(`#${id}`);
  const num = (n, d = 0) => (n == null || Number.isNaN(n) ? "–" : Number(n).toLocaleString(undefined, {maximumFractionDigits: d, minimumFractionDigits: d}));
  const pct = (n) => (typeof n === "number" ? `${(n * 100).toFixed(1)}%` : "–");
  const ms = (n) => (typeof n === "number" ? `${num(n, 0)} ms` : "–");
  const sec = (n) => (typeof n === "number" ? `${n.toFixed(2)} s` : "–");
  const dateStr = (t) => (typeof t === "number" ? new Date(t * 1000).toLocaleString([], {month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit"}) : "–");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const finishName = (v) => ({stop: "正常完成", length: "达上限", stopword: "停止词", error: "错误", cancelled: "已取消", abort: "已中止"}[v] || (v || "–"));

  function filtered() {
    const q = query.trim().toLowerCase();
    const out = rows.filter((r) => {
      if (statusFilter !== "all" && (r.finish || "unknown") !== statusFilter) return false;
      if (!q) return true;
      return `${r.id || ""} ${finishName(r.finish)} ${r.model || ""} ${r.client_ip || ""} ${dateStr(r.time)}`.toLowerCase().includes(q);
    });
    out.sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (av == null && bv == null) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      const c = typeof av === "string" ? av.localeCompare(bv) : av - bv;
      return c * sortDir;
    });
    return out;
  }

  function speed(r) {
    if (typeof r.decode_tok_s === "number") return r.decode_tok_s;
    if (r.decode_ms > 0 && r.output_tokens > 0) return r.output_tokens / (r.decode_ms / 1000);
    return null;
  }

  function stats(data) {
    const t = data.totals || {};
    const rs = data.requests || [];
    let outTok = 0, decMs = 0, decTok = 0, first = 0, firstN = 0, off = 0, acc = 0;
    for (const r of rs) {
      const n = r.output_tokens || 0, d = r.decode_ms || 0;
      outTok += n; decMs += d; decTok += n;
      if (typeof r.first_engine_token_s === "number") { first += r.first_engine_token_s; firstN++; }
      off += r.drafts_offered || 0; acc += r.drafts_accepted || 0;
    }
    const reuse = t.prompt_tokens > 0 ? (t.reused || 0) / t.prompt_tokens : null;
    const cards = [
      ["请求数", num(t.requests || rs.length), "服务器上保留的最近请求"],
      ["输出 token", num(outTok || t.output_tokens), "本次列表内生成总量"],
      ["平均解码", decMs > 0 ? `${(decTok / (decMs / 1000)).toFixed(1)} t/s` : "–", "按 token 加权"],
      ["提示词复用", pct(reuse), "来自缓存的提示词 token 占比"],
      ["首 token", firstN ? `${(first / firstN).toFixed(2)} s` : "–", "引擎首 token 平均延迟"],
      ["草稿接受率", off > 0 ? pct(acc / off) : "–", "投机解码命中占比"],
    ];
    const box = $("req-stats");
    if (box) box.innerHTML = cards.map(([k, v, tip]) => `<div class="st-card req-stat" title="${esc(tip)}"><span class="muted small">${esc(k)}</span><strong>${esc(v)}</strong></div>`).join("");
  }

  function table(data) {
    const list = filtered(), body = $("req-tbody");
    if (!body) return;
    const count = $("req-count");
    if (count) count.textContent = `共 ${list.length} 条${list.length !== rows.length ? ` / ${rows.length}` : ""}`;
    if (!list.length) {
      body.innerHTML = `<tr><td colspan="12" class="muted">${rows.length ? "没有匹配的请求。" : "暂无请求记录，发起一次对话后自动出现。"}</td></tr>`;
      return;
    }
    body.innerHTML = list.map((r) => {
      const sp = speed(r);
      const cls = r === selected || (selected && r.id === selected.id) ? " class=\"sel\"" : "";
      const finish = finishName(r.finish);
      const finishCls = r.finish === "stop" ? "ok" : (r.finish === "error" ? "bad" : "warn");
      return `<tr${cls} data-id="${esc(r.id)}">
        <td title="${esc(dateStr(r.time))}">${esc(dateStr(r.time))}</td>
        <td class="mono">${esc((r.id || "").slice(0, 10))}</td>
        <td class="mono" title="${esc(r.client_ip || "")}">${esc(r.client_ip || "–")}</td>
        <td><span class="req-tag ${finishCls}">${esc(finish)}</span></td>
        <td class="num">${num(r.prompt_tokens)}</td>
        <td class="num">${num(r.reused)}</td>
        <td class="num">${num(r.output_tokens)}</td>
        <td class="num">${sp == null ? "–" : sp.toFixed(1)}</td>
        <td class="num">${pct(r.hit_rate)}</td>
        <td class="num">${r.drafts_offered ? pct((r.drafts_accepted || 0) / r.drafts_offered) : "–"}</td>
        <td class="num">${sec(r.duration_s)}</td>
        <td class="num">${esc(ms(r.first_engine_token_s != null ? r.first_engine_token_s * 1000 : null))}</td>
      </tr>`;
    }).join("");
  }

  function detail() {
    const box = $("req-detail");
    if (!box) return;
    if (!selected) { box.innerHTML = `<p class="muted">在上方表格中点击一条请求，查看完整指标。</p>`; return; }
    const r = selected;
    const sp = speed(r);
    const total = (r.prompt_ms || 0) + (r.decode_ms || 0);
    const pPart = total > 0 ? ((r.prompt_ms || 0) / total * 100).toFixed(1) : "0.0";
    const fields = [
      ["请求 ID", r.id], ["来源 IP", r.client_ip || "–"], ["时间", dateStr(r.time)], ["结束原因", finishName(r.finish)],
      ["提示词 token", num(r.prompt_tokens)], ["缓存复用 token", num(r.reused)],
      ["实际读取 token", num(r.prompt_read)], ["输出 token", num(r.output_tokens)],
      ["引擎生成 token", num(r.engine_generated)], ["解码速度", sp == null ? "–" : `${sp.toFixed(1)} t/s`],
      ["预填充耗时", ms(r.prompt_ms)], ["解码耗时", ms(r.decode_ms)],
      ["总耗时", sec(r.duration_s)], ["首 token 延迟", sec(r.first_engine_token_s)],
      ["显存命中率", pct(r.hit_rate)], ["PCIe 专家占比", pct(r.pcie_share)],
      ["草稿提供 / 接受", `${num(r.drafts_offered)} / ${num(r.drafts_accepted)}`],
      ["草稿接受率", r.drafts_offered ? pct((r.drafts_accepted || 0) / r.drafts_offered) : "–"],
      ["文件附件数", num(r.file_blobs)], ["附件大小", r.file_mb ? `${num(r.file_mb, 1)} MB` : "–"],
      ["代次", num(r.gen)],
    ];
    box.innerHTML = `<div class="req-detail-head"><strong>请求 ${esc((r.id || "").slice(0, 12))}</strong>
      <button class="st-btn st-btn--secondary" id="req-close" type="button">收起</button></div>
      <div class="req-bar"><span style="width:${pPart}%"></span></div>
      <p class="muted small">预填充 ${pPart}% · 解码 ${(100 - parseFloat(pPart)).toFixed(1)}%</p>
      <div class="req-fields">${fields.map(([k, v]) => `<div><span class="muted small">${esc(k)}</span><span>${esc(v)}</span></div>`).join("")}</div>`;
    const close = $("req-close");
    if (close) close.onclick = () => { selected = null; table({requests: rows, totals}); detail(); };
  }

  function render(data) {
    if (!view) return;
    rows = data.requests || [];
    totals = data.totals || null;
    kept = data.requests_kept || rows.length;
    stats(data);
    table(data);
    detail();
    if (selected) {
      const fresh = rows.find((r) => r.id === selected.id);
      if (fresh) selected = fresh;
    }
    const err = $("req-error");
    if (err) { err.textContent = lastError; err.hidden = !lastError; }
    const stamp = $("req-updated");
    if (stamp) stamp.textContent = lastLoad ? `更新于 ${new Date(lastLoad).toLocaleTimeString()}` : "尚未加载";
    const hint = $("req-retention");
    if (hint) hint.textContent = `服务器最多保留 ${num(kept)} 条请求记录`;
  }

  async function refresh() {
    try {
      const r = await fetch("metrics?requests=all", {headers: deps.headers(), cache: "no-store"});
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      lastError = "";
      lastLoad = Date.now();
      render(data);
    } catch (e) {
      lastError = `加载失败：${e.message || e}`;
      const err = $("req-error");
      if (err) { err.textContent = lastError; err.hidden = false; }
      // 服务可能正在重启：1.5s 后快速重试，不等下一轮 5s 轮询（页面常驻时也能自愈）
      if (!retryTimer) retryTimer = setTimeout(() => { retryTimer = null; refresh(); }, 1500);
    }
  }

  function exportCsv() {
    const list = filtered();
    if (!list.length) return;
    const cols = ["time", "id", "client_ip", "finish", "prompt_tokens", "reused", "prompt_read", "output_tokens", "decode_ms", "decode_tok_s_payload", "hit_rate", "pcie_share", "drafts_offered", "drafts_accepted", "duration_s", "first_engine_token_s"];
    const head = "时间,ID,来源IP,结束原因,提示词token,复用token,实读token,输出token,解码耗时ms,解码tps,显存命中率,PCIe占比,草稿提供,草稿接受,总耗时s,首token延迟s";
    const lines = list.map((r) => cols.map((k) => {
      let v = k === "decode_tok_s_payload" ? speed(r) : r[k];
      if (k === "time" && typeof v === "number") v = new Date(v * 1000).toISOString();
      if (v == null) return "";
      if (typeof v === "number") return v.toFixed ? v.toFixed(4).replace(/\.?0+$/, "") : String(v);
      return `"${String(v).replace(/"/g, '""')}"`;
    }).join(","));
    const csv = "\ufeff" + [head, ...lines].join("\n");
    const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
    const a = document.createElement("a");
    a.href = url; a.download = `startWorld-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function start(el) {
    view = el;
    if (!view) return;
    if (!view.dataset.wired) {
      view.dataset.wired = "1";
      $("req-search").addEventListener("input", (e) => { query = e.target.value; table({requests: rows, totals}); });
      $("req-filter").addEventListener("change", (e) => { statusFilter = e.target.value; table({requests: rows, totals}); });
      $("req-export").addEventListener("click", exportCsv);
      $("req-refresh").addEventListener("click", refresh);
      $("req-tbody").addEventListener("click", (e) => {
        const tr = e.target.closest("tr[data-id]");
        if (!tr) return;
        selected = rows.find((r) => r.id === tr.dataset.id) || null;
        table({requests: rows, totals});
        detail();
      });
      for (const th of view.querySelectorAll("th[data-sort]")) {
        th.onclick = () => {
          const k = th.dataset.sort;
          if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = -1; }
          for (const t of view.querySelectorAll("th[data-sort]")) t.removeAttribute("data-active");
          th.setAttribute("data-active", sortDir < 0 ? "desc" : "asc");
          table({requests: rows, totals});
        };
      }
    }
    stop();
    refresh();
    timer = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    // 切回本标签时立即补刷一次：此前加载失败（如服务重启中）能马上恢复，不必等下一轮轮询
    if (!view.dataset.vis) {
      view.dataset.vis = "1";
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && view && !view.hidden) { refresh(); }
      });
    }
  }
  function stop() {
    if (timer) clearInterval(timer); timer = null;
    if (retryTimer) clearTimeout(retryTimer); retryTimer = null;
  }
  function init(d) { deps = {...deps, ...d}; }

  const api = {init, start, stop, refresh, POLL_MS};
  root.StrataRequests = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
