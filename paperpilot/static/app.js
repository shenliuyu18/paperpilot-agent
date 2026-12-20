/* PaperPilot 新界面：主线单页应用（原生 JS，无构建）。
   后端 API 不变；高级工具在 /static/legacy/ 旧界面，抽屉深链直达。 */
(() => {
  "use strict";
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const state = {
    meta: null,
    papers: [],            // 当前检索结果（brief）
    library: [],           // 我的库 items
    selected: new Set(),   // 对比勾选 paper_id
    currentId: null,
    read: null,            // /api/read 结果
    trans: null,           // /api/translation/{id} 结果
    compare: null,
    tab: "translate",
    view: "home",          // home | paper | settings | compare
    translating: new Set(),
  };

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* 非 JSON */ }
    if (!res.ok) {
      const detail = (data && (data.detail || data.message)) || text || `请求失败 (${res.status})`;
      throw new Error(typeof detail === "string" ? detail : JSON.stringify(detail));
    }
    return data;
  }
  const post = (path, body) => api(path, { method: "POST", body: JSON.stringify(body) });

  let toastTimer = null;
  function toast(msg) {
    const el = $("#toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  const llmEnabled = () => Boolean(state.meta?.llm_settings?.enabled || state.meta?.llm_enabled);
  const inLibrary = (id) => state.library.some((it) => (it.paper_id || it.id) === id);

  /* ---------------- 顶栏 / 模型状态 ---------------- */
  function renderModelPill() {
    const s = state.meta?.llm_settings || {};
    const on = llmEnabled();
    $("#modelDot").className = "dot" + (on ? " on" : "");
    $("#modelPillText").textContent = on
      ? `模型已接入 · ${s.model || state.meta.llm_model || ""}`
      : "未配置模型 · 点此配置";
  }

  /* ---------------- 侧栏：论文列表 ---------------- */
  function paperCard(p, { checkbox = true } = {}) {
    const id = p.id || p.paper_id;
    const meta = [p.year, p.venue, (p.authors || []).slice(0, 3).join(", ")].filter(Boolean).join(" · ");
    const tags = [];
    if (p.layer) tags.push(`<span class="tag accent">${esc(p.layer)}</span>`);
    if (p.full_text) tags.push(`<span class="tag ok">有全文</span>`);
    if (inLibrary(id)) tags.push(`<span class="tag">已收藏</span>`);
    return `<div class="paper-card ${state.currentId === id ? "active" : ""}" data-open="${esc(id)}" role="button" tabindex="0">
      ${checkbox ? `<input type="checkbox" data-check="${esc(id)}" ${state.selected.has(id) ? "checked" : ""} title="勾选加入对比">` : ""}
      <div class="pc-body">
        <div class="pc-title">${esc(p.title || id)}</div>
        <div class="pc-meta">${esc(meta)}</div>
        ${tags.length ? `<div class="pc-tags">${tags.join("")}</div>` : ""}
      </div>
    </div>`;
  }

  function renderLists() {
    const list = $("#paperList");
    list.innerHTML = state.papers.length
      ? state.papers.map((p) => paperCard(p)).join("")
      : `<div class="list-empty">还没有论文。检索一个主题，或上传 PDF，<br>也可以点首页「用演示语料试一遍」。</div>`;
    const lib = $("#libraryList");
    lib.innerHTML = state.library.length
      ? state.library.map((it) => paperCard(it.paper || it, { checkbox: false })).join("")
      : `<div class="list-empty">收藏的论文会出现在这里。</div>`;
    $("#libraryCount").textContent = state.library.length ? `${state.library.length} 篇` : "";
    const btn = $("#compareBtn");
    btn.disabled = state.selected.size < 2;
    btn.textContent = `对比已选 (${state.selected.size})`;
  }

  async function loadLibrary() {
    try {
      const data = await api("/api/library");
      state.library = data.items || [];
    } catch { state.library = []; }
    renderLists();
  }

  /* ---------------- 检索 / 上传 ---------------- */
  async function doSearch(query, source) {
    const hint = $("#searchHint");
    const btn = $("#searchBtn");
    btn.disabled = true;
    hint.textContent = "检索中…";
    try {
      const data = await post("/api/search", { query, limit: 12, source });
      state.papers = data.papers || [];
      $("#listTitle").textContent = `检索结果 · ${data.count ?? state.papers.length} 篇`;
      const layers = data.layers || {};
      const layerText = ["直接相关", "方法参考", "背景脉络"]
        .filter((k) => layers[k]).map((k) => `${k} ${layers[k]}`).join(" · ");
      hint.textContent = layerText || (state.papers.length ? "" : "没有找到论文，换个关键词或来源试试。");
      renderLists();
      if (state.papers.length && state.view === "home") openPaper(state.papers[0].id);
    } catch (err) {
      hint.textContent = `检索失败：${err.message}`;
    } finally {
      btn.disabled = false;
    }
  }

  async function doUpload(file) {
    if (!file) return;
    const hint = $("#searchHint");
    hint.textContent = `正在解析 ${file.name}…`;
    const form = new FormData();
    form.append("file", file);
    try {
      const res = await fetch("/api/upload", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `上传失败 (${res.status})`);
      hint.textContent = `解析完成：${data.pages} 页 · ${data.sections} 节${data.ocr_warning ? " · " + data.ocr_warning : ""}`;
      const brief = data.paper || { id: data.paper_id, title: data.title };
      state.papers = [brief, ...state.papers.filter((p) => p.id !== brief.id)];
      $("#listTitle").textContent = "论文";
      renderLists();
      openPaper(data.paper_id);
    } catch (err) {
      hint.textContent = `上传失败：${err.message}`;
    }
  }

  /* ---------------- 首页 ---------------- */
  function renderHome() {
    state.view = "home";
    state.currentId = null;
    renderLists();
    $("#main").innerHTML = `<div class="main-inner">
      <section class="hero">
        <h1>英文论文，读得快<br>也查得回。</h1>
        <p>检索或上传一篇论文，先看翻译对照，再看结构化精读；每个结论都能回到原文证据。需要时勾选多篇横向对比，一键导出笔记。</p>
        <ol class="flow">
          <li><span class="step"><b>1</b>检索 / 上传</span><span class="arrow">→</span></li>
          <li><span class="step"><b>2</b>翻译对照</span><span class="arrow">→</span></li>
          <li><span class="step"><b>3</b>精读</span><span class="arrow">→</span></li>
          <li><span class="step"><b>4</b>对比</span><span class="arrow">→</span></li>
          <li><span class="step"><b>5</b>导出</span></li>
        </ol>
        <div class="home-cards">
          <button class="home-card" id="demoCard" type="button">
            <h3>用演示语料试一遍</h3>
            <p>内置真实 arXiv 元数据与精选全文节选，离线可用。主题：${esc(state.meta?.demo_topic || "低功耗 ADC 设计")}。</p>
          </button>
          <button class="home-card" id="uploadCard" type="button">
            <h3>上传我的 PDF</h3>
            <p>解析章节与页码后直接进入翻译对照；本地 PDF 还能把证据定位回原页高亮。</p>
          </button>
          <button class="home-card" id="modelCard" type="button">
            <h3>${llmEnabled() ? "模型已接入" : "接入云端大模型"}</h3>
            <p>${llmEnabled()
              ? `当前模型 ${esc(state.meta.llm_settings.model || "")}，翻译与精读会走模型增强。点此调整配置。`
              : "填自己的 API Key（DeepSeek / Kimi / OpenAI 等兼容接口），翻译完整章节、精读更准。未配置也能用公共翻译接口逐节翻译。"}</p>
          </button>
        </div>
        <p class="notice">${esc(state.meta?.notice || "")}</p>
      </section>
    </div>`;
    $("#demoCard").onclick = () => {
      $("#searchInput").value = state.meta?.demo_topic || "low power ADC";
      $("#sourceSelect").value = "demo";
      doSearch($("#searchInput").value, "demo");
    };
    $("#uploadCard").onclick = () => $("#uploadInput").click();
    $("#modelCard").onclick = renderSettings;
  }

  /* ---------------- 打开论文 ---------------- */
  async function openPaper(id) {
    state.view = "paper";
    state.currentId = id;
    state.tab = "translate";
    state.read = null;
    state.trans = null;
    renderLists();
    $("#main").innerHTML = `<div class="main-inner"><div class="loading"><span class="spinner"></span>正在打开论文…</div></div>`;
    try {
      const [read, trans] = await Promise.all([
        post("/api/read", { paper_id: id, mode: "5min" }),
        api(`/api/translation/${encodeURIComponent(id)}`).catch(() => null),
      ]);
      if (state.currentId !== id) return;
      state.read = read;
      state.trans = trans;
      renderPaper();
    } catch (err) {
      $("#main").innerHTML = `<div class="main-inner"><div class="error-box">打开失败：${esc(err.message)}</div></div>`;
    }
  }

  function paperHead(p) {
    const chips = [
      p.year && `<span class="chip"><b>${esc(p.year)}</b></span>`,
      p.venue && `<span class="chip">${esc(p.venue)}</span>`,
      p.extraction_level && `<span class="chip">${esc(p.extraction_level)}</span>`,
      p.credibility && `<span class="chip">可信度 <b>${esc(p.credibility.score)}</b> · ${esc(p.credibility.level)}</span>`,
      p.local_pdf && `<span class="chip">本地 PDF · 可回查原页</span>`,
    ].filter(Boolean).join("");
    const saved = inLibrary(p.id);
    return `<div class="paper-head">
      <h1>${esc(p.title)}</h1>
      <p class="paper-authors">${esc((p.authors || []).join(", "))}</p>
      <div class="chips">${chips}</div>
      <div class="head-actions">
        <button class="action-btn ${saved ? "saved" : ""}" id="saveBtn" type="button">${saved ? "✓ 已收藏" : "☆ 收藏到我的库"}</button>
        <button class="action-btn" id="exportMdBtn" type="button">导出 Markdown 笔记</button>
        <button class="action-btn" id="exportDocxBtn" type="button">导出 DOCX 笔记</button>
        ${p.url ? `<a class="action-btn" href="${esc(p.url)}" target="_blank" rel="noopener">原文页面 ↗</a>` : ""}
        ${p.pdf_url ? `<a class="action-btn" href="${esc(p.pdf_url)}" target="_blank" rel="noopener">PDF ↗</a>` : ""}
      </div>
    </div>`;
  }

  function tabsBar() {
    const t = state.tab;
    return `<div class="tabs" role="tablist">
      <button class="tab ${t === "translate" ? "active" : ""}" data-tab="translate" type="button">翻译对照</button>
      <button class="tab ${t === "read" ? "active" : ""}" data-tab="read" type="button">精读</button>
      <button class="tab ${t === "compare" ? "active" : ""}" data-tab="compare" type="button">对比<span class="n">${state.selected.size}</span></button>
    </div>`;
  }

  function renderPaper() {
    const p = state.read.paper;
    let body = "";
    if (state.tab === "translate") body = translateView();
    else if (state.tab === "read") body = readView();
    else body = compareView();
    $("#main").innerHTML = `<div class="main-inner">${paperHead(p)}${tabsBar()}<div id="tabBody">${body}</div></div>`;
    bindPaperHead();
    document.querySelectorAll("[data-tab]").forEach((el) => {
      el.onclick = () => { state.tab = el.dataset.tab; renderPaper(); if (state.tab === "compare") loadCompare(); };
    });
    if (state.tab === "translate") bindTranslate();
    if (state.tab === "read") bindEvidence();
  }

  function bindPaperHead() {
    const p = state.read.paper;
    $("#saveBtn").onclick = async () => {
      try {
        if (inLibrary(p.id)) {
          await api(`/api/library/${encodeURIComponent(p.id)}/delete`, { method: "POST" });
          toast("已从我的库移除");
        } else {
          await post("/api/library", { paper_id: p.id });
          toast("已收藏到我的库");
        }
        await loadLibrary();
        renderPaper();
      } catch (err) { toast(`操作失败：${err.message}`); }
    };
    $("#exportMdBtn").onclick = () => exportMarkdown();
    $("#exportDocxBtn").onclick = () => exportDocx();
  }

  /* ---------------- 翻译对照 ---------------- */
  function translateView() {
    const tr = state.trans;
    if (!tr) return `<div class="error-box">翻译数据加载失败，刷新或重新打开这篇论文试试。</div>`;
    const on = llmEnabled();
    const banner = on
      ? `<div class="banner info"><p>模型翻译已就绪（${esc(state.meta.llm_settings.model || "")}），可逐节或整篇翻译，公式与引用受术语表保护。</p></div>`
      : `<div class="banner"><p><b>尚未配置云端模型。</b>现在可用公共翻译接口逐节翻译（单节上限 7000 字、Edge/Google/MyMemory 三通道自动切换）；配置自己的 API Key 后可稳定翻译完整章节。</p>
         <button class="primary-btn" id="gotoSettings" type="button">配置模型</button></div>`;
    const done = tr.sections.filter((s) => s.translated).length;
    const sections = tr.sections.map((s) => {
      const busy = state.translating.has(s.index);
      return `<section class="section-card" id="sec-${s.index}">
        <div class="section-head">
          <h3>${esc(s.title || `第 ${s.index + 1} 节`)}</h3>
          ${s.page ? `<span class="page">p.${esc(s.page)}</span>` : ""}
          <span class="spacer"></span>
          <span class="status ${s.translated ? "done" : ""}">${busy ? "翻译中…" : s.translated ? `已翻译${s.provider_label ? " · " + esc(s.provider_label) : ""}` : "尚未翻译"}</span>
          <button class="mini-btn" data-translate="${s.index}" type="button" ${busy ? "disabled" : ""}>${s.translated ? "重新翻译" : "翻译本节"}</button>
        </div>
        <div class="dual">
          <div><div class="col-label">原文 · English</div><div class="src-text">${esc(s.source)}</div></div>
          <div><div class="col-label">译文 · 简体中文</div>${
            s.translation
              ? `<div class="zh-text">${esc(s.translation)}</div>`
              : `<div class="zh-empty">${busy ? "正在翻译这一节…" : "点「翻译本节」生成译文，或用上方「翻译全部」一次译完。"}</div>`
          }${s.note ? `<p class="small muted">${esc(s.note)}</p>` : ""}</div>
        </div>
      </section>`;
    }).join("");
    const glossary = (tr.glossary_hits || []).length
      ? `<div class="card"><h2>本篇术语</h2><div class="glossary">${tr.glossary_hits.slice(0, 40)
          .map((g) => `<span class="tag">${esc(g.term)} → ${esc(g.zh)}</span>`).join("")}</div></div>`
      : "";
    return `${banner}
      <div class="trans-toolbar">
        <span class="muted small">共 ${tr.total_sections} 节 · 已译 ${done} 节 · 原文 ${tr.total_source_chars} 字</span>
        <span class="spacer"></span>
        <button class="primary-btn" id="translateAll" type="button" ${done === tr.total_sections ? "disabled" : ""}>翻译全部章节</button>
      </div>
      ${sections}${glossary}
      <p class="small muted">${esc(tr.note || "")}</p>`;
  }

  function bindTranslate() {
    const go = $("#gotoSettings");
    if (go) go.onclick = renderSettings;
    document.querySelectorAll("[data-translate]").forEach((el) => {
      el.onclick = () => translateSection(Number(el.dataset.translate), true);
    });
    const all = $("#translateAll");
    if (all) all.onclick = async () => {
      all.disabled = true;
      for (const s of state.trans.sections) {
        if (!s.translated) await translateSection(s.index, false);
      }
      renderPaper();
    };
  }

  async function translateSection(index, rerender) {
    state.translating.add(index);
    if (rerender) renderPaper();
    try {
      const data = await post("/api/translation/section", {
        paper_id: state.currentId, section_index: index, target: "zh", provider: "auto",
        force: Boolean(state.trans.sections[index]?.translated),
      });
      const sec = data.section || data;
      const i = state.trans.sections.findIndex((s) => s.index === index);
      if (i >= 0 && sec && (sec.translation !== undefined))
        state.trans.sections[i] = { ...state.trans.sections[i], ...sec, translated: Boolean(sec.translation) };
      else state.trans = await api(`/api/translation/${encodeURIComponent(state.currentId)}`);
    } catch (err) {
      toast(`翻译失败：${err.message}`);
    } finally {
      state.translating.delete(index);
      if (state.view === "paper" && state.tab === "translate") renderPaper();
    }
  }

  /* ---------------- 精读 ---------------- */
  function listCard(title, items) {
    if (!items?.length) return "";
    return `<div class="card"><h2>${esc(title)}</h2><ul>${items.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
  }

  function readView() {
    const r = state.read;
    const metrics = Object.entries(r.metrics || {});
    const results = r.results || [];
    const evidence = r.evidence || [];
    return `
      <div class="card"><h2>一句话结论</h2><p class="tldr">${esc(r.tldr)}</p>
        ${r.note ? `<p class="small muted">${esc(r.note)}</p>` : ""}</div>
      <div class="grid-2">
        <div class="card"><h2>问题</h2><p>${esc(r.problem)}</p></div>
        <div class="card"><h2>方法</h2><p>${esc(r.method)}</p></div>
      </div>
      ${listCard("创新点", r.novelty)}
      ${metrics.length ? `<div class="card"><h2>关键指标</h2><table class="data"><tbody>${
        metrics.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</tbody></table></div>` : ""}
      ${results.length ? `<div class="card"><h2>实验结果</h2><table class="data">
        <thead><tr><th>指标</th><th>结果</th><th>基线</th><th>条件</th></tr></thead><tbody>${
        results.map((x) => `<tr><td>${esc(x.name)}</td><td class="num"><b>${esc(x.value)}</b></td><td>${esc(x.baseline || "—")}</td><td class="muted">${esc(x.condition || "")}</td></tr>`).join("")}
        </tbody></table></div>` : ""}
      ${(r.figures || []).length ? `<div class="card"><h2>图表导读</h2>${r.figures.map((f) =>
        `<h3>${esc(f.title)}${f.page ? ` <span class="muted small">p.${esc(f.page)}</span>` : ""}</h3>
         <p>${esc(f.what)}</p><p class="muted small">怎么看：${esc(f.how_to_read)}</p>`).join("")}</div>` : ""}
      <div class="grid-2">
        ${listCard("局限", r.limitations)}
        ${listCard("审稿人会问", r.reviewer_questions)}
      </div>
      ${evidence.length ? `<div class="card"><h2>证据回查</h2>
        <p class="small muted">每条结论对应的原文引句。${r.paper.local_pdf ? "点「定位原页」可在 PDF 页面上高亮这句。" : "上传本地 PDF 后可定位到原页高亮。"}</p>
        ${evidence.map((e, i) => `<div class="evidence-item">
          <span class="ev-label">${esc(e.label || e.field)}</span>
          <span class="ev-meta">${esc(e.section || "")}${e.page ? ` · p.${esc(e.page)}` : ""}</span>
          <blockquote>“${esc(e.quote)}”</blockquote>
          ${r.paper.local_pdf ? `<button class="mini-btn" data-locate="${i}" type="button">定位原页</button>` : ""}
        </div>`).join("")}</div>` : ""}
      ${r.abstract ? `<div class="card"><h2>摘要原文</h2><p class="src-text">${esc(r.abstract)}</p></div>` : ""}`;
  }

  function bindEvidence() {
    document.querySelectorAll("[data-locate]").forEach((el) => {
      el.onclick = () => locateEvidence(state.read.evidence[Number(el.dataset.locate)]);
    });
  }

  async function locateEvidence(e) {
    const page = e.page || 1;
    openModal(`证据回查 · p.${page}`, `<div class="loading"><span class="spinner"></span>正在定位…</div>`);
    try {
      const data = await api(`/api/paper/${encodeURIComponent(state.currentId)}/locate?page=${page}&quote=${encodeURIComponent(e.quote)}`);
      const rects = (data.rects || []).map((r) =>
        `<span class="hl" style="left:${r.x0 * 100}%;top:${r.y0 * 100}%;width:${(r.x1 - r.x0) * 100}%;height:${(r.y1 - r.y0) * 100}%"></span>`).join("");
      $("#modalBody").innerHTML = `
        <p class="small muted">${data.matched ? "已在原页高亮这句引文：" : esc(data.note || "文本层未找到这句引文。")}</p>
        <blockquote class="src-text" style="margin:0 0 14px">“${esc(e.quote)}”</blockquote>
        <div class="page-wrap"><img src="/api/paper/${encodeURIComponent(state.currentId)}/pages/${page}" alt="PDF 第 ${page} 页">${rects}</div>`;
    } catch (err) {
      $("#modalBody").innerHTML = `<div class="error-box">定位失败：${esc(err.message)}</div>`;
    }
  }

  function openModal(title, html) {
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = html;
    $("#modalBackdrop").hidden = false;
  }

/* ---------------- 对比 ---------------- */
function compareView() {
if (state.selected.size < 2)
return `<div class="card"><h2>横向对比</h2><p class="muted">在左侧列表勾选至少 2 篇论文，再点「对比已选」或回到这里。当前已选 ${state.selected.size} 篇。</p></div>`;
if (!state.compare)
return `<div class="loading"><span class="spinner"></span>正在生成对比表…</div>`;
const c = state.compare;
const cols = (c.columns || []).filter((col) => col.key!== "title");
const head = `<tr><th></th>${c.rows.map((r) =>
`<th><a href="#" data-open-row="${esc(r.id)}">${esc(r.title)}</a><br><span class="muted small">${esc(r.year || "")} · ${esc(r.venue || "")}</span></th>`).join("")}</tr>`;
const body = cols.map((col) => `<tr><th>${esc(col.label)}</th>${c.rows.map((r) =>
`<td class="${col.kind === "quote"? "quote": ""}">${esc(r.values?.[col.key] || "—")}</td>`).join("")}</tr>`).join("");
const notes = [
...(c.warnings || []).map((w) => `<li>${esc(w)}</li>`),
].join("");
return `
<div class="compare-scroll"><table class="compare"><thead>${head}</thead><tbody>${body}</tbody></table></div>
${notes? `<div class="banner"><p>${notes.replace(/<\/?li>/g, " ")}</p></div>`: ""}
${(c.consensus || []).length? `<div class="card"><h2>共识</h2><ul>${c.consensus.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`: ""}
${(c.divergence || []).length? `<div class="card"><h2>分歧</h2><ul>${c.divergence.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`: ""}
${(c.gaps || []).length? `<div class="card"><h2>可追的研究空白</h2><ul>${c.gaps.map((g) =>
`<li><b>${esc(g.title)}</b>：${esc(g.question)}</li>`).join("")}</ul></div>`: ""}
<p class="small muted">${esc(c.evidence_note || "")}</p>`;
}

async function loadCompare() {
if (state.selected.size < 2) return;
state.compare = null;
if (state.view === "paper") renderPaper();
try {
state.compare = await post("/api/compare", { paper_ids: [...state.selected]});
} catch (err) {
toast(`对比失败：${err.message}`);
state.compare = { rows: [], columns: [], warnings: [err.message]};
}
if (state.view === "paper" && state.tab === "compare") {
renderPaper();
document.querySelectorAll("[data-open-row]").forEach((el) => {
el.onclick = (ev) => { ev.preventDefault(); openPaper(el.dataset.openRow);};
});
}
}

/* ---------------- 导出笔记 ---------------- */
function noteSections() {
const r = state.read;
const p = r.paper;
const secs = [
{ title: "一句话结论", blocks: [{ type: "paragraph", text: r.tldr}]},
{ title: "问题与方法", blocks: [
{ type: "paragraph", text: `问题：${r.problem}`},
{ type: "paragraph", text: `方法：${r.method}`},
]},
];
if (r.novelty?.length) secs.push({ title: "创新点", blocks: r.novelty.map((t) => ({ type: "bullet", text: t}))});
const metrics = Object.entries(r.metrics || {});
if (metrics.length) secs.push({ title: "关键指标", blocks: metrics.map(([k, v]) => ({ type: "bullet", text: `${k}：${v}`}))});
if (r.results?.length) secs.push({ title: "实验结果", blocks: r.results.map((x) =>
({ type: "bullet", text: `${x.name}：${x.value}${x.baseline? `（基线 ${x.baseline}）`: ""}${x.condition? `，${x.condition}`: ""}`}))});
if (r.limitations?.length) secs.push({ title: "局限", blocks: r.limitations.map((t) => ({ type: "bullet", text: t}))});
const translated = (state.trans?.sections || []).filter((s) => s.translation);
if (translated.length) secs.push({ title: "译文", blocks: translated.flatMap((s) => [
{ type: "paragraph", text: ``},
{ type: "paragraph", text: s.translation},
])});
if (r.evidence?.length) secs.push({ title: "证据引句", blocks: r.evidence.map((e) =>
({ type: "quote", text: `${e.quote}（${e.section || ""}${e.page? ` p.${e.page}`: ""}）`}))});
return { title: `精读笔记 · ${p.title}`, sections: secs};
}

function exportMarkdown() {
const { title, sections} = noteSections();
const p = state.read.paper;
const lines = [`# ${title}`, "",
`> ${(p.authors || []).join(", ")} · ${p.year || ""} · ${p.venue || ""}`,
p.url? `> 原文：${p.url}`: "", ""];
for (const s of sections) {
lines.push(`## ${s.title}`, "");
for (const b of s.blocks) {
lines.push(b.type === "bullet"? `- ${b.text}`: b.type === "quote"? `> ${b.text}`: b.text, "");
}
}
const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8"});
downloadBlob(blob, `${p.id}-notes.md`);
toast("Markdown 笔记已导出");
}

function downloadBlob(blob, filename) {
const a = document.createElement("a");
a.href = URL.createObjectURL(blob);
a.download = filename;
a.click();
setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* DOCX 走后端草稿导出：为这篇论文建/复用一个项目，把笔记写成草稿再导出。
项目会出现在旧界面「研究项目」里，可继续编辑。 */
async function exportDocx() {
const btn = $("#exportDocxBtn");
btn.disabled = true;
btn.textContent = "正在生成 DOCX…";
try {
const p = state.read.paper;
const key = `pp-export-project:${p.id}`;
let projectId = localStorage.getItem(key);
if (!projectId) {
const created = await post("/api/projects", {
title: `精读笔记 ${p.id}`.slice(0, 80),
question: `精读《${p.title}》`.slice(0, 500),
});
projectId = created.project.id;
localStorage.setItem(key, projectId);
}
const { title, sections} = noteSections();
const draftData = await api(`/api/projects/${projectId}/draft`);
await api(`/api/projects/${projectId}/draft`, {
method: "PUT",
body: JSON.stringify({
revision: draftData.draft.revision,
title,
sections: sections.map((s, i) => ({
id: `sec-${i + 1}`, title: s.title,
blocks: s.blocks.map((b, j) => ({ id: `b-${i + 1}-${j + 1}`, type: b.type, text: b.text})),
})),
}),
});
const res = await fetch(`/api/projects/${projectId}/draft/export?format=docx`);
if (!res.ok) throw new Error(`导出失败 (${res.status})`);
downloadBlob(await res.blob(), `${p.id}-notes.docx`);
toast("DOCX 笔记已导出（项目可在高级工具「研究项目」里继续编辑）");
} catch (err) {
toast(`DOCX 导出失败：${err.message}`);
} finally {
btn.disabled = false;
btn.textContent = "导出 DOCX 笔记";
}
}

/* ---------------- 模型配置 ---------------- */
async function renderSettings() {
state.view = "settings";
$("#main").innerHTML = `<div class="main-inner"><div class="loading"><span class="spinner"></span>加载配置…</div></div>`;
let settings;
try {
settings = (await api("/api/llm/settings")).settings;
} catch (err) {
$("#main").innerHTML = `<div class="main-inner"><div class="error-box">加载失败：${esc(err.message)}</div></div>`;
return;
}
const providers = settings.providers || [];
const cur = providers.find((x) => x.id === settings.provider) || providers[0] || {};
$("#main").innerHTML = `<div class="main-inner" style="max-width:720px">
<div class="paper-head"><h1 style="font-size:26px">云端大模型配置</h1>
<p class="paper-authors">Key 只保存在本机后端配置里，页面不回显明文。配置后翻译可整节稳定完成，精读走模型增强；未配置时自动用离线规则 + 公共翻译接口。</p></div>
<div class="card">
<form class="settings-form" id="settingsForm">
<div class="field"><label>供应商</label>
<select id="fProvider">${providers.map((x) =>
`<option value="${esc(x.id)}" ${x.id === cur.id? "selected": ""}>${esc(x.label)}</option>`).join("")}</select>
<span class="hint" id="providerNote">${esc(cur.note || "")}${cur.key_url? ` <a href="${esc(cur.key_url)}" target="_blank" rel="noopener">获取 API Key ↗</a>`: ""}</span>
</div>
<div class="form-row">
<div class="field"><label>接口地址 Base URL</label>
<input id="fBaseUrl" value="${esc(settings.base_url || cur.base_url || "")}" placeholder="https://api.deepseek.com/v1"></div>
<div class="field"><label>模型</label>
<input id="fModel" list="modelList" value="${esc(settings.model || cur.default_model || "")}" placeholder="deepseek-chat">
<datalist id="modelList">${(cur.models || []).map((m) => `<option value="${esc(m)}">`).join("")}</datalist></div>
</div>
<div class="field"><label>API Key ${settings.has_key? `<span class="hint">（已保存 ${esc(settings.masked_key || "")}，留空不改）</span>`: ""}</label>
<input id="fKey" type="password" autocomplete="off" placeholder="${settings.has_key? "••••••••（留空保持不变）": "sk-…"}"></div>
<div class="form-actions">
<button class="primary-btn" type="submit" id="saveSettingsBtn">保存并启用</button>
<button class="action-btn" type="button" id="testSettingsBtn">测试连接</button>
${settings.has_key? `<button class="action-btn" type="button" id="clearSettingsBtn">清除配置</button>`: ""}
<span class="test-result" id="testResult"></span>
</div>
</form>
</div>
<p class="small muted">当前状态：${settings.enabled? `已启用 · ${esc(settings.provider_label || "")} · ${esc(settings.model || "")}`: "未启用（离线规则模式）"}</p>
</div>`;

const collect = () => ({
provider: $("#fProvider").value,
base_url: $("#fBaseUrl").value.trim(),
model: $("#fModel").value.trim(),
api_key: $("#fKey").value.trim(),
});
$("#fProvider").onchange = () => {
const p = providers.find((x) => x.id === $("#fProvider").value) || {};
$("#fBaseUrl").value = p.base_url || "";
$("#fModel").value = p.default_model || "";
$("#modelList").innerHTML = (p.models || []).map((m) => `<option value="${esc(m)}">`).join("");
$("#providerNote").innerHTML = `${esc(p.note || "")}${p.key_url? ` <a href="${esc(p.key_url)}" target="_blank" rel="noopener">获取 API Key ↗</a>`: ""}`;
};
$("#testSettingsBtn").onclick = async () => {
const out = $("#testResult");
out.className = "test-result"; out.textContent = "测试中…";
try {
const r = await post("/api/llm/settings/test", collect());
out.className = "test-result ok";
out.textContent = `连接成功${r.model? ` · ${r.model}`: ""}${r.latency_ms? ` · ${Math.round(r.latency_ms)}ms`: ""}`;
} catch (err) {
out.className = "test-result err";
out.textContent = `连接失败：${err.message}`;
}
};
$("#settingsForm").onsubmit = async (ev) => {
ev.preventDefault();
const btn = $("#saveSettingsBtn");
btn.disabled = true;
try {
await post("/api/llm/settings", collect());
state.meta = await api("/api/meta");
renderModelPill();
toast("模型配置已保存并启用");
renderSettings();
} catch (err) {
toast(`保存失败：${err.message}`);
btn.disabled = false;
}
};
const clearBtn = $("#clearSettingsBtn");
if (clearBtn) clearBtn.onclick = async () => {
await post("/api/llm/settings/clear", {});
state.meta = await api("/api/meta");
renderModelPill();
toast("已清除模型配置，回到离线模式");
renderSettings();
};
}

/* ---------------- 高级工具抽屉 ---------------- */
const TOOLS = [
["citations", "引用网络", "被引与引用关系"],
["graph", "概念图谱", "论文概念关系图"],
["innovate", "创新点", "单篇创新点深挖"],
["transform", "成果转化", "复现骨架 / 幻灯片 / 测验"],
["gaps", "研究空白", "空白与选题机会"],
["topic", "选题", "候选问题与阅读路径"],
["writing", "写作", "带证据锚点的草稿"],
["ask", "证据问答", "基于原文证据回答"],
["agent", "研究任务", "Agent 自主运行"],
["projects", "研究项目", "项目 / 草稿 / 投稿包"],
["dossier", "研究档案", "打包导入导出"],
["copilot", "Copilot", "项目内问答"],
["library", "我的库", "文献管理与备份"],
["eval", "评测", "回归集与指标"],
];
function renderTools() {
$("#toolGrid").innerHTML = TOOLS.map(([tab, name, desc]) =>
`<a class="tool-item" href="/static/legacy/index.html#${tab}" target="_blank" rel="noopener"><b>${name}</b><span>${desc}</span></a>`).join("");
}
function toggleDrawer(open) {
$("#advancedDrawer").classList.toggle("open", open);
$("#advancedDrawer").setAttribute("aria-hidden", String(!open));
$("#drawerBackdrop").hidden =!open;
}

/* ---------------- 事件绑定 / 启动 ---------------- */
function bindChrome() {
$("#brandBtn").onclick = renderHome;
$("#modelPill").onclick = renderSettings;
$("#advancedBtn").onclick = () => toggleDrawer(true);
$("#drawerClose").onclick = () => toggleDrawer(false);
$("#drawerBackdrop").onclick = () => toggleDrawer(false);
$("#modalClose").onclick = () => { $("#modalBackdrop").hidden = true;};
$("#modalBackdrop").onclick = (ev) => { if (ev.target.id === "modalBackdrop") ev.currentTarget.hidden = true;};
document.addEventListener("keydown", (ev) => {
if (ev.key === "Escape") { toggleDrawer(false); $("#modalBackdrop").hidden = true;}
});

$("#searchForm").onsubmit = (ev) => {
ev.preventDefault();
const q = $("#searchInput").value.trim();
if (q) doSearch(q, $("#sourceSelect").value);
};
$("#uploadInput").onchange = (ev) => { doUpload(ev.target.files[0]); ev.target.value = "";};
const box = $("#uploadBox");
["dragover", "dragenter"].forEach((e) => box.addEventListener(e, (ev) => { ev.preventDefault(); box.classList.add("drag");}));
["dragleave", "drop"].forEach((e) => box.addEventListener(e, (ev) => { ev.preventDefault(); box.classList.remove("drag");}));
box.addEventListener("drop", (ev) => doUpload(ev.dataTransfer.files[0]));

document.addEventListener("click", (ev) => {
const check = ev.target.closest("[data-check]");
if (check) {
ev.stopPropagation();
check.checked? state.selected.add(check.dataset.check): state.selected.delete(check.dataset.check);
renderLists();
return;
}
const card = ev.target.closest("[data-open]");
if (card &&!ev.target.closest("a,button,input")) openPaper(card.dataset.open);
});
$("#compareBtn").onclick = () => {
if (!state.currentId && state.selected.size) {
openPaper([...state.selected][0]).then(() => { state.tab = "compare"; renderPaper(); loadCompare();});
} else if (state.view === "paper") {
state.tab = "compare"; renderPaper(); loadCompare();
}
};
}

async function init() {
bindChrome();
renderTools();
try {
state.meta = await api("/api/meta");
} catch { state.meta = {};}
renderModelPill();
renderHome();
loadLibrary();
}
init();
})();
