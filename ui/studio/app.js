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
  const MODE = "draft";                           // the page has no mode choice: every run it starts is a draft
  const DEFAULT_MODE = MODE;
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
    briefText: {}, replay: null, rpTimer: null, sel: null, tab: "log", panel: false, versions: null, cutPick: null, jump: true,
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
      if (S.view === "studio") { await loadTrace(); if (S.ticks % 8 === 0) await loadVersions(); } else await loadRunInfo();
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
  function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 230) + "px"; }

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
    document.body.classList.toggle("is-rec", Rec.state === "recording");
    if (msg != null && Rec.field) recStatus().textContent = msg;
  }
  async function recToggle(fieldId) {
    if (Rec.state === "recording") { Rec.mr.stop(); return; }
    if (Rec.state !== "idle") return;
    Rec.field = fieldId;
    if (!navigator.mediaDevices || !window.MediaRecorder) { recPaint("This browser cannot record. Type instead."); return; }
    try { Rec.stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { recPaint(e && e.name === "NotFoundError" ? "No microphone was found. Type or paste instead." : "The microphone is blocked. Allow it in the browser's address bar, or type instead."); return; }
    const kind = ["audio/webm", "audio/mp4", "audio/wav"].find(k => MediaRecorder.isTypeSupported(k));
    Rec.mr = new MediaRecorder(Rec.stream, kind ? { mimeType: kind } : undefined);
    Rec.chunks = [];
    Rec.mr.ondataavailable = e => { if (e.data && e.data.size) Rec.chunks.push(e.data); };
    Rec.mr.onstop = recSend;
    Rec.mr.start();
    Rec.state = "recording"; Rec.t0 = Date.now();
    try { // the live level drives the meter and the crew's reaction
      const AC = window.AudioContext || window.webkitAudioContext;
      Rec.ac = new AC();
      const an = Rec.ac.createAnalyser(), buf = new Uint8Array(256);
      an.fftSize = 256; Rec.ac.createMediaStreamSource(Rec.stream).connect(an);
      const level = () => {
        if (Rec.state !== "recording") { document.documentElement.style.setProperty("--lvl", "0"); return; }
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const v of buf) sum += ((v - 128) / 128) ** 2;
        document.documentElement.style.setProperty("--lvl", Math.min(1, Math.sqrt(sum / buf.length) * 4).toFixed(2));
        requestAnimationFrame(level);
      };
      level();
    } catch (e) { /* no level meter in this browser; recording still works */ }
    const say = () => recPaint(`Recording ${span((Date.now() - Rec.t0) / 1000)}`);
    say(); Rec.timer = setInterval(say, 1000);
  }
  async function recSend() {
    clearInterval(Rec.timer);
    Rec.stream.getTracks().forEach(t => t.stop());
    const type = ((Rec.mr.mimeType || (Rec.chunks[0] && Rec.chunks[0].type) || "audio/webm").split(";")[0]) || "audio/webm";
    const blob = new Blob(Rec.chunks, { type });
    if (Rec.ac) { try { Rec.ac.close(); } catch (e) { /* already closed */ } Rec.ac = null; }
    if (blob.size < 1000) { Rec.state = "idle"; recPaint("Nothing was recorded. Press the microphone, speak for a second or two, then press it again."); if (S.view === "home") renderHome(); return; }
    Rec.state = "sending"; recPaint("Transcribing");
    try {
      const j = await api("/api/transcribe" + (MOCK_SPEECH ? "?mock=1" : ""), { method: "POST", headers: { "Content-Type": type }, body: blob });
      const text = String(obj(j).text || "").trim();
      if (!text) { Rec.state = "idle"; recPaint("No words were heard. Try again a little closer to the microphone."); return; }
      const f = $(Rec.field);
      f.value = (f.value.trim() ? f.value.trim() + " " : "") + text;
      grow(f); f.focus(); f.dispatchEvent(new Event("input"));
      Rec.state = "idle"; recPaint(MOCK_SPEECH ? "Mock transcript" : "");
    } catch (e) { Rec.state = "idle"; recPaint(/no audio/.test(e.message) ? "Nothing was recorded. Try again and speak for a second or two." : `Could not turn that into text (${e.message}). Try again, or type instead.`); }
  }

  /* ---------------------------------------------------------------- small pieces of HTML */
  const av = (id, cls, style) => `<span class="av c-${id || "none"}${id && BY_ID[id].group === "check" ? " sq" : ""} ${cls || ""}"${style ? ` style="${style}"` : ""}>${id ? Crew.mark(id) : ""}</span>`;
  const who = (id, raw) => esc(id ? BY_ID[id].name : raw || "");
  const chip = (tone, text) => (text == null || text === "" ? "" : `<span class="chip chip-${tone}">${esc(text)}</span>`);
  const TONE_CHIP = { fail: "fail", pass: "pass", keep: "pass", change: "change", revise: "change", fix: "change", reply: "plain", info: "plain" };

  /* ---------------------------------------------------------------- top bar and notices */
  function renderBar(V) {
    const studio = S.view === "studio";
    const slugs0 = Object.keys(S.live);
    $("bar-run").hidden = !(studio || (S.showRuns && slugs0.length)); $("new-btn").hidden = !studio;
    $("runs-btn").hidden = studio || !slugs0.length;
    if (!studio) {
      const p = $("run-pick");
      if (setHTML(p, `<option value=""></option>` + slugs0.map(x => `<option value="${esc(x)}">${esc(S.names[x] || x)}</option>`).join(""))) p.value = "";
      setHTML($("run-state"), ""); setHTML($("run-meta"), "");
    }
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
      const bits = [];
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

  /* ---------------------------------------------------------------- the ring */
  // The 14 faces sit on one circle: the film crew clockwise from the top in pipeline order, then the four
  // checkers as their own arc. Positions are in a 1000-unit square so the SVG lines and the faces agree.
  const ANG = {};
  CREW.forEach((c, i) => { ANG[c.id] = i < 10 ? -90 + 23 * i : 159 + 23 * (i - 10); });
  const R_RING = 430, R_IN = 388, R_WIRE = 332;
  // Not a perfect circle: each agent has its own distance, angle offset and size, fixed per agent.
  const JIT = { pip: [14, -3, 1.1], radar: [-30, 4, 0.92], tally: [30, -2, 1], quill: [-14, 3, 1.14], hue: [34, -4, 0.94], slate: [-32, 2, 1.06], mimic: [20, 5, 0.9],
                lens: [-20, -3, 1.1], echo: [32, 2, 0.96], splice: [-26, -5, 1.04], jev: [8, 4, 1.14], iris: [-34, -2, 0.98], stranger: [26, 3, 0.9], facts: [-12, -4, 1.02] };
  const pt = (id, r, loose) => { const j = JIT[id], a = (ANG[id] + (loose ? j[1] * 0.3 : 0)) * Math.PI / 180, rr = r + (loose ? j[0] : 0); return [500 + rr * Math.cos(a), 500 + rr * Math.sin(a)]; };
  const xy = p => p[0].toFixed(1) + " " + p[1].toFixed(1);
  function arcPath(a, b, r) { // from one agent to another along a circle, the short way round
    const d = (((ANG[b] - ANG[a]) % 360) + 540) % 360 - 180;
    return `M${xy(pt(a, r))}A${r} ${r} 0 0 ${d > 0 ? 1 : 0} ${xy(pt(b, r))}`;
  }
  const wirePath = (a, b) => `M${xy(pt(a, R_IN - 26))}L${xy(pt(a, R_WIRE))}${arcPath(a, b, R_WIRE).replace(/^M[^A]+/, "")}L${xy(pt(b, R_IN - 26))}`;
  // Which agent's work a Jev step rules on.
  const CHECKED = [[/^brief_verify/, "pip"], [/^checklist_tag/, "tally"], [/^(gate_story_|tiebreak_)/, "quill"], [/^(gate_shot_list|gate_facts)/, "slate"]];
  const checkedBy = name => (CHECKED.find(x => x[0].test(name)) || [])[1] || null;
  // The one probability that decided a Jev ruling: the question that failed, or the least sure pass.
  function decisive(rows) {
    const yn = arr(rows).filter(r => r.kind === "yesno");
    if (yn.length) {
      const f = yn.find(r => !r.pass);
      return f ? pct(f.p) + " yes" : pct(Math.min(...yn.map(r => (r.avoid ? 1 - r.p : r.p))));
    }
    const ch = arr(rows).find(r => r.kind === "choice" && r.conf != null);
    return ch ? pct(ch.conf) : "";
  }
  function buildRing(el) {
    el.insertAdjacentHTML("afterbegin", `<svg class="ring-svg" viewBox="0 0 1000 1000" aria-hidden="true"></svg>` + CREW.map(c =>
      `<button type="button" class="rf" data-agent="${c.id}" title="${esc(c.name)}: ${esc(c.does)}">${av(c.id)}<span class="rf-name">${esc(c.name)}</span><span class="rf-badge"></span><span class="rf-bub"></span></button>`).join(""));
    // a slow drift of a few pixels, each on its own path and period
    el.querySelectorAll(".rf").forEach((b, i) => {
      const v = n => ((i + n) % 2 ? 1 : -1) * (5 + ((i * n) % 4)); // 5 to 8 px each way, so every agent travels 10 to 16 px
      b.style.setProperty("--ax", v(5) + "px"); b.style.setProperty("--ay", v(7) + "px");
      b.style.setProperty("--bx", -v(11) + "px"); b.style.setProperty("--by", -v(4) + "px");
      b.style.setProperty("--cx", v(2) + "px"); b.style.setProperty("--cy", -v(8) + "px");
      b.style.setProperty("--tilt", (3 + (i % 3)) * (i % 2 ? 1 : -1) + "deg");
      b.style.setProperty("--dp", 4.5 + (i * 3) % 4 + "s"); b.style.setProperty("--dd", -(i * 1.7) + "s");
      b.style.width = (9.4 * JIT[b.dataset.agent][2]).toFixed(2) + "%";
      b.classList.toggle("is-left", Math.cos(ANG[b.dataset.agent] * Math.PI / 180) < -0.05);
    });
  }
  // F: per agent { state, flash, badge, look:[dx,dy] }. fx: { hand:[from,to], wire:[from,to] }.
  function paintRing(el, F, fx) {
    let svg = "";
    if (fx.hand) svg += `<path class="ring-hand" pathLength="100" d="${arcPath(fx.hand[0], fx.hand[1], R_RING)}"/>`;
    if (fx.wire) svg += `<path class="ring-wire" pathLength="100" d="${wirePath(fx.wire[0], fx.wire[1])}"/><circle class="ring-end" r="7" cx="${pt(fx.wire[1], R_IN - 26)[0].toFixed(1)}" cy="${pt(fx.wire[1], R_IN - 26)[1].toFixed(1)}"/>`;
    setHTML(el.querySelector(".ring-svg"), svg);
    el.querySelectorAll(".rf").forEach(b => {
      const id = b.dataset.agent, f = F[id] || {}, p = pt(id, (f.state === "working" ? R_IN : R_RING) - (f.lean ? 30 : 0), true);
      b.className = `rf is-${f.state || "idle"}${f.flash ? " flash-" + f.flash : ""}${S.sel === id ? " is-sel" : ""}${b.classList.contains("is-left") ? " is-left" : ""}${b.classList.contains("has-bub") ? " has-bub" : ""}`;
      b.style.left = p[0] / 10 + "%"; b.style.top = p[1] / 10 + "%";
      const face = b.querySelector(".av");
      face.className = `av c-${id}${BY_ID[id].group === "check" ? " sq" : ""} is-${f.state || "idle"} is-speaking`;
      b.dataset.look = f.look ? "1" : ""; // a look that comes from the trace or the brief box wins over the pointer
      if (f.look) { face.style.setProperty("--lx", f.look[0].toFixed(1) + "px"); face.style.setProperty("--ly", f.look[1].toFixed(1) + "px"); }
      const badge = b.querySelector(".rf-badge");
      if (badge.textContent !== (f.badge || "")) badge.textContent = f.badge || "";
    });
  }
  // Eyes follow the pointer unless the agent has something real to look at.
  let ptr = null, aimAt = 0;
  function aimAll() {
    if (!ptr) return;
    $(S.view === "home" ? "ring-home" : "ring-run").querySelectorAll(".rf").forEach(b => {
      if (b.dataset.look) return;
      const r = b.getBoundingClientRect(), dx = ptr[0] - (r.left + r.width / 2), dy = ptr[1] - (r.top + r.height / 2), d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 140) * 3.2;
      const face = b.querySelector(".av");
      face.style.setProperty("--lx", (dx / d * k).toFixed(1) + "px"); face.style.setProperty("--ly", (dy / d * k).toFixed(1) + "px");
      // the whole avatar leans a few degrees and a few pixels toward the pointer
      b.style.setProperty("--lean", (dx / d * Math.min(1, d / 200) * 6).toFixed(1) + "deg");
      b.style.setProperty("--px", (dx / d * k * 1.2).toFixed(1) + "px"); b.style.setProperty("--py", (dy / d * k * 1.2).toFixed(1) + "px");
    });
  }
  addEventListener("pointermove", e => { ptr = [e.clientX, e.clientY]; const now = performance.now(); if (now - aimAt > 40) { aimAt = now; aimAll(); } });
  const toward = (a, b) => { const p = pt(a, R_RING), q = pt(b, R_RING), d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / d * 3.4, (q[1] - p[1]) / d * 3.4]; };

  function renderHome() {
    $("start-btn").disabled = DEMO;
    // Idle: only the blink. While you write or record the brief, the crew looks at it.
    const F = {}, listening = document.activeElement === $("brief-field") || Rec.state === "recording";
    if (listening) for (const c of CREW) { const p = pt(c.id, R_RING, true), d = Math.hypot(500 - p[0], 500 - p[1]); F[c.id] = { lean: true, look: [(500 - p[0]) / d * 3.4, (500 - p[1]) / d * 3.4] }; }
    paintRing($("ring-home"), F, {});
    aimAll();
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

  /* ---------------------------------------------------------------- the live loop */
  function briefParts(V) {
    const t = V && V.t, path = t && t.brief;
    let text = (path && S.briefText[path]) || (S.pending && S.pending.typed) || "";
    let name = S.names[S.slug] || S.slug;
    const head = text.match(/^#\s+(.+)$/m);
    if (head) { name = head[1].trim(); text = text.replace(head[0], ""); }
    return { name, text: text.replace(/^URL:\s*/m, "").trim() };
  }
  // What the ring shows, each piece from the trace: who is in `running`, the newest message as a line from
  // sender to receiver, Jev's latest ruling as a pass or fail flash on the agent it checked, and the arc
  // between the crew member who last finished and the one now working.
  function loopState(V) {
    const t = V.t, steps = t.steps, F = {}, fx = {}, live = !t.finished_at && V.state.key !== "blocked";
    for (const c of CREW) F[c.id] = { state: V.agents[c.id].state };
    let say = null;
    if (!live) return { F, fx, say };
    const lastStep = steps[steps.length - 1];
    const msgs = arr(t.conversation), an = Trace.anchors(t), m = msgs[msgs.length - 1];
    if (m && an[an.length - 1] >= steps.length - 2) {
      const a = Crew.agentOfName(m.from), b = Crew.agentOfName(m.to);
      if (a) say = { a, b: b && b !== a ? b : null, to: m.to, text: String(m.message || "") };
      if (a && b && a !== b) { fx.wire = [a, b]; F[a].look = toward(a, b); F[b].look = toward(b, a); }
    }
    if (lastStep && !lastStep.error && Crew.agentOfStep(lastStep.name, lastStep.model) === "jev") {
      const who = checkedBy(lastStep.name), d = Trace.decisionOf(t, lastStep);
      if (who) {
        F[who].flash = d.tone === "fail" ? "fail" : d.tone === "pass" ? "pass" : "info";
        F[who].badge = decisive(d.rows);
        if (!fx.wire) { F.jev.look = toward("jev", who); F[who].look = toward(who, "jev"); }
      }
    }
    const now = CREW.slice(0, 10).map(c => V.agents[c.id]).find(a => a.state === "working");
    if (now) {
      const prev = steps.slice().reverse().map(s => Crew.agentOfStep(s.name, s.model)).find(id => id && id !== now.id && BY_ID[id].group === "crew");
      if (prev) fx.hand = [prev, now.id];
    }
    return { F, fx, say };
  }
  // Speech bubbles: an agent's latest action, in its own words where the trace has a message and as the
  // plain step description otherwise. Each pops in when it changes and fades after a few seconds; three at most.
  const BUB_MS = 6500, bubs = {};
  function bubbleFeed(V) {
    const t = V.t, out = {}, live = !t.finished_at && V.state.key !== "blocked";
    if (!live) return out;
    for (const r of arr(t.running)) { const a = Crew.agentOfStep(r.name, r.model); if (a) out[a] = { key: "run:" + r.name, text: Crew.describe(r.name, r) }; }
    const last = t.steps[t.steps.length - 1];
    if (last) {
      const a = Crew.agentOfStep(last.name, last.model);
      if (a && !out[a]) {
        let text = Crew.describe(last.name, last);
        if (last.error) text = "Failed: " + last.error;
        else if (a === "jev") {
          const d = Trace.decisionOf(t, last), f = d.rows.find(r => r.kind === "yesno" && !r.pass), p = decisive(d.rows);
          text = d.tone === "fail" ? "Failed: " + (f ? f.q : d.verdict) : d.tone === "pass" ? "Passed" + (p ? " · " + p : "") : d.verdict.replace(/^./, c => c.toUpperCase());
        } else { const r = resultOf(last); if (r) text = r; }
        out[a] = { key: "step:" + last.id, text };
      }
    }
    const msgs = arr(t.conversation), an = Trace.anchors(t), m = msgs[msgs.length - 1], a = m && Crew.agentOfName(m.from);
    if (a && an[an.length - 1] >= t.steps.length - 2 && (!out[a] || !/^run:/.test(out[a].key))) out[a] = { key: "msg:" + (msgs.length - 1), text: String(m.message || "") };
    return out;
  }
  function paintBubbles(feed) {
    const now = Date.now();
    if (feed) for (const [id, b] of Object.entries(feed)) if (!bubs[id] || bubs[id].key !== b.key || bubs[id].run !== S.slug) bubs[id] = { key: b.key, text: clip(b.text, 70), at: now, run: S.slug };
    const show = Object.entries(bubs).filter(([, b]) => b.run === S.slug && now - b.at < BUB_MS).sort((x, y) => y[1].at - x[1].at).slice(0, 3).map(x => x[0]);
    $("ring-run").querySelectorAll(".rf").forEach(b => {
      const id = b.dataset.agent, on = show.includes(id), el = b.querySelector(".rf-bub");
      if (on && el.textContent !== bubs[id].text) el.textContent = bubs[id].text;
      b.classList.toggle("has-bub", on);
      // a bubble opens away from the centre; with no room at the edge of the window it opens the other way
      const r = b.getBoundingClientRect();
      b.classList.toggle("bub-flip", (b.classList.contains("is-left") ? r.left : innerWidth - r.right) < 232);
    });
  }
  function filmOptions(V) {
    const t = V.t, cuts = V.cuts, opts = [];
    if (t.output_video) opts.push({ key: "final", label: `Final${t.chosen_version ? ` (${t.chosen_version})` : ""}`, file: t.output_video, cut: cuts.find(c => c.chosen) || null });
    for (const c of cuts) opts.push({ key: c.version, label: `Cut ${c.version}`, file: c.file, cut: c });
    const pick = opts.find(o => o.key === S.cutPick) || (opts.length ? (opts[0].key === "final" ? opts[0] : opts[opts.length - 1]) : null);
    return { opts, pick };
  }
  function renderLoop(V) {
    const ring = $("ring-run"), centre = $("centre"), under = $("under");
    if (!V) {
      paintRing(ring, {}, {});
      const b = briefParts(null);
      setHTML(centre, S.pending ? `<div class="centre-brief"><b>${esc(b.name)}</b><p>${esc(b.text)}</p><span class="dots"><i></i><i></i><i></i></span></div>` : S.missing ? `<div class="centre-brief"><p>No trace for “${esc(S.slug)}”</p></div>` : "");
      setHTML(under, S.pending ? `<div class="loop-say"><code>${esc(S.pending.command)}</code></div>${S.log ? `<pre class="log">${esc(S.log)}</pre>` : ""}` : "");
      return;
    }
    const { F, fx } = loopState(V), { opts, pick } = filmOptions(V), t = V.t;
    paintRing(ring, F, fx);
    paintBubbles(bubbleFeed(V));
    // centre: the brief, then the film as soon as a cut exists
    if (pick) {
      const url = fileURL(pick.file);
      centre.className = "centre is-film";
      setHTML(centre, S.bad.has(url) ? `<div class="centre-brief"><b>File did not load</b><p><code>${esc(pick.file)}</code></p><button type="button" class="link" data-retry="${esc(url)}">Try again</button></div>`
        : `<video controls playsinline preload="metadata" src="${esc(url)}"></video>`);
    } else {
      const b = briefParts(V), lens = V.agents.lens;
      centre.className = "centre";
      setHTML(centre, `<div class="centre-brief"><b>${esc(b.name)}</b><p>${esc(b.text)}</p>${lens.state === "working" ? `<span class="dim">${agentStatus(V, lens)}</span>` : ""}</div>`);
    }
    // under the ring: the newest message, then the film's real file
    let h = "";
    if (V.state.key === "blocked") h += `<div class="loop-say bad">Stopped. ${esc(V.state.why)}</div>${S.log ? `<pre class="log">${esc(S.log)}</pre>` : ""}`;
    if (pick) {
      const url = fileURL(pick.file), c = pick.cut, bits = [];
      if (c && c.judged && c.score != null) bits.push(`<span title="The critic's score out of 5${c.below.length ? `. Below the floor on ${esc(c.below.map(dimName).join(", "))}` : ""}">${av("iris")}${chip(c.below.length || c.failed.length ? "fail" : "pass", `${c.score} / 5`)}</span>`);
      const sec = c && c.cold && c.cold.second_i_understood_the_product;
      if (typeof sec === "number") bits.push(`<span title="The second at which the cold viewer understood what is being sold. The limit is second 5.">${av("stranger")}${chip(sec <= 5 ? "pass" : "fail", `got it at ${sec}s`)}</span>`);
      h += versionsHTML(V) + `<div class="film-row">${V.cuts.length > 1 ? `<div class="seg">${opts.map(o => `<button type="button" data-cut="${esc(o.key)}" aria-pressed="${o === pick}">${esc(o.label)}</button>`).join("")}</div>` : ""}
        <a class="btn btn-go" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(pick.file)}">Open</a><a class="btn btn-quiet" href="${esc(url)}" download="${esc(S.slug + "-" + baseName(pick.file))}" title="${esc(pick.file)}">Download</a></div>`;
    }
    setHTML(under, h);
    const vb = $("vbar"), done = V.state.key === "complete" && !S.replay && !DEMO;
    vb.hidden = !done;
    if (done) setHTML(vb, `<span>Make another version for</span>${GOALS.map(g => `<button type="button" class="pill" data-goal="${g[0]}">${g[1]}</button>`).join("")}<span class="vbar-status" id="vbar-status"></span>`);
  }
  // Versions of one brief, each built to earn a different response. The list comes from /api/versions;
  // if the server has no such endpoint the switcher is simply not shown.
  const GOALS = [["shares", "Shares"], ["clicks", "Clicks"], ["likes", "Likes"], ["watch_to_end", "Watch to end"]];
  const baseSlug = slug => String(slug || "").split("--")[0];
  async function loadVersions() {
    if (DEMO || !S.slug) { S.versions = null; return; }
    const forSlug = S.slug;
    try { const list = await api("/api/versions?slug=" + encodeURIComponent(forSlug)); if (S.slug === forSlug) S.versions = Array.isArray(list) ? list : null; }
    catch (e) { if (S.slug === forSlug) S.versions = null; }
  }
  function versionsHTML(V) {
    const list = arr(S.versions), aimed = obj(V.t.aimed_at), me = list.find(v => v.slug === S.slug);
    const BUILT = { clicks: "Built for clicks", shares: "Built for shares", likes: "Built for likes", watch_to_end: "Built to be watched to the end", remember_brand: "Built to be remembered" };
    const goal = aimed.response || (me && me.goal) || "", raw = aimed.label || (me && me.goal_label) || "";
    const label = BUILT[goal] || (raw ? `Built for ${String(raw).toLowerCase()}` : "");
    const pred = Object.entries(obj(me && me.predicted)).filter(x => x[1]).map(([k, v]) => `${k === "remember_brand" ? "brand memory" : k.replace(/_/g, " ")} ${typeof v === "object" ? obj(v).level || "" : v}`).join(" · ");
    let h = "";
    if (list.length > 1) h += `<div class="seg">${list.map((v, i) => `<button type="button" data-run="${esc(v.slug)}" aria-pressed="${v.slug === S.slug}" title="${esc(v.state === "running" ? "Being made now" : v.score != null ? `Score ${v.score}` : "")}">${i + 1} · ${esc(v.goal_label || v.goal || "First")}${v.state === "running" ? " …" : ""}</button>`).join("")}</div>`;
    if (label || pred) h += `<p class="built"${aimed.why ? ` title="${esc(aimed.why)}"` : ""}>${label ? `${esc(label)}.` : ""}${pred ? ` Predicted: ${esc(pred)}` : ""}</p>`;
    return h;
  }
  async function makeVersion(goal) {
    const status = $("vbar-status");
    if (status) status.textContent = "Starting";
    try {
      const j = await api("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ brief: baseSlug(S.slug), mode: MODE, goal }) });
      S.pending = { slug: j.slug, old: S.live[j.slug] || null, at: Date.now(), command: j.command, mode: MODE, typed: "" };
      openRun(j.slug, true);
    } catch (e) { if (status) status.textContent = `Could not start: ${e.message}`; }
  }
  const dimName = k => { const d = S.fw && arr(S.fw.dimensions).find(x => x.key === k); return d ? d.name : String(k).replace(/_/g, " "); };

  /* ---------------------------------------------------------------- every step, message and decision, in order */
  // The short result of a step, read from its own outputs.
  function resultOf(s) {
    const o = obj(s.outputs), n = s.name;
    if (s.error) return "failed: " + clip(s.error, 80);
    if (n === "story_write") return `${arr(o.stories).length} stories`;
    if (/^story_(write|expand|fix)_/.test(n) || n === "room_quill_reply") return obj(o.story).title || o.title || "";
    if (/^room_/.test(n)) return o.verdict ? String(o.verdict) : "";
    if (n === "style_bible") return o.look_line || "";
    if (/^shot_list(_revise.*)?$/.test(n)) return arr(o.shots).length ? `${arr(o.shots).length} shots` : "";
    if (n === "research_website") return o.title || "";
    if (n === "brief_final") return o.claims ? `${arr(o.claims).length} claims, ${arr(o.claims_struck).length} struck` : "";
    if (n === "checklist_merge") return arr(o.items).length ? `${arr(o.items).length} requirements` : "";
    if (/^viral_(compare|library_read)$/.test(n)) return `${arr(o.do).length} to do, ${arr(o.avoid).length} to avoid`;
    if (/^viral_watch_/.test(n)) return obj(s.inputs).title || "";
    if (/^character_sheet_/.test(n) && !/review/.test(n)) return o.from_real_photo ? "from the real photo" : "";
    if (/^narration_/.test(n)) return s.prompt ? `“${clip(s.prompt, 60)}”` : "";
    if (/^assemble_/.test(n)) return o.file ? `${baseName(o.file)}${o.duration ? `, ${(+o.duration).toFixed(1)}s` : ""}` : "";
    return "";
  }
  function logHTML(V) {
    const t = V.t, msgs = arr(t.conversation), an = Trace.anchors(t), dec = new Map(V.decisions.map(d => [d.step.id, d]));
    const rows = [];
    const sayRows = k => msgs.forEach((m, i) => {
      if (an[i] !== k) return;
      const a = Crew.agentOfName(m.from), b = Crew.agentOfName(m.to), key = "m" + i, open = S.open.has(key), text = String(m.message || "");
      rows.push(`<details class="row is-msg" data-k="${key}"${open ? " open" : ""}><summary>${av(a)}<span class="row-t"><b>${who(a, m.from)}</b> → <b>${who(b, m.to)}</b> <span class="row-q">${esc(clip(text, 120))}</span></span></summary>
        ${open ? `<div class="row-body"><p>${esc(text)}</p></div>` : ""}</details>`);
    });
    sayRows(-1);
    t.steps.forEach((s, k) => {
      const by = Crew.agentOfStep(s.name, s.model), d = dec.get(s.id), key = "r-" + s.id, open = S.open.has(key);
      const res = d ? "" : resultOf(s), revised = /^(story_fix_|shot_list_revise|room_quill_reply)/.test(s.name);
      const mark = s.error ? chip("fail", "failed") : d ? chip(TONE_CHIP[d.tone] || "plain", clip(d.verdict, 34)) + (by === "jev" && decisive(d.rows) ? `<span class="row-p" title="Jev's probability">${decisive(d.rows)}</span>` : "")
        : revised ? chip("change", "revision") : "";
      rows.push(`<details class="row${d ? " is-dec" : ""}${s.error ? " is-bad" : ""}" data-k="${key}"${open ? " open" : ""}><summary title="${esc(s.name)}">${av(by)}<span class="row-t"><b>${by ? esc(BY_ID[by].name) : ""}</b> ${esc(d ? d.title : Crew.describe(s.name, s))}${res ? ` <span class="row-q">${esc(clip(res, 90))}</span>` : ""}</span>${mark}</summary>
        ${open ? `<div class="row-body">${d ? decisionBody(V, d) : `${s.error ? `<p class="bad">${esc(s.error)}</p>` : ""}${res ? `<p>${esc(res)}</p>` : ""}<p class="dim mono">${esc(s.name)}${s.model ? " · " + esc(s.model) : ""} · ${dur(s.duration_ms)}</p><button type="button" class="link" data-agent="${by || ""}" data-step="${esc(s.id)}">Prompt and full output</button>`}</div>` : ""}</details>`);
      sayRows(k);
    });
    for (const r of arr(t.running)) {
      const by = Crew.agentOfStep(r.name, r.model);
      if (V.state.key !== "blocked") rows.push(`<div class="row is-now">${av(by, "is-working")}<span class="row-t"><b>${by ? esc(BY_ID[by].name) : ""}</b> ${esc(Crew.describe(r.name, r))}</span><span class="dots"><i></i><i></i><i></i></span>${r.started_at ? `<span class="row-p" data-since="${esc(r.started_at)}"></span>` : ""}</div>`);
    }
    if (V.state.key === "complete") rows.push(`<div class="row is-end"><span class="row-t"><b class="ok">${esc(V.state.label)}</b>${t.final_score != null ? ` · ${esc(t.final_score)} / 5` : ""}${t.chosen_version ? ` · cut ${esc(t.chosen_version)}` : ""}</span></div>`);
    if (V.state.key === "plan") rows.push(`<div class="row is-end"><span class="row-t"><b class="ok">Plan ready</b></span></div>`);
    if (V.state.key === "blocked") rows.push(`<div class="row is-end"><span class="row-t"><b class="bad">Stopped</b></span></div>`);
    for (const f of arr(S.sent[S.slug])) rows.push(`<div class="row is-msg">${av(null)}<span class="row-t"><b>You</b> → <b>notebook</b> <span class="row-q">${esc(f.text)}</span></span>${chip(f.saved ? "pass" : "plain", f.saved ? "saved" : "sent")}</div>`);
    return rows.join("") || `<p class="dim pad">Nothing yet</p>`;
  }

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
    const lint = V.t.prompt_lint, tabs = [["log", "Every step", V.t.steps.length + arr(V.t.conversation).length || ""], ["lint", "Prompt checker", arr(lint).length || ""], ["notebook", "Notebook", arr(obj(V.t.memory_read).human).length + arr(obj(V.t.memory_read).lessons).length || ""]];
    setHTML($("tabs"), tabs.map(([k, label, n]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${label}${n ? ` <span class="rail-n">${n}</span>` : ""}</button>`).join(""));
    const pane = $("tabpane"), atBottom = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 140;
    const changed = setHTML(pane, S.tab === "lint" ? lintHTML(V) : S.tab === "notebook" ? notebookHTML(V) : logHTML(V));
    if (S.tab === "log" && ((changed && atBottom && !S.toggled) || S.jump)) pane.scrollTop = pane.scrollHeight; // the newest stays in view
    S.jump = false; S.toggled = false;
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
    if (S.view === "studio") paintBubbles(null); // lets old bubbles fade
    document.querySelectorAll("[data-since]").forEach(el => { const t0 = Date.parse(el.dataset.since); if (isFinite(t0)) el.textContent = span((Date.now() - t0) / 1000); });
  }
  function render() {
    document.body.dataset.view = S.view;
    $("home").hidden = S.view !== "home"; $("studio").hidden = S.view !== "studio";
    renderNotice();
    if (S.view === "home") { $("steps-btn").hidden = true; document.body.classList.remove("has-panel", "is-replay"); renderBar(null); renderHome(); return; }
    let V = null;
    if (S.trace && !S.pending) {
      try { V = derive(S.replay ? Trace.sliceAt(S.trace, S.replay.k) : S.trace); }
      catch (e) { console.error(e); V = null; S.missing = true; }
    }
    document.body.classList.toggle("has-drawer", !!S.sel && !!V);
    document.body.classList.toggle("is-replay", !!S.replay);
    document.body.classList.toggle("has-panel", S.panel && S.view === "studio");
    document.body.dataset.tab = S.tab;
    const sb = $("steps-btn");
    sb.hidden = !V; sb.setAttribute("aria-pressed", String(S.panel));
    if (V) sb.textContent = S.panel ? "Close steps" : `All steps ${V.t.steps.length + arr(V.t.conversation).length}`;
    renderBar(V); renderReplay(); renderLoop(V); renderTabs(V); renderDrawer(V);
    const say = $("say-field");
    say.disabled = DEMO; $("say-btn").disabled = DEMO;
    if (DEMO) say.placeholder = "Off on mock data";
    tickClocks();
  }

  // Links for the presenter: &agent=quill opens an agent, &tab=notebook picks a tab, &replay=play starts the
  // replay, &replay=40 opens it paused at step 40 and &open=d-step-27 opens that check.
  function deepLink(d) {
    if (d.tab && /^(log|lint|notebook)$/.test(d.tab)) { S.tab = d.tab; S.panel = true; }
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
    S.versions = null; S.ticks = 0;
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
    if (hit("#runs-btn")) { S.showRuns = !S.showRuns; render(); if (S.showRuns) $("run-pick").focus(); return; }
    if ((b = hit("[data-run]"))) { openRun(b.dataset.run, true); return; }
    if ((b = hit("[data-rp]"))) { rp(b.dataset.rp); return; }
    if ((b = hit("[data-close]"))) { S.sel = null; render(); return; }
    if ((b = hit("[data-more]"))) { const k = b.dataset.more; S.open.has(k) ? S.open.delete(k) : S.open.add(k); render(); return; }
    if ((b = hit("[data-retry]"))) { S.bad.delete(b.dataset.retry); render(); return; }
    if ((b = hit("[data-cut]"))) { S.cutPick = b.dataset.cut; render(); return; }
    if (hit("#steps-btn")) { S.panel = !S.panel; S.jump = true; render(); return; }
    if ((b = hit("[data-goal]"))) { makeVersion(b.dataset.goal); return; }
    if ((b = hit("[data-tab]"))) { S.tab = b.dataset.tab; S.panel = true; S.jump = S.tab === "log"; render(); if (S.tab !== "log") $("tabpane").scrollTop = 0; return; }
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
    S.toggled = true; // opening a row must not pull the list to the bottom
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
    if (!typed) { $("brief-field").focus(); return; }
    start({ text: $("brief-field").value.trim(), mode: MODE }, typed);
  });
  $("brief-field").addEventListener("input", e => { grow(e.target); if (S.view === "home") renderHome(); });
  $("brief-field").addEventListener("paste", e => { const ring = $("ring-home"); ring.classList.remove("nod"); void ring.offsetWidth; ring.classList.add("nod"); setTimeout(() => { grow(e.target); ring.classList.remove("nod"); }, 700); });
  // hovering or tapping an agent on the landing view says, in one line, what it does
  const HOME_LINE = $("home-line").textContent;
  const tell = id => { $("home-line").textContent = id ? `${BY_ID[id].name}. ${BY_ID[id].does}` : HOME_LINE; };
  $("ring-home").addEventListener("pointerover", e => { const b = e.target.closest(".rf"); if (b) tell(b.dataset.agent); });
  $("ring-home").addEventListener("pointerout", e => { if (e.target.closest(".rf")) tell(null); });
  $("ring-home").addEventListener("click", e => { const b = e.target.closest(".rf"); if (b) tell(b.dataset.agent); });
  $("brief-field").addEventListener("focus", () => renderHome());
  $("brief-field").addEventListener("blur", () => renderHome());
  $("brief-field").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); } });
  $("say-field").addEventListener("input", e => grow(e.target));
  $("say-field").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("say").requestSubmit(); } });
  $("say").addEventListener("submit", e => { e.preventDefault(); sendFeedback(); });
  $("run-pick").addEventListener("change", e => { if (e.target.value) { S.showRuns = false; openRun(e.target.value, true); } });
  $("replay-btn").addEventListener("click", () => rp("start"));
  $("new-btn").addEventListener("click", () => goHome(true));
  $("brand").addEventListener("click", e => { e.preventDefault(); goHome(true); });
  addEventListener("popstate", () => { const run = new URLSearchParams(location.search).get("run"); run ? openRun(run, false) : goHome(false); });

  /* ---------------------------------------------------------------- go */
  replayInit(); buildRing($("ring-home")); buildRing($("ring-run"));
  api("/api/briefs").then(list => { S.briefs = arr(list); for (const b of S.briefs) S.names[b.slug] = b.name; render(); }).catch(() => { S.apiDown = true; render(); });
  getJSON("quality_framework.json").then(f => { S.fw = f; render(); }).catch(() => {});
  const first = params.get("run");
  if (first) { openRun(first, false); S.deep = { agent: params.get("agent"), tab: params.get("tab"), replay: params.get("replay"), open: params.get("open") }; }
  else { render(); tick(); }
  setInterval(tick, POLL_MS);
  setInterval(tickClocks, 1000);
})();
