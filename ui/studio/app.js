/* The studio page. It reads the files the pipeline writes (outputs/live.json and each run's traces.json)
   about once a second and draws them. It talks to serve.py only to start a run, send feedback, read a
   log and transcribe a recording. Every word on screen comes from the trace or the API. */
(function () {
  "use strict";
  const { CREW, BY_ID } = Crew;

  /* ---------------------------------------------------------------- where things are */
  const params = new URLSearchParams(location.search);
  const ROOT = (params.get("root") || "outputs").replace(/^\/+|\/+$/g, "");
  const DEMO = ROOT !== "outputs";               // ?root=outputs/.mock : mock data, nothing paid
  const MOCK_SPEECH = DEMO || params.has("mock"); // /api/transcribe?mock=1 costs nothing
  const BASE = new URL("../../", location.href);  // the repo root, two folders up from ui/studio/
  const MEMORY = DEMO ? ROOT + "/memory" : "memory";
  const DEFAULT_MODE = "plan";                    // the cheapest; change to "draft" to make a video by default
  const POLL_MS = 1200;
  const SAY_HINT = "Your note goes in the notebook. Every later run reads it before it starts, and it outranks the judges.";
  const MODES = {
    plan: "Plan: research, story, shot list and the exact video prompt. No video. Costs cents.",
    draft: "Draft: one 720p video.",
    full: "Full: a 1080p video. A cut that fails review is remade once.",
  };

  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clip = (s, n) => { s = String(s == null ? "" : s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const arr = v => (Array.isArray(v) ? v : []);
  const obj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const fileURL = p => new URL(encodeURI(String(p).replace(/^\/+/, "")), BASE).href;
  const baseName = p => String(p).split("/").pop();
  const pct = p => Math.round(p * 100) + "%";
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: carry on without it */ } },
  };
  function setHTML(el, html) { if (el.__html === html) return false; el.innerHTML = html; el.__html = html; return true; }
  function span(sec) {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : m ? `${m}m ${String(s).padStart(2, "0")}s` : `${s}s`;
  }
  const dur = ms => (typeof ms !== "number" ? "" : ms < 10000 ? (ms / 1000).toFixed(1) + "s" : span(ms / 1000));
  const clock = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); };
  const pretty = v => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

  /* ---------------------------------------------------------------- state */
  const S = {
    view: "home", live: {}, liveOk: null, names: {}, briefs: [], apiDown: false, fw: null,
    mode: store.get("studio.mode", DEFAULT_MODE), stored: null, runInfo: {},
    slug: null, path: null, text: "", trace: null, stale: null, missing: false, pending: null, log: "",
    briefText: {}, replay: null, rpTimer: null, sel: null, tab: "checks", cutPick: null, jump: true,
    open: new Set(), bad: new Set(), sent: {}, ticks: 0,
  };
  if (!MODES[S.mode]) S.mode = DEFAULT_MODE;

  /* ---------------------------------------------------------------- fetching */
  async function getJSON(path) {
    const r = await fetch(fileURL(path) + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  }
  async function getText(path) {
    const r = await fetch(fileURL(path) + "?t=" + Date.now(), { cache: "no-store" });
    if (!r.ok) throw new Error(r.status);
    return r.text();
  }
  async function api(path, opts) {
    let r;
    try { r = await fetch(path, opts); } catch (e) { throw new Error("the run server did not answer"); }
    const text = await r.text();
    let j = null;
    try { j = JSON.parse(text); } catch (e) { /* plain text */ }
    if (!r.ok) throw new Error((j && j.error) || `the run server answered ${r.status}`);
    return j == null ? text : j;
  }

  // How long ago the server says the file was last written. This is how a stopped run is told from a slow step.
  function ageOf(r) {
    const lm = Date.parse(r.headers.get("Last-Modified") || ""), now = Date.parse(r.headers.get("Date") || "");
    return isFinite(lm) && isFinite(now) ? now - lm : null;
  }
  async function loadTrace() {
    if (S.replay) return;
    const slug = S.slug, path = S.live[slug];
    if (S.pending && S.pending.slug === slug) {
      if (!path || path === S.pending.old) { await loadLog(); return; }
      S.pending = null; // the pipeline has written its pointer: the run is real
    }
    if (!path) { S.trace = null; S.missing = true; return; }
    try {
      const r = await fetch(fileURL(path) + "?t=" + Date.now(), { cache: "no-store" });
      if (!r.ok) throw new Error(r.status);
      const text = await r.text();
      if (path !== S.path || text !== S.text) {
        const t = JSON.parse(text); // a half-written file fails here and the last good trace stays up
        if (!t || !Array.isArray(t.steps)) throw new Error("not a trace");
        const fresh = path !== S.path;
        if (fresh) S.bad.clear(); // a new run may have rewritten a file that failed to load before
        S.trace = t; S.text = text; S.path = path;
        if (fresh && S.deep) { const d = S.deep; S.deep = null; setTimeout(() => deepLink(d), 0); }
        if (t.brief && !(t.brief in S.briefText)) { S.briefText[t.brief] = null; getText(t.brief).then(x => { S.briefText[t.brief] = x; render(); }).catch(() => {}); }
      }
      S.stale = ageOf(r);
      S.missing = false;
    } catch (e) {
      if (!S.trace || S.path !== path) { S.trace = null; S.missing = true; }
    }
    if (S.trace && !S.trace.finished_at && Trace.runState(S.trace, { staleMs: S.stale }).key === "blocked" && S.ticks % 4 === 0) await loadLog();
  }
  async function loadLog() {
    if (DEMO) return;
    try { S.log = String(await api("/api/log?slug=" + encodeURIComponent(S.slug))); } catch (e) { /* no log to show */ }
  }
  async function loadRunInfo() {
    if (S.ticks % 3) return;
    for (const [slug, path] of Object.entries(S.live).slice(0, 12)) {
      try {
        const r = await fetch(fileURL(path) + "?t=" + Date.now(), { cache: "no-store" });
        if (!r.ok) throw new Error(r.status);
        const t = await r.json();
        const st = Trace.runState(t, { staleMs: ageOf(r) });
        S.runInfo[slug] = { state: st, score: t.final_score, started: t.started_at, working: arr(t.running).map(r => Crew.agentOfStep(r.name, r.model)).filter(Boolean), mock: !!obj(t.config).mock };
      } catch (e) { S.runInfo[slug] = { state: { key: "missing", label: "Trace not found" } }; }
    }
  }

  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      try { S.live = obj(await getJSON(`${ROOT}/live.json`)); S.liveOk = true; } catch (e) { S.liveOk = false; }
      if (S.view === "studio") await loadTrace(); else await loadRunInfo();
      S.ticks++;
      render();
    } finally { ticking = false; }
  }

  /* ---------------------------------------------------------------- the brief field */
  const TLDS = "com|co|io|ai|org|net|app|dev|uk|de|fr|es|it|nl|se|no|dk|fi|ch|at|be|ie|us|ca|au|nz|in|jp|kr|cn|br|mx|shop|store|studio|design|xyz|me|tv|fm|so|to|gg|ly|tech|cafe|coffee|eu|edu|gov|info|biz|club|life|world|agency|media|art|bike";
  const URL_RE = new RegExp(`(?<![@\\w.-])(?:https?:\\/\\/[^\\s]+|www\\.[^\\s]+|(?:[a-z0-9-]+\\.)+(?:${TLDS})\\b(?:\\/[^\\s]*)?)`, "i");
  // A website address in the text goes to the server as `url`, the rest as `prompt`.
  function splitBrief(text) {
    const m = String(text).match(URL_RE);
    if (!m) return { url: "", prompt: String(text).trim() };
    const url = m[0].replace(/[.,;:!?)\]'"]+$/, "");
    const prompt = (text.slice(0, m.index) + " " + text.slice(m.index + url.length)).replace(/\s+/g, " ").replace(/\s+([.,;:!?])/g, "$1").trim();
    return { url, prompt };
  }
  function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 260) + "px"; }

  async function start(body, typed) {
    const status = $("composer-status");
    if (DEMO) { status.textContent = "Off on mock data"; return; }
    status.textContent = "Starting…";
    try {
      const j = await api("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const modes = store.get("studio.modes", {});
      modes[j.slug] = { mode: body.mode, at: Date.now() };
      store.set("studio.modes", modes);
      S.pending = { slug: j.slug, old: S.live[j.slug] || null, at: Date.now(), command: j.command, mode: body.mode, typed: typed || "" };
      status.textContent = "";
      openRun(j.slug, true);
    } catch (e) {
      status.textContent = `Could not start: ${e.message}.` + (/did not answer|404|501/.test(e.message) ? " Start it with: python serve.py" : "");
    }
  }

  /* ---------------------------------------------------------------- recording */
  const Rec = { state: "idle", mr: null, chunks: [], stream: null, t0: 0, field: null, timer: null };
  const recStatus = () => $(Rec.field === "say-field" ? "say-status" : "composer-status");
  function recPaint(msg) {
    document.querySelectorAll(".mic").forEach(b => {
      const mine = b.dataset.rec === Rec.field;
      b.classList.toggle("is-rec", mine && Rec.state === "recording");
      b.classList.toggle("is-busy", mine && Rec.state === "sending");
      b.disabled = Rec.state === "sending" || (Rec.state === "recording" && !mine);
    });
    if (msg != null && Rec.field) recStatus().textContent = msg;
  }
  async function recToggle(fieldId) {
    if (Rec.state === "recording") { Rec.mr.stop(); return; }
    if (Rec.state !== "idle") return;
    Rec.field = fieldId;
    if (!navigator.mediaDevices || !window.MediaRecorder) { recPaint("This browser cannot record. Type instead."); return; }
    try { Rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { recPaint("The microphone is blocked. Allow it in the browser, or type instead."); return; }
    const kind = ["audio/webm", "audio/mp4", "audio/wav"].find(k => MediaRecorder.isTypeSupported(k));
    Rec.mr = new MediaRecorder(Rec.stream, kind ? { mimeType: kind } : undefined);
    Rec.chunks = [];
    Rec.mr.ondataavailable = e => { if (e.data && e.data.size) Rec.chunks.push(e.data); };
    Rec.mr.onstop = recSend;
    Rec.mr.start();
    Rec.state = "recording"; Rec.t0 = Date.now();
    const say = () => recPaint(`Recording ${span((Date.now() - Rec.t0) / 1000)}`);
    say(); Rec.timer = setInterval(say, 1000);
  }
  async function recSend() {
    clearInterval(Rec.timer);
    Rec.stream.getTracks().forEach(t => t.stop());
    const type = ((Rec.mr.mimeType || (Rec.chunks[0] && Rec.chunks[0].type) || "audio/webm").split(";")[0]) || "audio/webm";
    const blob = new Blob(Rec.chunks, { type });
    Rec.state = "sending"; recPaint("Transcribing");
    try {
      const j = await api("/api/transcribe" + (MOCK_SPEECH ? "?mock=1" : ""), { method: "POST", headers: { "Content-Type": type }, body: blob });
      const text = String(obj(j).text || "").trim();
      if (!text) throw new Error("no words were heard");
      const f = $(Rec.field);
      f.value = (f.value.trim() ? f.value.trim() + " " : "") + text;
      grow(f); f.focus(); f.dispatchEvent(new Event("input"));
      Rec.state = "idle"; recPaint(MOCK_SPEECH ? "Mock transcript" : "");
    } catch (e) { Rec.state = "idle"; recPaint(`Could not transcribe: ${e.message}. Type instead, or try again.`); }
  }

  /* ---------------------------------------------------------------- small pieces of HTML */
  const av = (id, cls, style) => `<span class="av c-${id || "none"}${id && BY_ID[id].group === "check" ? " sq" : ""} ${cls || ""}"${style ? ` style="${style}"` : ""}>${id ? Crew.mark(id) : ""}</span>`;
  const who = (id, raw) => esc(id ? BY_ID[id].name : raw || "");
  const chip = (tone, text) => (text == null || text === "" ? "" : `<span class="chip chip-${tone}">${esc(text)}</span>`);
  const TONE_CHIP = { fail: "fail", pass: "pass", keep: "pass", change: "change", revise: "change", fix: "change", reply: "plain", info: "plain" };

  /* ---------------------------------------------------------------- top bar and notices */
  function renderBar(V) {
    const studio = S.view === "studio";
    $("bar-run").hidden = !studio; $("new-btn").hidden = !studio;
    $("replay-btn").hidden = !(studio && S.trace && S.trace.steps.length && !S.replay && !S.pending);
    if (!studio) return;
    const slugs = Object.keys(S.live);
    if (S.slug && !slugs.includes(S.slug)) slugs.unshift(S.slug);
    const pick = $("run-pick");
    if (setHTML(pick, slugs.map(s => `<option value="${esc(s)}">${esc(S.names[s] || s)}</option>`).join(""))) pick.value = S.slug;
    if (pick.value !== S.slug && document.activeElement !== pick) pick.value = S.slug;
    let state = "", meta = "";
    if (S.pending) state = `<span class="dot dot-live"></span>Starting`;
    else if (V) {
      const st = V.state, t = V.t;
      state = `<span class="dot dot-${st.key}"></span>${esc(st.label)}` + "";
      const bits = [`<span title="${esc(V.mode.why || "")}">${esc(V.mode.label)}</span>`];
      if (S.trace.finished_at && S.trace.started_at) { if (!S.replay) bits.push(span((Date.parse(S.trace.finished_at) - Date.parse(S.trace.started_at)) / 1000)); }
      else if (t.started_at && st.key !== "blocked" && !S.replay) bits.push(`<span data-since="${esc(t.started_at)}"></span>`);
      if (t.final_score != null) bits.push(`<b title="Final score out of 5">${esc(t.final_score)}</b>`);
      meta = bits.join(" · ");
    }
    setHTML($("run-state"), state); setHTML($("run-meta"), meta);
  }
  function renderNotice() {
    const n = $("notice");
    let h = "";
    $("mock-tag").hidden = !DEMO;
    if (!DEMO && S.apiDown) h = `Run server offline. Start it: <code>python serve.py</code>`;
    n.hidden = !h; setHTML(n, h);
  }

  /* ---------------------------------------------------------------- landing view */
  function renderHome() {
    document.querySelectorAll("#modes [data-mode]").forEach(b => b.setAttribute("aria-checked", String(b.dataset.mode === S.mode)));
    const field = $("brief-field"), typed = field.value.trim();
    const sp = typed ? splitBrief(typed) : null;
    $("start-btn").title = S.stored ? `Start: ${S.stored.name}` : sp && sp.url ? `Start. Website: ${sp.url}` : "Start";
    // The crew on the landing view: a face is working only if a run on this machine has it in `running` now.
    const busy = new Set(Object.values(S.runInfo).flatMap(i => (i.state && i.state.key === "working" ? arr(i.working) : [])));
    setHTML($("faces"), CREW.map((c, i) => `${i === 10 ? '<span class="faces-gap"></span>' : ""}<span title="${esc(c.name === c.title ? c.name : `${c.name}, ${c.title}`)}: ${esc(c.does)}">${av(c.id, busy.has(c.id) ? "is-working" : "")}</span>`).join(""));
    field.hidden = !!S.stored;
    $("stored-chip").hidden = !S.stored;
    if (S.stored) setHTML($("stored-chip"), `<b>${esc(S.stored.name)}</b><button type="button" class="link" data-unstore>Clear</button>`);
    $("start-btn").disabled = DEMO;
    $("stored").hidden = DEMO || !S.briefs.length;
    setHTML($("stored-list"), S.briefs.map(b => `<button type="button" class="pill" data-stored="${esc(b.slug)}">${esc(b.name)}</button>`).join(""));
    const slugs = Object.keys(S.live);
    $("runs").hidden = !slugs.length;
    setHTML($("runs-list"), slugs.map(slug => {
      const i = S.runInfo[slug] || {}, st = i.state || { key: "unknown", label: "" };
      const detail = st.key === "working" && i.working ? [...new Set(i.working)].map(a => BY_ID[a].name).join(", ")
        : i.score != null ? `score ${i.score}` : "";
      return `<button type="button" class="run" data-run="${esc(slug)}">
        <span class="run-name">${esc(S.names[slug] || slug)}</span>
        <span class="run-state"><span class="dot dot-${esc(st.key)}"></span>${esc(st.label)}${detail ? ` <span class="run-detail">${esc(detail)}</span>` : ""}</span>
        <span class="run-time">${i.started ? esc(clock(i.started)) : ""}</span></button>`;
    }).join(""));
  }

  /* ---------------------------------------------------------------- roster */
  function agentStatus(V, a) {
    const c = BY_ID[a.id];
    if (a.state === "working") return esc(Crew.describe(a.running[0].name, a.running[0])) + (a.running.length > 1 ? ` and ${a.running.length - 1} more` : "");
    if (a.state === "stalled") return "Stopped while " + esc(Crew.describe(a.running[0].name, a.running[0]).replace(/^./, c => c.toLowerCase()));
    if (a.state === "failed") return "Failed: " + esc(clip(a.steps[a.steps.length - 1].error, 90));
    if (a.state === "done") return esc(V.sums[a.id] || Crew.describe(a.steps[a.steps.length - 1].name, a.steps[a.steps.length - 1]));
    return "";
  }
  function renderRail(V) {
    if (!V) { setHTML($("rail"), ""); return; }
    const row = a => {
      const c = BY_ID[a.id], since = a.state === "working" && a.running[0].started_at;
      return `<button type="button" class="agent is-${a.state}${S.sel === a.id ? " is-sel" : ""}" data-agent="${a.id}" title="${esc(c.does)}">
        ${av(a.id, "is-" + a.state)}
        <span class="agent-txt"><span class="agent-name">${esc(c.name)}${c.name === c.title ? "" : ` <span class="agent-role">${esc(c.title)}</span>`}</span>
        <span class="agent-status">${agentStatus(V, a)}</span></span>
        ${since ? `<span class="agent-time" data-since="${esc(since)}"></span>` : ""}</button>`;
    };
    const all = CREW.map(c => V.agents[c.id]);
    const working = all.filter(a => a.state === "working");
    const rest = g => all.filter(a => a.state !== "working" && BY_ID[a.id].group === g);
    const sect = list => (list.length ? `<div class="rail-g">${list.map(row).join("")}</div>` : "");
    setHTML($("rail"), sect(working) + sect(rest("crew")) + sect(rest("check")));
  }

  /* ---------------------------------------------------------------- the stage: who is talking to whom, and who is working */
  // Large faces above the conversation. The newest message's speaker looks at its listener and the listener
  // looks back; agents in the trace's `running` list read. Nothing here moves once the run has finished.
  function renderStage(V) {
    if (!V) { setHTML($("stage"), ""); return; }
    const t = V.t, live = !t.finished_at && V.state.key !== "blocked";
    const msgs = arr(t.conversation), last = msgs[msgs.length - 1];
    const speaker = last ? Crew.agentOfName(last.from) : null, listener = last ? Crew.agentOfName(last.to) : null;
    const working = CREW.map(c => V.agents[c.id]).filter(a => a.state === "working");
    const face = (id, cls, style, sub) => `<button type="button" class="stage-face" data-agent="${id}" title="${esc(BY_ID[id].title)}">${av(id, "av-xl " + cls, style)}
      <span class="stage-name">${esc(BY_ID[id].name)}</span>${sub ? `<span class="stage-sub">${sub}</span>` : ""}</button>`;
    const isW = id => V.agents[id].state === "working";
    const st = id => (isW(id) ? "is-working" : "is-" + V.agents[id].state);
    let h = "", shown = new Set();
    if (speaker) {
      h += face(speaker, isW(speaker) ? "is-working" : live ? "is-speaking" : st(speaker), "--lx:3.2px", isW(speaker) ? agentStatus(V, V.agents[speaker]) : "");
      shown.add(speaker);
      if (listener && listener !== speaker) {
        h += `<span class="stage-to" aria-hidden="true"></span>` + face(listener, isW(listener) ? "is-working" : live ? "is-speaking" : st(listener), "--lx:-3.2px", isW(listener) ? agentStatus(V, V.agents[listener]) : "");
        shown.add(listener);
      } else if (String(last.to).toLowerCase() === "everyone") h += `<span class="stage-to" aria-hidden="true"></span><span class="stage-all">everyone</span>`;
    }
    const extra = working.filter(a => !shown.has(a.id)).slice(0, Math.max(0, 3 - shown.size) || (shown.size ? 1 : 3));
    if (extra.length) h += (h ? `<span class="stage-gap"></span>` : "") + extra.map(a => face(a.id, "is-working", "", agentStatus(V, a))).join("");
    setHTML($("stage"), h);
  }

  /* ---------------------------------------------------------------- conversation */
  function briefCard(V) {
    const t = V && V.t, path = t && t.brief;
    let text = (path && S.briefText[path]) || (S.pending && S.pending.typed) || "";
    let name = S.names[S.slug] || S.slug, url = "";
    const head = text.match(/^#\s+(.+)$/m);
    if (head) { name = head[1].trim(); text = text.replace(head[0], ""); }
    const u = text.match(/^URL:\s*(\S+)\s*$/m);
    if (u) { url = u[1]; text = text.replace(u[0], ""); }
    text = text.trim();
    const openB = S.open.has("brief");
    return `<section class="briefcard"><h1>${esc(name)}${url ? ` <span class="brief-url">${esc(url.replace(/^https?:\/\/(www\.)?/, ""))}</span>` : ""}</h1>
      ${text ? `<button type="button" class="brief-text${openB ? "" : " is-clamped"}" data-more="brief" title="The brief">${esc(text)}</button>` : ""}</section>`;
  }
  function messageText(th, m, old) {
    const key = "m" + m.i, open = !old || S.open.has(key);
    let body;
    if (th.kind === "gate" && m.message.includes("; ")) body = `<ul class="msg-list">${m.message.split("; ").map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
    else body = `<p>${esc(m.message)}</p>`;
    const long = m.message.length > 220;
    return `<div class="msg-text${open || !long ? "" : " is-clamped"}">${body}</div>` +
      (old && long ? `<button type="button" class="link" data-more="${key}">${open ? "Show less" : "Show all"}</button>` : "");
  }
  function threadHTML(V, th, old) {
    const first = th.messages[0];
    const msgs = th.messages.map(m => {
      const about = String(m.about || "").replace(/,?\s*shot None$/, "");
      const showAbout = (th.kind === "shots" || th.kind === "other" || (th.kind === "cut" && /shot/.test(about)) || th.kind === "gate") && about;
      const tag = m.tag && m.tag.tone === "fail" ? chip("fail", m.tag.label) : "";
      return `<article class="msg">
        <button type="button" class="av-btn" data-agent="${m.fromId || ""}" ${m.fromId ? "" : "disabled"} aria-label="Open ${who(m.fromId, m.from)}">${av(m.fromId)}</button>
        <div class="msg-body">
          <div class="msg-who"><b>${who(m.fromId, m.from)}</b> <span class="to">to</span> <b>${who(m.toId, m.to)}</b>${showAbout ? ` <span class="msg-about">${esc(about.replace(/ fails the checklist$/, "").replace(/^v\d+, /, ""))}</span>` : ""} ${tag}</div>
          ${messageText(th, m, old)}
        </div></article>`;
    }).join("");
    const outs = th.outcomes.map(o => {
      const inner = `<span class="oc-arrow" aria-hidden="true">↳</span>${esc(o.text)}`;
      return o.step ? `<button type="button" class="oc oc-${o.tone}" data-agent="${o.agent}" data-step="${esc(o.step)}">${inner}</button>` : `<span class="oc oc-${o.tone}">${inner}</span>`;
    }).join("");
    return `<section class="thread${old ? " is-old" : ""}">
      <div class="thread-head"><span class="thread-time">${esc(clock(first.at))}</span><h2>${esc(th.title)}</h2></div>
      ${msgs}${outs ? `<div class="outcomes">${outs}</div>` : ""}</section>`;
  }
  function renderStream(V) {
    const el = $("stream");
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    let h = "";
    if (S.pending) {
      h = briefCard(null) + `<section class="sysline"><div class="working"><span class="dots"><i></i><i></i><i></i></span><code>${esc(S.pending.command)}</code></div>
${S.log ? `<pre class="log">${esc(S.log)}</pre>` : ""}</section>`;
    } else if (!V) {
      h = `<section class="sysline"><p>${S.missing ? `No trace for “${esc(S.slug)}”.` : ""}</p></section>`;
    } else {
      const t = V.t, mem = obj(t.memory_read), st = V.state;
      h = briefCard(V);
      const read = [[arr(mem.human).length, "from people", "from people"], [arr(mem.lessons).length, "lesson", "lessons"], [arr(mem.past).length, "earlier run", "earlier runs"]].filter(x => x[0]);
      if (read.length) h += `<button type="button" class="noteline" data-tab="notebook" title="What the crew read from the notebook before starting">Notebook read: ${read.map(x => `${x[0]} ${x[0] === 1 ? x[1] : x[2]}`).join(" · ")}</button>`;
      if (V.threads.length) h += V.threads.map((th, i) => threadHTML(V, th, i < V.threads.length - 1)).join("");
      else if (t.conversation === undefined && t.steps.length && (t.finished_at || S.replay)) h += `<section class="sysline"><p class="dim">No conversation in this trace.</p></section>`;
      const working = CREW.map(c => V.agents[c.id]).filter(a => a.state === "working");
      if (working.length && false) h += `<section class="now">${working.map(a => `<button type="button" class="working c-${a.id}" data-agent="${a.id}">${av(a.id, "is-working")}
        <span><b>${esc(BY_ID[a.id].name)}</b> ${agentStatus(V, a)}</span><span class="dots"><i></i><i></i><i></i></span>
        ${a.running[0].started_at ? `<span class="dim" data-since="${esc(a.running[0].started_at)}"></span>` : ""}</button>`).join("")}</section>`;
      if (st.key === "blocked") h += `<section class="sysline is-bad"><p><b>Stopped.</b> ${esc(st.why)}</p>${S.log ? `<pre class="log">${esc(S.log)}</pre>` : ""}</section>`;
      const failed = t.steps.filter(s => s.error);
      if (failed.length) h += `<section class="sysline">${failed.slice(-4).map(s => `<button type="button" class="oc oc-fail" data-agent="${Crew.agentOfStep(s.name, s.model) || ""}" data-step="${esc(s.id)}">${esc(Crew.describe(s.name, s))}: ${esc(clip(s.error, 140))}</button>`).join("")}</section>`;
      if (st.key === "complete") {
        const wrote = [...new Set(arr(t.lessons_written).map(l => obj(l).lesson).filter(Boolean))].length;
        h += `<section class="sysline is-done"><p><b>${esc(st.label)}</b>${t.final_score != null ? ` · <span title="Final score out of 5${S.fw && S.fw.pass_score ? `. The bar is ${esc(S.fw.pass_score)}` : ""}">${esc(t.final_score)} / 5</span>` : ""}${t.chosen_version ? ` · cut ${esc(t.chosen_version)}` : ""}</p>
          ${wrote ? `<button type="button" class="noteline" data-tab="notebook" title="Lessons this run wrote into the notebook for later runs">Notebook: ${wrote} new lesson${wrote === 1 ? "" : "s"}</button>` : ""}</section>`;
      }
      if (st.key === "plan") h += `<section class="sysline is-done"><p><b>Plan ready</b></p>
        ${DEMO ? "" : `<button type="button" class="btn btn-quiet" data-act="draft">Make the draft video</button>`}</section>`;
      for (const f of arr(S.sent[S.slug])) h += `<article class="msg msg-you"><span class="av c-none"></span><div class="msg-body">
        <div class="msg-who"><b>You</b> <span class="to">to</span> <b>the notebook</b> ${chip(f.saved ? "pass" : "plain", f.saved ? "Saved" : "Sent")}</div><div class="msg-text"><p>${esc(f.text)}</p></div></div></article>`;
    }
    const changed = setHTML(el, h);
    if ((changed && atBottom) || S.jump) { el.scrollTop = el.scrollHeight; S.jump = false; }
  }

  /* ---------------------------------------------------------------- the film */
  function renderOutput(V) {
    const el = $("output");
    if (!V) { setHTML(el, S.pending ? `<div class="empty"><b>No cut yet</b></div>` : ""); return; }
    const t = V.t, cuts = V.cuts, opts = [];
    if (t.output_video) opts.push({ key: "final", label: `Final${t.chosen_version ? ` (${t.chosen_version})` : ""}`, file: t.output_video, cut: cuts.find(c => c.chosen) || null });
    for (const c of cuts) opts.push({ key: c.version, label: `Cut ${c.version}`, file: c.file, cut: c });
    if (!opts.length) {
      const lens = V.agents.lens, plan = obj(t.plan), shots = arr(plan.shots);
      let h = `<div class="empty"><b>${V.state.key === "plan" ? "Plan only: no video" : "No cut yet"}</b>${lens.state === "working" ? `<span>${agentStatus(V, lens)}</span>` : ""}</div>`;
      const total = shots.reduce((a, s) => a + (+s.sec || 0), 0);
      if (V.state.key === "plan" && !S.planShown) { S.planShown = true; S.open.add("shots"); } // a plan's result is its shot list: show it once
      if (shots.length) h += `<details data-k="shots"${S.open.has("shots") ? " open" : ""}><summary>Shot list: ${shots.length} shot${shots.length === 1 ? "" : "s"}, ${total}s</summary><ol class="shots">${shots.map(s => `<li><span class="shot-n">${esc(s.n != null ? s.n : "")}</span><span class="shot-sec">${esc(s.sec != null ? s.sec + "s" : "")}</span><span>${esc(s.visual || "")}</span></li>`).join("")}</ol></details>`;
      if (t.video_prompt) h += `<details data-k="vp"${S.open.has("vp") ? " open" : ""}><summary>Video prompt</summary><pre>${esc(t.video_prompt)}</pre></details>`;
      setHTML(el, h); return;
    }
    const pick = opts.find(o => o.key === S.cutPick) || (opts[0].key === "final" ? opts[0] : opts[opts.length - 1]);
    const url = fileURL(pick.file), c = pick.cut;
    let h = opts.length > 1 ? `<div class="seg">${opts.map(o => `<button type="button" data-cut="${esc(o.key)}" aria-pressed="${o === pick}">${esc(o.label)}</button>`).join("")}</div>` : "";
    h += S.bad.has(url)
      ? `<div class="empty"><b>File did not load</b><span><code>${esc(pick.file)}</code></span><button type="button" class="link" data-retry="${esc(url)}">Try again</button></div>`
      : `<div class="screen"><video controls playsinline preload="metadata" src="${esc(url)}"></video></div>`;
    h = `${h.replace(/^(<div class="seg">.*?<\/div>)?/, "$1<div class=\"film\">")}<div class="film-info"><div class="file-name"><code>${esc(baseName(pick.file))}</code><span class="dim" title="${esc(pick.file)}">${esc(pick.file.split("/").slice(0, -1).join("/"))}/</span></div>
      <div class="file-acts"><a class="btn btn-go" href="${esc(url)}" target="_blank" rel="noopener">Open</a><a class="btn btn-quiet" href="${esc(url)}" download="${esc(S.slug + "-" + baseName(pick.file))}">Download</a></div>`;
    if (c) {
      const lines = [];
      const tip = t => ` title="${esc(t)}"`;
      if (c.judged && c.score != null) lines.push(`<span${tip(`Iris's score out of 5${c.engine ? `, shot on ${c.engine}` : ""}${c.below.length ? `. Below the floor on ${c.below.map(dimName).join(", ")}` : ""}`)}>${av("iris")}${chip(c.below.length || c.failed.length ? "fail" : "pass", `${c.score} / 5`)}</span>`);
      else if (!c.judged) lines.push(`<span${tip("The checkers have not scored this cut yet")}>${chip("plain", "Not judged yet")}</span>`);
      const sec = c.cold && c.cold.second_i_understood_the_product;
      if (typeof sec === "number") lines.push(`<span${tip("The second at which The Stranger understood what is being sold. The limit is second 5.")}>${av("stranger")}${chip(sec <= 5 ? "pass" : "fail", `got it at ${sec}s`)}</span>`);
      if (c.judged && !c.chosen && arr(c.defects).length && t.chosen_version) lines.push(`<span${tip(c.defects.map(d => obj(d).problem).filter(Boolean).join("; "))}>${chip("plain", `${c.defects.length} defect${c.defects.length === 1 ? "" : "s"}, remade`)}</span>`);
      h += `<div class="verdicts">${lines.join("")}</div>`;
    }
    setHTML(el, h + "</div></div>");
  }
  const dimName = k => { const d = S.fw && arr(S.fw.dimensions).find(x => x.key === k); return d ? d.name : String(k).replace(/_/g, " "); };

  /* ---------------------------------------------------------------- checks, prompt checker, notebook */
  function decisionBody(V, d) {
    const yesNo = b => (b === true ? "yes" : b === false ? "no" : "not said");
    let h = "";
    if (d.error) h += `<p class="bad">${esc(d.error)}</p>`;
    if (d.rows) h += d.rows.map(r => {
      if (r.kind === "yesno") {
        const word = d.step.name === "brief_verify" ? ["supported", "not supported"] : d.step.name === "gate_facts" ? ["accurate", "not accurate"] : r.avoid ? ["clear", "present"] : ["met", "not met"];
        return `<div class="jq"><div class="jq-q">${r.avoid ? `<span class="kind">must avoid</span> ` : ""}${esc(clip(r.q, 260))}</div>
          <div class="jq-a"><span class="meter" title="Jev's probability of yes"><i style="width:${pct(r.p)}"></i></span><span class="jq-p">${pct(r.p)} yes</span>${chip(r.pass ? "pass" : "fail", word[r.pass ? 0 : 1])}</div></div>`;
      }
      if (r.kind === "choice") return `<div class="jq"><div class="jq-q">${esc(clip(r.q, 260))}</div>
        <div class="jq-a">${chip("plain", String(r.choice).replace(/_/g, " "))}${Object.entries(r.probs).map(([k, p]) => `<span class="jq-p${k === r.choice ? " is-top" : ""}">${esc(k.replace(/_/g, " "))} ${typeof p === "number" ? pct(p) : ""}</span>`).join("")}</div></div>`;
      return `<div class="jq"><div class="jq-q">${esc(clip(r.q, 200))}</div><pre>${esc(pretty(r.raw))}</pre></div>`;
    }).join("");
    if (d.crit) h += (d.storyTitle ? `<p class="dim">“${esc(d.storyTitle)}”</p>` : "") + d.crit.map(c => `<div class="row2"><b>${esc(c.key.replace(/_/g, " "))} ${esc(c.score == null ? "" : c.score)}</b><span>${esc(c.why || "")}</span></div>`).join("");
    if (d.scores) {
      h += Object.entries(d.scores).map(([k, v]) => `<div class="row2${d.low.includes(k) ? " is-low" : ""}"><b>${esc(dimName(k))} ${esc(v == null ? "" : v)}${d.low.includes(k) ? " · below the floor" : ""}</b><span>${esc(obj(d.why[k]).reasoning || "")}</span></div>`).join("");
      if (d.failed.length) h += `<div class="label">Not met in the finished film</div><ul>${d.failed.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
      if (d.defects.length) h += `<div class="label">Defects and the fix asked for</div><ul>${d.defects.map(x => `<li>${obj(x).shot != null ? `Shot ${esc(x.shot)}: ` : ""}${esc(obj(x).problem || "")}${obj(x).fix ? ` <span class="dim">Fix: ${esc(x.fix)}</span>` : ""}</li>`).join("")}</ul>`;
      const e = d.effect;
      if (Object.keys(e).length) h += `<div class="label">Predicted effect</div><ul>${[["Works on", e.works_on], ["Loses", e.loses], ["Weakest part", e.weakest_component], ["Suggested change", e.change]].filter(x => x[1]).map(x => `<li><b>${x[0]}:</b> ${esc(x[1])}</li>`).join("")}</ul>`;
      const r = Object.entries(d.response);
      if (r.length) h += `<div class="label">Predicted response</div><ul>${r.map(([k, x]) => `<li><b>${esc(k.replace(/_/g, " "))}:</b> ${esc(obj(x).level || "")}${obj(x).why ? ` <span class="dim">${esc(x.why)}</span>` : ""}</li>`).join("")}</ul>`;
    }
    if (d.cold) {
      const c = d.cold, a3 = obj(c.after_3_seconds), act = obj(c.would_i_act);
      h += `<ul>${[["After 3 seconds I thought it was", a3.what_i_think_this_is], ["Did I know what was being sold after 3 seconds", a3.do_i_know_what_is_being_sold == null ? null : yesNo(a3.do_i_know_what_is_being_sold)],
        ["What is being sold", c.what_is_being_sold], ["What it does for me", c.what_it_does_for_me], ["The story in one sentence", c.story_in_one_sentence],
        ["Product shown clearly", c.is_the_product_itself_shown_clearly == null ? null : yesNo(c.is_the_product_itself_shown_clearly)],
        ["I would have scrolled away at second", c.second_i_would_have_scrolled_away], ["Would I act", act.answer == null ? null : `${yesNo(act.answer)}${act.why ? ". " + act.why : ""}`]]
        .filter(x => x[1] != null && x[1] !== "").map(x => `<li><b>${x[0]}:</b> ${esc(x[1])}</li>`).join("")}</ul>`;
      if (arr(c.confusing_or_wrong).length) h += `<div class="label">Confusing or wrong</div><ul>${c.confusing_or_wrong.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
    }
    if (d.items) h += `<ul>${d.items.map(i => `<li>${chip(i.ok === false ? "change" : "pass", i.ok === false ? "corrected" : "accurate")} “${esc(i.text)}”${i.ok === false ? ` <span class="dim">${esc(i.problem || "")}${i.corrected ? ` Changed to “${esc(i.corrected)}”.` : ""}</span>` : ""}</li>`).join("")}</ul>`;
    if (d.issues) h += `<ul>${d.issues.map(x => `<li>${obj(x).shot != null ? `Shot ${esc(x.shot)}: ` : ""}${esc(obj(x).problem || "")}${obj(x).fix ? ` <span class="dim">Fix: ${esc(x.fix)}</span>` : ""}</li>`).join("")}</ul>`;
    if (d.claims) h += `<ul>${d.claims.map(x => `<li>${chip(x.supported === false ? "fail" : "pass", x.supported === false ? "not supported" : "supported")} ${esc(x.id || "")}${x.why ? ` <span class="dim">${esc(x.why)}</span>` : ""}</li>`).join("")}</ul>`;
    if (d.sheets) h += `<ul>${d.sheets.map(x => `<li>${chip(x.pass === false ? "fail" : "pass", x.pass === false ? "sent back" : "accepted")} ${esc(x.name)}${x.problem ? ` <span class="dim">${esc(x.problem)}</span>` : ""}</li>`).join("")}</ul>`;
    if (d.frames) h += `<ul>${d.frames.map(x => `<li>${chip(x.ok === false || x.text_ok === false ? "fail" : "pass", x.ok === false || x.text_ok === false ? "flagged" : "matches")} Shot ${esc(x.shot)}${x.problem ? ` <span class="dim">${esc(x.problem)}</span>` : ""}${x.text_seen ? ` <span class="dim">Text seen: “${esc(x.text_seen)}”</span>` : ""}</li>`).join("")}</ul>`;
    if (d.note) h += `<p>${esc(d.note)}</p>`;
    if (arr(d.mustFix).length) h += `<div class="label">Must fix</div><ul>${d.mustFix.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
    return h + `<button type="button" class="link" data-agent="${d.by}" data-step="${esc(d.step.id)}">See this step's prompt and full answer</button>`;
  }
  function checksHTML(V) {
    if (!V.decisions.length) return `<p class="dim pad">No checks yet</p>`;
    return V.decisions.slice().reverse().map(d => {
      const k = "d-" + d.step.id, open = S.open.has(k);
      return `<details class="dec" data-k="${k}"${open ? " open" : ""}><summary title="${esc(BY_ID[d.by].name)}: ${esc(d.title)}. ${esc(d.verdict)}">${av(d.by)}<span class="dec-txt">${esc(d.title)}</span>${chip(TONE_CHIP[d.tone] || "plain", clip(d.verdict, 30))}</summary>
        ${open ? `<div class="dec-body">${decisionBody(V, d)}</div>` : ""}</details>`;
    }).join("");
  }
  function lintHTML(V) {
    const lint = V.t.prompt_lint;
    const intro = "";
    if (lint === undefined) return intro + `<p class="dim pad">${V.t.finished_at ? "Not in this trace" : "Not run yet"}</p>`;
    if (!arr(lint).length) return intro + `<p class="dim pad">No warnings</p>`;
    return intro + `<ul class="lint">${lint.map(w => { const s = String(w), i = s.indexOf(": "); return `<li>${i > 0 && i < 80 ? `<b>${esc(s.slice(0, i))}</b><span>${esc(s.slice(i + 2))}</span>` : `<span>${esc(s)}</span>`}</li>`; }).join("")}</ul>`;
  }
  function notebookHTML(V) {
    const t = V.t, mem = obj(t.memory_read), human = arr(mem.human), lessons = arr(mem.lessons), past = arr(mem.past);
    const wrote = [...new Set(arr(t.lessons_written).map(l => obj(l).lesson).filter(Boolean))];
    const sent = arr(S.sent[S.slug]);
    let h = `<div class="label" title="What this run read from the notebook before it started">Read before this run</div>`;
    if (!human.length && !lessons.length && !past.length) h += `<p class="dim pad">${t.memory_read === undefined ? "Not in this trace" : "Nothing yet"}</p>`;
    if (human.length) h += `<h3>From people <span class="rail-n">${human.length}</span></h3><ul class="notes is-human">${human.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
    if (lessons.length) h += `<h3>Lessons <span class="rail-n">${lessons.length}</span></h3><ul class="notes">${lessons.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`;
    if (past.length) h += `<h3>Earlier runs <span class="rail-n">${past.length}</span></h3><ol class="past">${past.map(r => `<li><span class="past-score">${esc(r.score == null ? "–" : r.score)}</span><span><b>${esc(r.title || r.run_id || "")}</b>${r.lens ? ` <span class="dim">${esc(r.lens)}</span>` : ""}</span></li>`).join("")}
      ${t.final_score != null ? `<li class="is-now"><span class="past-score">${esc(t.final_score)}</span><span><b>${esc(obj(t.chosen_story).title || "This run")}</b> <span class="dim">this run</span></span></li>` : ""}</ol>`;
    h += `<div class="label">Written by this run</div>`;
    h += wrote.length ? `<ul class="notes is-new">${wrote.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p class="dim pad">${t.finished_at ? "None" : "Written when the run ends"}</p>`;
    if (sent.length) h += `<div class="label">Sent from here</div><ul class="notes is-human">${sent.map(f => `<li>${esc(f.text)} <span class="dim">${f.saved ? "Saved in the notebook." : "Sent."}</span></li>`).join("")}</ul>`;
    return h;
  }
  function renderTabs(V) {
    if (!V) { setHTML($("tabs"), ""); setHTML($("tabpane"), ""); return; }
    const lint = V.t.prompt_lint, tabs = [["checks", "Checks", V.decisions.length || ""], ["lint", "Prompt checker", arr(lint).length || ""], ["notebook", "Notebook", arr(obj(V.t.memory_read).human).length + arr(obj(V.t.memory_read).lessons).length || ""]];
    setHTML($("tabs"), tabs.map(([k, label, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${label}${n ? ` <span class="rail-n">${n}</span>` : ""}</button>`).join(""));
    setHTML($("tabpane"), S.tab === "lint" ? lintHTML(V) : S.tab === "notebook" ? notebookHTML(V) : checksHTML(V));
  }

  /* ---------------------------------------------------------------- one agent, up close */
  function block(label, value, key) {
    if (value == null || value === "" || (typeof value === "object" && !Object.keys(value).length)) return "";
    const text = pretty(value), full = S.open.has(key), LIMIT = 3000;
    return `<div class="label">${label}</div><pre>${esc(full ? text : clip(text, LIMIT))}</pre>` +
      (text.length > LIMIT ? `<button type="button" class="link" data-more="${key}">${full ? "Show less" : `Show all ${text.length.toLocaleString()} characters`}</button>` : "");
  }
  function stepBody(s) {
    const pics = [];
    (function walk(v, d) {
      if (typeof v === "string") { if (/^https?:\/\/\S+\.(png|jpe?g|webp)(\?\S*)?$/i.test(v) && pics.length < 6) pics.push(v); }
      else if (v && typeof v === "object" && d < 3) Object.values(v).forEach(x => walk(x, d + 1));
    })(s.outputs, 0);
    const tools = arr(s.tool_calls).map(c => obj(c).tool).filter(Boolean);
    return `<div class="step-body">
      ${s.error ? `<div class="label">Error</div><pre class="bad">${esc(s.error)}</pre>` : ""}
      ${block("What it was given", s.inputs, "in-" + s.id)}
      ${block("The prompt", s.prompt, "pr-" + s.id)}
      ${pics.length ? `<div class="label">Images it returned</div><div class="pics">${pics.map(p => `<a href="${esc(p)}" target="_blank" rel="noopener"><img src="${esc(p)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>`).join("")}</div>` : ""}
      ${block("What it returned", s.outputs, "out-" + s.id)}
      ${block("Standing instructions", s.system_prompt, "sys-" + s.id)}
      ${tools.length ? `<div class="label">Tools called</div><p class="mono">${esc(tools.join(", "))}</p>` : ""}</div>`;
  }
  function renderDrawer(V) {
    const el = $("drawer");
    if (!S.sel || !V) { el.hidden = true; setHTML(el, ""); return; }
    const c = BY_ID[S.sel], a = V.agents[S.sel], t = V.t;
    const msgs = arr(t.conversation).filter(m => Crew.agentOfName(m.from) === S.sel || Crew.agentOfName(m.to) === S.sel);
    const total = a.steps.reduce((n, s) => n + (+s.duration_ms || 0), 0);
    let now = "";
    if (a.state === "working") now = a.running.map(r => `<div class="working c-${a.id}"><span class="dots"><i></i><i></i><i></i></span><span><b>${esc(Crew.describe(r.name, r))}</b>${r.model ? ` <span class="dim mono">${esc(r.model)}</span>` : ""}</span>${r.started_at ? `<span class="dim" data-since="${esc(r.started_at)}"></span>` : ""}</div>`).join("");
    else now = `<p>${a.state === "waiting" ? agentStatus(V, a) + "." : a.state === "failed" ? `<span class="bad">${agentStatus(V, a)}</span>` : `Not working right now. Last result: ${agentStatus(V, a)}.`}</p>`;
    const h = `<header class="drawer-head">${av(c.id, "av-lg" + (a.state === "working" ? " is-working" : ""))}
        <div><h2>${esc(c.name)}</h2><p class="dim">${esc(c.title)} · ${c.group === "check" ? "checker" : `film crew, step ${CREW.indexOf(c) + 1} of 10`}</p></div>
        <button type="button" class="btn btn-quiet" data-close>Close</button></header>
      <p class="drawer-does">${esc(c.does)}</p>
      <div class="label">Right now</div>${now}
      ${msgs.length ? `<div class="label">Messages to and from ${esc(c.name)} <span class="rail-n">${msgs.length}</span></div><ul class="dmsgs">${msgs.map(m => `<li><b>${who(Crew.agentOfName(m.from), m.from)}</b> <span class="to">to</span> <b>${who(Crew.agentOfName(m.to), m.to)}</b>: ${esc(clip(m.message, S.open.has("dm") ? 1e6 : 240))}</li>`).join("")}</ul>
        <button type="button" class="link" data-more="dm">${S.open.has("dm") ? "Shorten the messages" : "Show the messages in full"}</button>` : ""}
      <div class="label">Its work in this run <span class="rail-n">${a.steps.length}</span>${a.steps.length ? ` <span class="dim">${dur(total)} in total</span>` : ""}</div>
      ${a.steps.length ? a.steps.slice().reverse().map(s => {
        const k = "st-" + s.id, open = S.open.has(k);
        return `<details class="step${s.error ? " is-bad" : ""}" data-k="${k}"${open ? " open" : ""}><summary><span class="step-t">${esc(Crew.describe(s.name, s))}</span>
          <span class="dim mono">${esc(s.name)}${s.model ? " · " + esc(s.model) : ""} · ${dur(s.duration_ms)}${s.error ? " · failed" : ""}</span></summary>${open ? stepBody(s) : ""}</details>`;
      }).join("") : `<p class="dim">Nothing in the trace yet.</p>`}`;
    el.hidden = false;
    setHTML(el, h);
  }

  /* ---------------------------------------------------------------- replay */
  function replayInit() {
    $("replay-bar").innerHTML = `<span class="replay-label">Replay</span>
      <button type="button" class="btn btn-quiet" data-rp="back" aria-label="One step back">‹</button>
      <button type="button" class="btn btn-go" data-rp="toggle" id="rp-toggle">Pause</button>
      <button type="button" class="btn btn-quiet" data-rp="fwd" aria-label="One step forward">›</button>
      <input type="range" id="rp-range" min="0" max="1" value="0" aria-label="Position in the run">
      <span class="replay-pos" id="rp-pos"></span>
      <label class="sr" for="rp-speed">Speed</label>
      <select id="rp-speed"><option value="0.5">Slow</option><option value="1" selected>Normal</option><option value="2">Fast</option></select>
      <button type="button" class="btn btn-quiet" data-rp="exit">Exit</button>`;
    $("rp-range").addEventListener("input", e => { if (!S.replay) return; S.replay.k = +e.target.value; S.replay.playing = false; S.jump = true; render(); rpSchedule(); });
    $("rp-speed").addEventListener("change", e => { if (S.replay) { S.replay.speed = +e.target.value; rpSchedule(); } });
  }
  function renderReplay() {
    const bar = $("replay-bar");
    bar.hidden = !S.replay;
    if (!S.replay) return;
    const n = S.trace.steps.length, k = S.replay.k, next = S.trace.steps[k];
    const range = $("rp-range");
    range.max = n; if (document.activeElement !== range || +range.value !== k) range.value = k;
    $("rp-toggle").textContent = S.replay.playing ? "Pause" : k >= n ? "Play again" : "Play";
    $("rp-pos").textContent = k >= n ? `End: all ${n} steps` : `Step ${k + 1} of ${n}: ${next.name}`;
  }
  function rpSchedule() {
    clearTimeout(S.rpTimer);
    if (!S.replay || !S.replay.playing) return;
    const steps = S.trace.steps, k = S.replay.k;
    if (k >= steps.length) { S.replay.playing = false; render(); return; }
    const quick = /^(viral_watch_|viral_search|viral_queries|narration_|upload_|sample_frames_|product_photo_prepare|brief_final|checklist_merge|style_bible_checks)/.test(steps[k].name);
    const spoke = Trace.anchors(S.trace).filter(a => a === k - 1).length; // messages that have just appeared need reading time
    S.rpTimer = setTimeout(() => { if (!S.replay) return; S.replay.k++; S.jump = true; render(); rpSchedule(); }, ((quick ? 380 : 1100) + Math.min(spoke, 3) * 1300) / S.replay.speed);
  }
  function rp(action) {
    if (action === "start") { if (!S.trace) return; S.replay = { k: 0, playing: true, speed: +$("rp-speed").value || 1 }; S.cutPick = null; S.jump = true; }
    if (!S.replay) return;
    const n = S.trace.steps.length;
    if (action === "exit") { clearTimeout(S.rpTimer); S.replay = null; S.jump = true; render(); return; }
    if (action === "toggle") { if (S.replay.k >= n) S.replay.k = 0; S.replay.playing = !S.replay.playing; }
    if (action === "back") { S.replay.k = Math.max(0, S.replay.k - 1); S.replay.playing = false; }
    if (action === "fwd") { S.replay.k = Math.min(n, S.replay.k + 1); S.replay.playing = false; }
    S.jump = true; render(); rpSchedule();
  }

  /* ---------------------------------------------------------------- drawing everything */
  function derive(t) {
    const state = Trace.runState(t, { staleMs: S.stale, replay: !!S.replay && S.replay.k < S.trace.steps.length });
    const m = store.get("studio.modes", {})[S.slug];
    const remembered = m && t.started_at && Date.parse(t.started_at) >= m.at - 15000 ? m.mode : null;
    const agents = Trace.agents(t);
    // A run that has stopped still lists the steps it was in the middle of. Those agents are not working.
    if (state.key === "blocked") for (const a of Object.values(agents)) if (a.state === "working") a.state = "stalled";
    return { t, state, mode: Trace.runMode(S.trace, remembered), agents, sums: Trace.summaries(t), threads: Trace.threads(t), decisions: Trace.decisions(t), cuts: Trace.cuts(t) };
  }
  function tickClocks() {
    document.querySelectorAll("[data-since]").forEach(el => { const t0 = Date.parse(el.dataset.since); if (isFinite(t0)) el.textContent = span((Date.now() - t0) / 1000); });
  }
  function render() {
    document.body.dataset.view = S.view;
    $("home").hidden = S.view !== "home"; $("studio").hidden = S.view !== "studio";
    renderNotice();
    if (S.view === "home") { renderBar(null); renderHome(); return; }
    let V = null;
    if (S.trace && !S.pending) {
      try { V = derive(S.replay ? Trace.sliceAt(S.trace, S.replay.k) : S.trace); }
      catch (e) { console.error(e); V = null; S.missing = true; }
    }
    document.body.classList.toggle("has-drawer", !!S.sel && !!V);
    renderBar(V); renderRail(V); renderReplay(); renderStage(V); renderStream(V); renderOutput(V); renderTabs(V); renderDrawer(V);
    const say = $("say-field");
    say.disabled = DEMO; $("say-btn").disabled = DEMO;
    if (DEMO) say.placeholder = "Off on mock data";
    tickClocks();
  }

  // Links for the presenter: &agent=quill opens an agent, &tab=notebook picks a tab, &replay=play starts the
  // replay, &replay=40 opens it paused at step 40 and &open=d-step-27 opens that check.
  function deepLink(d) {
    if (d.tab && /^(checks|lint|notebook)$/.test(d.tab)) S.tab = d.tab;
    if (d.open) d.open.split(",").forEach(k => S.open.add(k));
    if (d.agent && BY_ID[d.agent]) S.sel = d.agent;
    if (d.replay != null && S.trace) {
      rp("start");
      if (d.replay !== "play" && d.replay !== "") { S.replay.playing = false; S.replay.k = Math.max(0, Math.min(S.trace.steps.length, +d.replay || 0)); rpSchedule(); }
    }
    S.jump = true; render();
  }

  /* ---------------------------------------------------------------- moving between views */
  function setURL(slug, push) {
    const p = new URLSearchParams(location.search);
    if (slug) p.set("run", slug); else p.delete("run");
    const url = location.pathname + (p.toString() ? "?" + p.toString().replace(/%2F/g, "/") : "");
    if (push) history.pushState({}, "", url); else history.replaceState({}, "", url);
  }
  function openRun(slug, push) {
    clearTimeout(S.rpTimer);
    Object.assign(S, { view: "studio", slug, path: null, text: "", trace: null, stale: null, missing: false, replay: null, sel: null, cutPick: null, log: "", jump: true, planShown: false });
    S.open.clear();
    if (S.pending && S.pending.slug !== slug) S.pending = null;
    setURL(slug, push);
    render(); tick();
  }
  function goHome(push) {
    clearTimeout(S.rpTimer);
    Object.assign(S, { view: "home", slug: null, trace: null, replay: null, sel: null, pending: null });
    setURL(null, push);
    S.ticks = 0; render(); tick();
  }

  async function sendFeedback() {
    const f = $("say-field"), status = $("say-status"), text = f.value.trim();
    if (DEMO || !text || !S.slug) return;
    $("say-btn").disabled = true; status.textContent = "Sending…";
    try {
      await api("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief: S.slug, text }) });
      const item = { text, saved: false };
      (S.sent[S.slug] = S.sent[S.slug] || []).push(item);
      f.value = ""; grow(f); S.jump = true;
      status.textContent = "";
      try { item.saved = arr(await getJSON(`${MEMORY}/lessons.json`)).some(l => obj(l).scope === "human" && String(l.lesson).trim() === text); } catch (e) { /* the note still went through the API */ }
    } catch (e) { status.textContent = `Could not send: ${e.message}.`; }
    $("say-btn").disabled = false; render();
  }

  /* ---------------------------------------------------------------- events */
  document.addEventListener("click", e => {
    const hit = sel => e.target.closest(sel);
    let b;
    if ((b = hit("[data-rec]"))) { recToggle(b.dataset.rec); return; }
    if ((b = hit("[data-mode]"))) { S.mode = b.dataset.mode; store.set("studio.mode", S.mode); render(); return; }
    if ((b = hit("[data-stored]"))) { S.stored = S.briefs.find(x => x.slug === b.dataset.stored) || null; $("stored").open = false; render(); return; }
    if (hit("[data-unstore]")) { S.stored = null; render(); $("brief-field").focus(); return; }
    if ((b = hit("[data-run]"))) { openRun(b.dataset.run, true); return; }
    if ((b = hit("[data-rp]"))) { rp(b.dataset.rp); return; }
    if ((b = hit("[data-act='draft']"))) { if (confirm("Make a draft video from this brief? This calls the paid video model.")) start({ brief: S.slug, mode: "draft" }); return; }
    if ((b = hit("[data-close]"))) { S.sel = null; render(); return; }
    if ((b = hit("[data-more]"))) { const k = b.dataset.more; S.open.has(k) ? S.open.delete(k) : S.open.add(k); render(); return; }
    if ((b = hit("[data-retry]"))) { S.bad.delete(b.dataset.retry); render(); return; }
    if ((b = hit("[data-cut]"))) { S.cutPick = b.dataset.cut; render(); return; }
    if ((b = hit("[data-tab]"))) { S.tab = b.dataset.tab; render(); $("tabpane").scrollTop = 0; return; }
    if ((b = hit("[data-agent]"))) {
      if (!b.dataset.agent) return;
      S.sel = S.sel === b.dataset.agent && !b.dataset.step ? null : b.dataset.agent;
      if (b.dataset.step) S.open.add("st-" + b.dataset.step);
      render();
      if (b.dataset.step) { const d = document.querySelector(`#drawer [data-k="st-${CSS.escape(b.dataset.step)}"]`); if (d) d.scrollIntoView({ block: "start" }); } else $("drawer").scrollTop = 0;
      return;
    }
  });
  // <details> keep their open state across redraws, and fill in their contents the first time they open.
  document.addEventListener("toggle", e => {
    const d = e.target, k = d && d.dataset && d.dataset.k;
    if (!k || d.open === S.open.has(k)) return;
    d.open ? S.open.add(k) : S.open.delete(k);
    render();
  }, true);
  document.addEventListener("error", e => { if (e.target && e.target.tagName === "VIDEO" && e.target.src) { S.bad.add(e.target.src); render(); } }, true);
  document.addEventListener("keydown", e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (e.key === "Escape" && S.sel) { S.sel = null; render(); return; }
    if (!S.replay || typing) return;
    if (e.key === " ") { e.preventDefault(); rp("toggle"); }
    if (e.key === "ArrowRight") rp("fwd");
    if (e.key === "ArrowLeft") rp("back");
  });
  $("composer").addEventListener("submit", e => {
    e.preventDefault();
    const typed = $("brief-field").value.trim();
    if (S.stored) { start({ brief: S.stored.slug, mode: S.mode }); return; }
    if (!typed) { $("brief-field").focus(); return; }
    start({ ...splitBrief(typed), mode: S.mode }, typed);
  });
  $("brief-field").addEventListener("input", e => { grow(e.target); if (S.view === "home") renderHome(); });
  $("brief-field").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); } });
  $("say-field").addEventListener("input", e => grow(e.target));
  $("say-field").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("say").requestSubmit(); } });
  $("say").addEventListener("submit", e => { e.preventDefault(); sendFeedback(); });
  $("run-pick").addEventListener("change", e => openRun(e.target.value, true));
  $("replay-btn").addEventListener("click", () => rp("start"));
  $("new-btn").addEventListener("click", () => goHome(true));
  $("brand").addEventListener("click", e => { e.preventDefault(); goHome(true); });
  addEventListener("popstate", () => { const run = new URLSearchParams(location.search).get("run"); run ? openRun(run, false) : goHome(false); });

  /* ---------------------------------------------------------------- go */
  replayInit();
  api("/api/briefs").then(list => { S.briefs = arr(list); for (const b of S.briefs) S.names[b.slug] = b.name; render(); }).catch(() => { S.apiDown = true; render(); });
  getJSON("quality_framework.json").then(f => { S.fw = f; render(); }).catch(() => {});
  const first = params.get("run");
  if (first) { openRun(first, false); S.deep = { agent: params.get("agent"), tab: params.get("tab"), replay: params.get("replay"), open: params.get("open") }; }
  else { render(); tick(); }
  setInterval(tick, POLL_MS);
  setInterval(tickClocks, 1000);
})();
