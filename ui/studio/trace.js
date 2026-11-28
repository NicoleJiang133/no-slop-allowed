/* Everything the page shows is worked out here from one trace (plus the trace file's age).
   Pure functions, no DOM, so they can be checked in Node against a real traces.json.
   If a field is missing from a trace, the function returns nothing for it. Nothing is made up. */
(function (root) {
  "use strict";
  const Crew = root.Crew || (typeof require !== "undefined" ? require("./crew.js") : null);

  const arr = v => (Array.isArray(v) ? v : []);
  const obj = v => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const num = v => (typeof v === "number" && isFinite(v) ? v : null);

  /* ---------------------------------------------------------------- run state and mode */

  // meta.staleMs: how long ago the trace file was last written (from the server's headers), or null.
  function runState(t, meta) {
    meta = meta || {};
    if (meta.replay) return { key: "replay", label: "Replay" };
    const running = arr(t.running);
    if (t.finished_at) {
      if (t.output_video || arr(t.versions).length) return { key: "complete", label: "Complete" };
      if (t.video_prompt) return { key: "plan", label: "Plan ready" };
      return { key: "complete", label: "Finished" };
    }
    const stale = num(meta.staleMs);
    if (running.length) {
      if (stale != null && stale > 12 * 60 * 1000) return { key: "blocked", label: "Stopped", why: "The trace has not been written for over 12 minutes. The run has probably stopped." };
      return { key: "working", label: "Working" };
    }
    if (stale != null && stale > 45 * 1000) return { key: "blocked", label: "Stopped", why: "The run did not finish and no agent is working. Its log may say why." };
    return { key: "waiting", label: "Between steps" };
  }

  // remembered: the mode this page asked for when it started the run, if it did.
  function runMode(t, remembered) {
    const cfg = obj(t.config);
    if (cfg.draft) return { key: "draft", label: "Draft" };
    if (t.video_prompt) return { key: "plan", label: "Plan" };
    const made = arr(t.steps).concat(arr(t.running)).some(s => /^(character_sheet_|generate_video_|narration_|generate_music|assemble_)/.test(s.name));
    if (made) return { key: "full", label: "Full" };
    if (remembered) return { key: remembered, label: remembered[0].toUpperCase() + remembered.slice(1) };
    return { key: "unknown", label: "Full or plan", why: "The trace does not record whether this is a plan-only run until it ends." };
  }

  /* ---------------------------------------------------------------- agents */

  function agents(t) {
    const out = {};
    for (const c of Crew.CREW) out[c.id] = { id: c.id, state: "waiting", running: [], steps: [] };
    for (const s of arr(t.steps)) { const a = Crew.agentOfStep(s.name, s.model); if (a) out[a].steps.push(s); }
    for (const r of arr(t.running)) { const a = Crew.agentOfStep(r.name, r.model); if (a) out[a].running.push(r); }
    for (const a of Object.values(out)) {
      const last = a.steps[a.steps.length - 1];
      a.state = a.running.length ? "working" : !a.steps.length ? "waiting" : last.error ? "failed" : "done";
    }
    return out;
  }

  // One line per agent saying what it has produced so far, counted from its real outputs in the trace.
  // An agent with nothing in the trace gets no line.
  function summaries(t) {
    const steps = arr(t.steps), out = {};
    const all = re => steps.filter(s => re.test(s.name) && !s.error);
    const last = re => { const a = all(re); return a[a.length - 1] || null; };
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    const eb = t.enriched_brief && obj(t.enriched_brief);
    if (eb && eb.claims) out.pip = `${plural(arr(eb.claims).length, "sourced claim")}, ${arr(eb.claims_struck).length} struck`;
    else { const site = last(/^research_website$/); if (site && obj(site.outputs).title) out.pip = `Read “${obj(site.outputs).title}”`; }
    const lib = last(/^(viral_compare|viral_library_read)$/), watched = all(/^viral_watch_/).length;
    if (lib) {
      const o = obj(lib.outputs), n = watched || num(o.videos_watched);
      out.radar = (n ? `${plural(n, "video")} studied: ` : "") + `${arr(o.do).length} to do, ${arr(o.avoid).length} to avoid`;
    } else if (watched) out.radar = `${plural(watched, "video")} watched so far`;
    const items = t.checklist && arr(obj(t.checklist).items);
    if (items && items.length) { const c = k => items.filter(i => i.tag === k).length; out.tally = `${plural(c("must"), "must")}, ${plural(c("must_avoid"), "must-avoid")}`; }
    const sw = last(/^story_write$/), each = all(/^story_(write|expand)_\w+$/).length;
    if (sw || each) {
      const n = (sw && arr(obj(sw.outputs).stories).length) || each, fixes = all(/^story_fix_/).length;
      out.quill = plural(n, "story").replace("storys", "stories") + (fixes ? `, ${fixes} rewritten` : "") + (last(/^room_quill_reply$/) ? ", chosen one revised" : "");
    }
    const sb = last(/^style_bible$/);
    if (sb && (obj(sb.outputs).look_line || obj(sb.outputs).look)) out.hue = String(obj(sb.outputs).look_line || obj(sb.outputs).look);
    const sl = last(/^shot_list(_revise.*)?$/);
    if (sl && arr(obj(sl.outputs).shots).length) {
      const shots = arr(obj(sl.outputs).shots), revs = all(/^shot_list_revise/).length;
      out.slate = `${plural(shots.length, "shot")}, ${shots.reduce((a, s) => a + (+s.sec || 0), 0)}s` + (revs ? `, revised ${revs === 1 ? "once" : revs + " times"}` : "");
    }
    const sheets = all(/^character_sheet_/);
    if (sheets.length) {
      const names = new Set(sheets.map(s => obj(s.outputs).name || s.name));
      out.mimic = `${plural(names.size, "reference sheet")}` + (sheets.length > names.size ? `, ${sheets.length - names.size} redrawn` : "");
    }
    const vids = steps.filter(s => /^generate_video_/.test(s.name));
    if (vids.length) {
      const ok = vids.filter(s => !s.error), bad = vids.length - ok.length, l = ok[ok.length - 1];
      const mm = l && l.name.match(/^generate_video_(v\d+)_([a-z0-9]+)/);
      out.lens = (mm ? `Cut ${mm[1]} generated on ${mm[2]}` : "No cut generated") + (bad ? `, ${plural(bad, "attempt")} failed` : "");
    }
    const narr = all(/^narration_/), music = last(/^generate_music$/);
    if (narr.length || music) out.echo = [narr.length ? plural(narr.length, "narration line") : "", music ? "music" : ""].filter(Boolean).join(", ");
    const asm = all(/^assemble_/);
    if (asm.length) out.splice = `${plural(asm.length, "cut")} assembled`;
    for (const d of decisions(t)) out[d.by] = d.title + (/\?$/.test(d.title) ? " " : ": ") + d.verdict;
    return out;
  }

  /* ---------------------------------------------------------------- conversation */

  // Steps carry no timestamps, so a message is placed after the step that produced it, by the rules
  // run.py follows when it calls say(). A message with no known rule stays next to the one before it.
  function anchors(t) {
    const steps = arr(t.steps);
    const nth = (re, n) => { let c = 0; for (let i = 0; i < steps.length; i++) if (re.test(steps[i].name) && c++ === (n || 0)) return i; return null; };
    const lastOf = re => { for (let i = steps.length - 1; i >= 0; i--) if (re.test(steps[i].name)) return i; return null; };
    const seen = {};
    let prev = -1;
    return arr(t.conversation).map(m => {
      const from = Crew.agentOfName(m.from), about = String(m.about || "");
      let a = null, mm;
      if (from === "jev" && (mm = about.match(/^story (\w+) fails/))) {
        const n = (seen[mm[1]] = (seen[mm[1]] == null ? -1 : seen[mm[1]]) + 1);
        a = nth(new RegExp(`^gate_story_${mm[1]}_r`), n);
        if (a == null) a = nth(new RegExp(`^judge_story_${mm[1]}_r`), n);
      } else if (about === "the chosen story") {
        a = from === "quill" ? nth(/^room_quill_reply$/) : from ? nth(new RegExp(`^room_${from}$`)) : null;
      } else if (/^shot \S+$/.test(about)) a = nth(/^shot_list_review$/);
      else if (from === "facts") a = nth(/^fact_check$/);
      else if ((mm = about.match(/^(v\d+)/))) {
        a = from === "stranger" ? nth(new RegExp(`^cold_viewer_${mm[1]}$`)) : lastOf(new RegExp(`^(judge_video|judge_frames)_${mm[1]}$`));
      }
      if (a == null || a < prev) a = prev;
      prev = a;
      return a;
    });
  }

  function topicOf(m) {
    const from = Crew.agentOfName(m.from), about = String(m.about || "");
    let mm;
    if (/^story \w+ fails the checklist/.test(about)) return { key: "gate", kind: "gate", title: "Stories against the checklist" };
    if (about === "the chosen story") return { key: "room", kind: "room", title: "The chosen story" };
    if (/^shot \S+$/.test(about)) return { key: "shots", kind: "shots", title: "Shot list review" };
    if (from === "facts") return { key: "facts", kind: "facts", title: "Fact check" };
    if ((mm = about.match(/^(v\d+)/))) return { key: "cut-" + mm[1], kind: "cut", version: mm[1], title: `Cut ${mm[1]} review` };
    return { key: "other:" + about, kind: "other", title: about ? about[0].toUpperCase() + about.slice(1) : "Message" };
  }

  const findStep = (t, re) => arr(t.steps).find(s => re.test(s.name));
  const findLast = (t, re) => { const s = arr(t.steps); for (let i = s.length - 1; i >= 0; i--) if (re.test(s[i].name)) return s[i]; return null; };

  // What one message is, read from who sent it and what it is about. tone: fail | change | keep | reply | fix | info
  function tagOf(t, m) {
    const from = Crew.agentOfName(m.from), about = String(m.about || "");
    let mm;
    if (from === "jev" && /^story \w+ fails/.test(about)) return { tone: "fail", label: "Fails the gate" };
    if (about === "the chosen story") {
      if (from === "quill") return { tone: "reply", label: "Reply" };
      const room = from && findStep(t, new RegExp(`^room_${from}$`));
      const v = room && obj(room.outputs).verdict;
      if (v === "change") return { tone: "change", label: "Asks for a change", mustFix: arr(obj(room.outputs).must_fix) };
      if (v === "keep") return { tone: "keep", label: "Keep it" };
      return v ? { tone: "info", label: String(v) } : null;
    }
    if (/^shot \S+$/.test(about)) return { tone: "change", label: "Issue raised" };
    if (from === "facts") return { tone: "fix", label: /Changed to/.test(String(m.message)) ? "Corrected" : "Problem found" };
    if ((mm = about.match(/^(v\d+)/))) {
      if (from === "stranger") {
        const v = arr(t.versions).find(x => x.version === mm[1]);
        const sec = v && v.cold_viewer ? v.cold_viewer.second_i_understood_the_product : undefined;
        if (typeof sec === "number") return sec <= 5 ? { tone: "keep", label: `Understood it at second ${sec}` } : { tone: "fail", label: `Understood it at second ${sec}, after second 5` };
        return { tone: "info", label: "Cold view" };
      }
      return { tone: "change", label: "Defect" };
    }
    return null;
  }

  // Results that followed a thread, each one a real step or field in the trace. tone: revise | pass | fail | info
  function outcomesOf(t, th) {
    const out = [];
    if (th.kind === "gate") {
      const ids = [...new Set(th.messages.map(m => (String(m.about).match(/^story (\w+)/) || [])[1]).filter(Boolean))];
      for (const id of ids) {
        const fix = findLast(t, new RegExp(`^story_fix_${id}$`));
        if (fix) out.push({ tone: "revise", text: `Quill rewrote story ${id}`, step: fix.id, agent: "quill" });
        const gate = findLast(t, new RegExp(`^gate_story_${id}_r`));
        const d = gate && decisionOf(t, gate);
        const r = gate && (gate.name.match(/_r(\d+)$/) || [])[1];
        if (d && fix && +r > 1) out.push({ tone: d.fails ? "fail" : "pass", text: `Story ${id}, round ${r}: ${d.verdict}`, step: gate.id, agent: "jev" });
      }
      const chosen = obj(t.chosen_story);
      if (chosen.title && findStep(t, /^(room_|style_bible)/)) out.push({ tone: "info", text: `Chosen: “${chosen.title}”` });
    }
    if (th.kind === "room") {
      const reply = findStep(t, /^room_quill_reply$/);
      if (reply && obj(reply.outputs).story) out.push({ tone: "revise", text: "Quill rewrote the chosen story after these notes", step: reply.id, agent: "quill" });
    }
    if (th.kind === "shots") {
      const rev = findStep(t, /^shot_list_revise$/);
      if (rev) out.push({ tone: "revise", text: "Slate revised the shot list", step: rev.id, agent: "slate" });
      const gate = findStep(t, /^gate_shot_list$/), d = gate && decisionOf(t, gate);
      if (d) out.push({ tone: d.fails ? "fail" : "pass", text: `Jev on the shot list: ${d.verdict}`, step: gate.id, agent: "jev" });
    }
    if (th.kind === "facts") {
      const fc = findStep(t, /^fact_check$/), items = fc ? arr(obj(fc.outputs).items) : [];
      if (items.length) {
        const bad = items.filter(i => i.ok === false).length;
        out.push({ tone: bad ? "revise" : "pass", text: bad ? `${bad} of ${items.length} lines corrected` : `All ${items.length} lines accurate`, step: fc.id, agent: "facts" });
      }
    }
    if (th.kind === "cut") {
      const v = arr(t.versions).find(x => x.version === th.version);
      if (v && num(v.score) != null) {
        const low = arr(v.below_floor).length;
        out.push({ tone: low || arr(v.failed).length ? "fail" : "pass", text: `Iris scored cut ${v.version} ${v.score} out of 5` + (low ? `; ${low} below the floor` : "") });
      }
      const judged = arr(t.steps).findIndex(s => s.name === `judge_video_${th.version}`);
      const rev = judged >= 0 && arr(t.steps).slice(judged).find(s => s.name === "shot_list_revise_after_judge");
      const next = "v" + (+th.version.slice(1) + 1);
      if (rev && arr(t.steps).concat(arr(t.running)).some(s => new RegExp(`_${next}(_|$)`).test(s.name))) {
        out.push({ tone: "revise", text: `Slate revised the shot list and cut ${next} was made`, step: rev.id, agent: "slate" });
      }
      if (t.chosen_version && t.chosen_version === th.version) out.push({ tone: "pass", text: "Chosen as the final film" });
    }
    return out;
  }

  // The conversation as threads: consecutive messages on one subject, in the order they were said.
  function threads(t) {
    const an = anchors(t), out = [];
    arr(t.conversation).forEach((m, i) => {
      const topic = topicOf(m), last = out[out.length - 1];
      const msg = { i, from: m.from, to: m.to, about: m.about, message: String(m.message == null ? "" : m.message), at: m.at,
                    fromId: Crew.agentOfName(m.from), toId: Crew.agentOfName(m.to), tag: tagOf(t, m), anchor: an[i] };
      if (last && last.key === topic.key) last.messages.push(msg);
      else out.push({ ...topic, n: out.length, messages: [msg] });
    });
    for (const th of out) th.outcomes = outcomesOf(t, th);
    return out;
  }

  /* ---------------------------------------------------------------- checker decisions */

  const AVOID_Q = /^(Does the story contain or depend on this\?|Does any shot contain this\?)\s*/;
  const MUST_Q = /^(Is this true of the story as written\?|Do the shots, narration and end card together achieve this\?)\s*/;

  // One Jev step: each question it was asked, its answer and the probability it gave.
  function jevRows(t, step) {
    let qs = {};
    try { qs = obj(JSON.parse(step.prompt)); } catch (e) { qs = {}; }
    const tags = Object.fromEntries(arr(obj(t.checklist).items).map(i => [i.id, i.tag]));
    return Object.entries(obj(step.outputs)).map(([id, o]) => {
      o = obj(o);
      const raw = String(obj(qs[id]).instructions || "");
      if (o.type === "noul" && num(o.noul) != null) {
        const avoid = AVOID_Q.test(raw) || (!raw && tags[id] === "must_avoid");
        const yes = o.noul >= 0.5; // the same line run.py draws
        return { id, kind: "yesno", q: raw.replace(AVOID_Q, "").replace(MUST_Q, "") || id, avoid, p: o.noul, yes, pass: avoid ? !yes : yes };
      }
      if (o.type === "choice") return { id, kind: "choice", q: raw || id, choice: o.choice, conf: num(o.confidence), probs: obj(o.probabilities) };
      return { id, kind: "raw", q: raw || id, raw: o };
    });
  }

  function decisionOf(t, step) {
    const rows = jevRows(t, step), yn = rows.filter(r => r.kind === "yesno"), ch = rows.filter(r => r.kind === "choice");
    const fails = yn.filter(r => !r.pass).length;
    let verdict = "";
    if (/^tiebreak_/.test(step.name) && ch[0]) verdict = `picked the ${ch[0].choice} story` + (ch[0].conf != null ? ` (${Math.round(ch[0].conf * 100)}%)` : "");
    else if (/^checklist_tag$/.test(step.name)) verdict = `${ch.length} requirement${ch.length === 1 ? "" : "s"} tagged`;
    else if (yn.length) {
      const word = step.name === "brief_verify" ? "supported" : step.name === "gate_facts" ? "accurate" : "met";
      verdict = fails ? `${fails} of ${yn.length} not ${word}` : `all ${yn.length} ${word}`;
    }
    else if (ch.length) verdict = ch.map(c => c.choice).join(", ");
    return { rows, fails, verdict, tone: yn.length ? (fails ? "fail" : "pass") : "info" };
  }

  // Every checker decision in the run, oldest first. `by` is the checker's agent id.
  function decisions(t) {
    const out = [];
    for (const s of arr(t.steps)) {
      const by = Crew.agentOfStep(s.name, s.model), o = obj(s.outputs);
      if (s.error) { if (by && Crew.BY_ID[by].group === "check") out.push({ by, step: s, title: Crew.describe(s.name, s), tone: "fail", verdict: "did not run", error: String(s.error) }); continue; }
      let mm;
      if (by === "jev") {
        const d = decisionOf(t, s);
        const title = (mm = s.name.match(/^gate_story_(\w+)_r(\d+)$/)) ? `Story ${mm[1]} against the checklist${+mm[2] > 1 ? `, round ${mm[2]}` : ""}`
          : s.name === "brief_verify" ? "Is each claim in the brief supported?"
          : s.name === "checklist_tag" ? "How each requirement is tagged"
          : /^tiebreak_/.test(s.name) ? "Tie-break between two level stories"
          : s.name === "gate_shot_list" ? "Does the shot list cover every requirement?"
          : s.name === "gate_facts" ? "Is every line accurate?" : Crew.describe(s.name, s);
        out.push({ by, step: s, title, tone: d.tone, verdict: d.verdict, rows: d.rows });
      } else if (s.name === "brief_verify" && arr(o.claims).length) { // before Jev took the gates, the judge LLM audited the brief
        const claims = arr(o.claims), bad = claims.filter(c => c.supported === false).length;
        out.push({ by, step: s, title: "Is each claim in the brief supported?", tone: bad ? "fail" : "pass",
                   verdict: bad ? `${bad} of ${claims.length} not supported` : `all ${claims.length} supported`, claims });
      } else if ((mm = s.name.match(/^judge_story_(\w+)_r(\d+)$/))) {
        const crit = Object.entries(obj(o.criteria)).map(([k, c]) => ({ key: k, score: num(obj(c).score), why: obj(c).reasoning }));
        const sc = arr(t.story_scores).find(x => x.id === mm[1]);
        out.push({ by, step: s, title: `Story ${mm[1]} scored${+mm[2] > 1 ? `, round ${mm[2]}` : ""}`, tone: "info",
                   verdict: crit.filter(c => c.score != null).map(c => c.score).join(" · "), crit, storyTitle: sc && sc.title });
      } else if (s.name === "shot_list_review") {
        const issues = arr(o.issues);
        out.push({ by, step: s, title: "Shot list reviewed", tone: issues.length ? "change" : "pass",
                   verdict: (num(o.hook) != null ? `hook ${o.hook} / 5 · ` : "") + `${issues.length} issue${issues.length === 1 ? "" : "s"}`, issues });
      } else if (s.name === "character_sheets_review") {
        const sheets = arr(o.sheets), bad = sheets.filter(x => x.pass === false);
        out.push({ by, step: s, title: "Reference images reviewed", tone: bad.length ? "fail" : "pass",
                   verdict: bad.length ? `${bad.length} of ${sheets.length} sent back` : `all ${sheets.length} accepted`, sheets });
      } else if ((mm = s.name.match(/^judge_video_(v\d+)$/))) {
        const v = arr(t.versions).find(x => x.version === mm[1]);
        const scores = v && Object.keys(obj(v.scores)).length ? obj(v.scores) : Object.fromEntries(Object.entries(obj(o.criteria)).map(([k, c]) => [k, obj(c).score]));
        const low = v ? arr(v.below_floor) : [];
        out.push({ by, step: s, title: `Cut ${mm[1]} watched and scored`, tone: v ? (low.length || arr(v.failed).length ? "fail" : "pass") : "info",
                   verdict: v && num(v.score) != null ? `${v.score} / 5` + (low.length ? ` · ${low.length} low` : "") : "scored",
                   scores, low, why: obj(o.criteria), failed: v ? arr(v.failed) : [], defects: v ? arr(v.defects) : arr(o.defects), effect: v ? obj(v.predicted_effect) : obj(o.predicted_effect),
                   response: v ? obj(v.predicted_response) : obj(o.predicted_response) });
      } else if ((mm = s.name.match(/^judge_frames_(v\d+)$/))) {
        const shots = arr(o.shots), bad = shots.filter(x => x.ok === false || x.text_ok === false);
        out.push({ by, step: s, title: `Frames of cut ${mm[1]} checked against the references`, tone: bad.length ? "fail" : "pass",
                   verdict: bad.length ? `${bad.length} of ${shots.length} shots flagged` : `${shots.length} shots match`, frames: shots });
      } else if ((mm = s.name.match(/^cold_viewer_(v\d+)$/))) {
        const sec = o.second_i_understood_the_product;
        out.push({ by, step: s, title: `Cut ${mm[1]} watched with no context`, tone: typeof sec === "number" ? (sec <= 5 ? "pass" : "fail") : "info",
                   verdict: typeof sec === "number" ? `got it at ${sec}s` : "never got it", cold: o });
      } else if (s.name === "room_stranger") {
        out.push({ by, step: s, title: "The chosen story, read cold", tone: o.verdict === "change" ? "change" : o.verdict === "keep" ? "pass" : "info",
                   verdict: o.verdict === "change" ? "asks for a change" : o.verdict === "keep" ? "keep it" : String(o.verdict || ""), mustFix: arr(o.must_fix), note: o.message });
      } else if (s.name === "fact_check") {
        const items = arr(o.items), bad = items.filter(i => i.ok === false);
        out.push({ by, step: s, title: "Every word seen or heard", tone: bad.length ? "change" : "pass",
                   verdict: bad.length ? `${bad.length} of ${items.length} corrected` : `all ${items.length} accurate`, items });
      }
    }
    return out;
  }

  /* ---------------------------------------------------------------- the film */

  // Every cut the trace knows about: assembled files (from the editor's steps) joined with their verdicts.
  function cuts(t) {
    const out = [], seen = {};
    for (const s of arr(t.steps)) {
      const mm = s.name.match(/^assemble_(v\d+)$/), f = obj(s.outputs).file;
      if (mm && f && !s.error) { seen[mm[1]] = { version: mm[1], file: f, duration: num(obj(s.outputs).duration) }; out.push(seen[mm[1]]); }
    }
    for (const v of arr(t.versions)) {
      if (!v || !v.version) continue;
      if (!seen[v.version]) { if (!v.file) continue; seen[v.version] = { version: v.version, file: v.file }; out.push(seen[v.version]); }
      Object.assign(seen[v.version], { judged: true, score: num(v.score), engine: v.engine, below: arr(v.below_floor), failed: arr(v.failed), defects: arr(v.defects), cold: v.cold_viewer || null });
    }
    for (const c of out) c.chosen = !!t.chosen_version && t.chosen_version === c.version;
    return out;
  }

  /* ---------------------------------------------------------------- replay */

  // The trace as it stood when k steps had finished and step k was running. Top-level fields are held
  // back until the step that produced them is in the slice, so the replay never shows a result early.
  function sliceAt(t, k) {
    const all = arr(t.steps), n = all.length;
    k = Math.max(0, Math.min(n, k));
    if (k >= n) return { ...t, running: [] };
    const steps = all.slice(0, k), next = all[k];
    const has = re => steps.some(s => re.test(s.name));
    const reached = re => has(re) || re.test(next.name);
    const an = anchors(t);
    const out = { ...t, steps, running: [{ name: next.name, model: next.model }], finished_at: null };
    out.conversation = arr(t.conversation).filter((m, i) => an[i] < k);
    const gate = { enriched_brief: has(/^brief_final$/), checklist: has(/^checklist_merge$/),
                   attention_patterns: has(/^(viral_compare|viral_library_read|trend_research)$/),
                   story_scores: reached(/^(room_|style_bible)/), chosen_story: reached(/^(room_|style_bible)/),
                   style_bible: has(/^style_bible/), plan: reached(/^(narration_|generate_video_|generate_music|assemble_)/),
                   prompt_lint: reached(/^(narration_|generate_video_|generate_music|assemble_)/) };
    for (const [key, ok] of Object.entries(gate)) if (!ok) delete out[key];
    for (const key of ["video_prompt", "video_prompts", "chosen_version", "final_score", "lessons_written", "output_video"]) delete out[key];
    if (t.versions) {
      out.versions = arr(t.versions).filter(v => {
        const re = new RegExp(`_${v.version}(_|$)`);
        let lastIdx = -1;
        all.forEach((s, i) => { if (re.test(s.name)) lastIdx = i; });
        return lastIdx >= 0 && lastIdx < k;
      });
    }
    return out;
  }

  const api = { runState, runMode, agents, summaries, anchors, threads, decisions, decisionOf, jevRows, cuts, sliceAt };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Trace = api;
})(typeof window !== "undefined" ? window : globalThis);
