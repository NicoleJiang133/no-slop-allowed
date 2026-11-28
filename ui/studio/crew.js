/* The crew: who the 14 agents are, which trace steps belong to whom, and how a step name reads in plain words.
   Nothing here is run data. It is the fixed vocabulary the page uses to label what the trace says.
   Loaded as a plain script in the browser and as a module by Node (for checks). */
(function (root) {
  "use strict";

  // 10 who make the film, in order, then 4 checkers. On screen each is named by its job; the ids are the
  // pipeline's own names (Pip, Radar, ... Jev, Iris), which is how the trace's conversation refers to them.
  const CREW = [
    { id: "pip", name: "Researcher", title: "Researcher", group: "crew", does: "Reads the brief and the website, then rebuilds the brief with evidence." },
    { id: "radar", name: "Trend scout", title: "Trend scout", group: "crew", does: "Studies real short videos and learns what gets attention and what does not." },
    { id: "tally", name: "Checklist", title: "Checklist", group: "crew", does: "Lists what the film must do and must avoid." },
    { id: "quill", name: "Writer", title: "Writer", group: "crew", does: "Writes three story options, then rewrites the selected story using feedback." },
    { id: "hue", name: "Art director", title: "Art director", group: "crew", does: "Defines the look, location, colours and cast." },
    { id: "slate", name: "Director", title: "Director", group: "crew", does: "Creates the shot list and the words." },
    { id: "mimic", name: "Casting", title: "Casting", group: "crew", does: "Makes reference images for the product and one person." },
    { id: "lens", name: "Camera", title: "Camera", group: "crew", does: "Generates the video." },
    { id: "echo", name: "Sound", title: "Sound", group: "crew", does: "Creates narration and music." },
    { id: "splice", name: "Editor", title: "Editor", group: "crew", does: "Adds the end frame and creates the final sound mix." },
    { id: "jev", name: "Decision gate", title: "Decision gate", group: "check", does: "A decision model. It answers yes or no and sorts items, each with a probability, in about a second. Every pass or fail gate is its call. The model is Jev." },
    { id: "iris", name: "Critic", title: "Critic", group: "check", does: "Explains and scores the work, including the finished video." },
    { id: "stranger", name: "Cold viewer", title: "Cold viewer", group: "check", does: "Watches without context, like someone scrolling. If they cannot tell what is being sold by second 5, the film fails." },
    { id: "facts", name: "Fact-checker", title: "Fact-checker", group: "check", does: "Checks every word that appears on screen or is spoken." },
  ];
  const BY_ID = Object.fromEntries(CREW.map(c => [c.id, c]));

  // Which agent a trace step belongs to. First match wins, so the checkers' steps are listed before the
  // makers' steps that share a prefix (shot_list_review before shot_list, and so on).
  const STEP_RULES = [
    [/^(brief_verify|checklist_tag|styles_fit|gate_story_|tiebreak_|gate_shot_list|gate_facts)/, "jev"],
    [/^fact_check/, "facts"],
    [/^(room_stranger|cold_viewer_)/, "stranger"],
    [/^(product_photo$|subject_photo_describe|checklist_gaps|judge_story_|shot_list_review|character_sheets_review|judge_video_|judge_frames_)/, "iris"],
    [/^(research_|brief_(web_research|enrich|final)|product_photo_prepare|subject_photo_prepare|room_pip)/, "pip"],
    [/^(trend_research|viral_|room_radar)/, "radar"],
    [/^checklist_(extract|merge)/, "tally"],
    [/^(story_|room_quill_reply|post_kit)/, "quill"],
    [/^style_bible/, "hue"],
    [/^shot_list/, "slate"],
    [/^character_sheet_/, "mimic"],
    [/^(generate_video_|stitch_)/, "lens"],
    [/^(narration_|generate_music|sync_narration_)/, "echo"],
    [/^(assemble_|upload_|sample_frames_|end_card_cutout)/, "splice"],
  ];
  // Older traces ran some of today's Jev gates on the judge LLM instead. If a gate step names a model
  // that is not Jev, it is credited to Iris, the LLM judge, so Jev is never shown doing work it did not do.
  function agentOfStep(name, model) {
    for (const [re, id] of STEP_RULES) if (re.test(name)) return id === "jev" && model && !/jev/i.test(String(model)) ? "iris" : id;
    return null;
  }

  // Names as they appear in the trace's conversation ("the stranger", "the fact-checker", "everyone").
  function agentOfName(name) {
    const n = String(name || "").toLowerCase().replace(/^the\s+/, "").trim();
    if (n === "fact-checker" || n === "fact checker") return "facts";
    return BY_ID[n] ? n : null;
  }

  const round = r => (+r > 1 ? `, round ${r}` : "");
  const DESCRIBE = [
    [/^research_website$/, () => "Reading the website"],
    [/^styles_fit$/, () => "Ruling out styles that would clash with this brand"],
    [/^post_kit$/, () => "Writing the post kit: caption, other openings, a shot list to film it yourself"],
    [/^sync_narration_(v\d+)$/, m => `Measuring the cuts in ${m[1]} and re-timing the narration to them`],
    [/^end_card_cutout$/, () => "Cutting the product out of its photo for the end frame"],
    [/^assemble_(v\d+)_no_text$/, m => `Re-cutting ${m[1]} without the on-screen text`],
    [/^story_fix_(\w+)_r(\d+)$/, m => `Rewriting story ${m[1]} after it failed the gate again`],
    [/^brief_web_research$/, () => "Searching the web for independent facts"],
    [/^brief_enrich$/, () => "Rebuilding the brief from the evidence"],
    [/^brief_verify$/, () => "Checking each claim against its source"],
    [/^brief_final$/, () => "Applying the audit to the brief"],
    [/^product_photo$/, () => "Picking the real product photo from the site's images"],
    [/^product_photo_prepare$/, () => "Preparing the product photo"],
    [/^subject_photo_prepare$/, () => "Preparing the supplied photo"],
    [/^subject_photo_describe$/, () => "Describing the supplied photo"],
    [/^viral_library_read$/, () => "Reading what the scout already learned about this category"],
    [/^viral_queries$/, () => "Choosing what to search for"],
    [/^viral_search$/, () => "Searching for short videos in this category"],
    [/^viral_watch_/, () => "Watching a real short video"],
    [/^viral_compare$/, () => "Comparing the most-viewed videos with the least-viewed"],
    [/^viral_general$/, () => "Reading general findings about short videos"],
    [/^trend_research$/, () => "Studying what holds attention in this category"],
    [/^checklist_extract$/, () => "Listing what the film must do and must avoid"],
    [/^checklist_gaps$/, () => "Looking for what the checklist got wrong"],
    [/^checklist_tag$/, () => "Tagging each requirement: must, nice to have or must avoid"],
    [/^checklist_merge$/, () => "Merging the checklist"],
    [/^story_write$/, () => "Writing three story options"],
    [/^story_(?:write|expand)_(\w+)$/, m => `Writing story ${m[1]}`],
    [/^story_fix_(\w+)$/, m => `Rewriting story ${m[1]} after it failed the gate`],
    [/^judge_story_(\w+)_r(\d+)$/, m => `Scoring story ${m[1]}${round(m[2])}`],
    [/^gate_story_(\w+)_r(\d+)$/, m => `Checking story ${m[1]} against the checklist${round(m[2])}`],
    [/^tiebreak_(\d+)$/, () => "Breaking a tie between two stories"],
    [/^room_pip$/, () => "Reading the chosen story against the research"],
    [/^room_radar$/, () => "Reading the chosen story against what real videos show"],
    [/^room_stranger$/, () => "Reading the chosen story cold, as a stranger"],
    [/^room_quill_reply$/, () => "Answering the room and rewriting the story"],
    [/^style_bible$/, () => "Defining the look, location, colours and cast"],
    [/^style_bible_checks$/, () => "Checking the style bible"],
    [/^shot_list$/, () => "Writing the shot list and the words"],
    [/^shot_list_review$/, () => "Reviewing the shot list before anything is generated"],
    [/^gate_shot_list$/, () => "Checking the shot list covers every requirement"],
    [/^shot_list_revise$/, () => "Revising the shot list after the review"],
    [/^shot_list_revise_after_judge$/, () => "Revising the shot list after the cut was judged"],
    [/^gate_facts$/, () => "Checking every line is accurate"],
    [/^fact_check$/, () => "Checking every word seen or heard"],
    [/^character_sheets_review$/, () => "Reviewing the reference images"],
    [/^character_sheet_(.+)$/, (m, s) => `Making reference images for ${(s && s.inputs && s.inputs.cast && s.inputs.cast.name) || (s && s.outputs && s.outputs.name) || m[1].replace(/_/g, " ")}`],
    [/^generate_video_(v\d+)_veo_shot_(\d+)$/, m => `Generating shot ${m[2]} of cut ${m[1]} on veo`],
    [/^generate_video_(v\d+)_([a-z0-9]+)/, m => `Generating cut ${m[1]} on ${m[2]}`],
    [/^stitch_(v\d+)$/, m => `Stitching the shots of cut ${m[1]}`],
    [/^narration_(v\d+)_(\d+)$/, m => `Recording narration line ${m[2]} for cut ${m[1]}`],
    [/^generate_music$/, () => "Making the music"],
    [/^assemble_(v\d+)$/, m => `Assembling cut ${m[1]}: end frame and sound mix`],
    [/^upload_(v\d+)$/, m => `Uploading cut ${m[1]} for review`],
    [/^sample_frames_(v\d+)$/, m => `Sampling frames from cut ${m[1]}`],
    [/^cold_viewer_(v\d+)$/, m => `Watching cut ${m[1]} with no context`],
    [/^judge_video_(v\d+)$/, m => `Watching and scoring cut ${m[1]}`],
    [/^judge_frames_(v\d+)$/, m => `Checking frames of cut ${m[1]} against the references`],
  ];
  // A step name in plain words. Unknown names are shown as they are, with underscores as spaces.
  function describe(name, step) {
    for (const [re, fn] of DESCRIBE) { const m = String(name).match(re); if (m) return fn(m, step); }
    return String(name).replace(/_/g, " ");
  }

  // Faces: a soft flat-colour form with two dark eyes. The film crew are round, the checkers are rounded
  // squares, and every agent has its own eye shape, spacing and tilt. How the eyes move is set in
  // studio.css from classes the page adds for real trace states (working, speaking, failed, waiting).
  const FACES = {
    pip: { sx: 7, y: 23, rx: 2.7, ry: 3.4 },
    radar: { sx: 10.5, y: 22, rx: 2.1, ry: 2.1 },
    tally: { sx: 6, y: 23, rx: 2, ry: 3.4, rect: 1 },
    quill: { sx: 7.5, y: 23, rx: 2.2, ry: 3.6, tilt: 14 },
    hue: { sx: 6.5, y: 24, rx: 3.2, ry: 4.1 },
    slate: { sx: 8.5, y: 22, rx: 3.5, ry: 2.2 },
    mimic: { sx: 8, y: 23, rx: 3.1, ry: 3.1, r2: 0.68 },
    lens: { sx: 9, y: 24, rx: 3.7, ry: 3.7 },
    echo: { sx: 6.5, y: 23, rx: 1.7, ry: 4.3 },
    splice: { sx: 8, y: 23, rx: 2.4, ry: 3.2, tilt: -16 },
    jev: { sx: 8, y: 22, rx: 3.3, ry: 1.5, rect: 1 },
    iris: { sx: 6.5, y: 23, rx: 3.3, ry: 4.4, tilt: 6 },
    stranger: { sx: 10, y: 27, rx: 1.9, ry: 1.9 },
    facts: { sx: 7, y: 23, rx: 2.9, ry: 1.9, rect: 1, tilt: 10 },
  };
  // A drawn portrait sits over the simple face when ui/studio/faces/<id>.png exists; where it does not, the
  // image removes itself and the simple face shows. Add ?plain to the address to switch portraits off.
  const PORTRAITS = typeof location === "undefined" || !new URLSearchParams(location.search).has("plain");
  function mark(id) {
    const f = FACES[id] || { sx: 7, y: 23, rx: 2.4, ry: 3 }, c = BY_ID[id];
    const eye = side => {
      const k = (side > 0 && f.r2 ? f.r2 : 1) * 1.32, cx = 24 + side * f.sx, rx = f.rx * k, ry = f.ry * k; // eyes large enough to read at roster size
      const turn = f.tilt ? ` transform="rotate(${side * f.tilt} ${cx} ${f.y})"` : "";
      return f.rect ? `<rect x="${cx - rx}" y="${f.y - ry}" width="${2 * rx}" height="${2 * ry}" rx="${Math.min(rx, ry) * 0.6}"${turn}/>`
        : `<ellipse cx="${cx}" cy="${f.y}" rx="${rx}" ry="${ry}"${turn}/>`;
    };
    const body = c && c.group === "check" ? '<rect class="face-b" x="1" y="1" width="46" height="46" rx="15"/>' : '<circle class="face-b" cx="24" cy="24" r="23"/>';
    return `<svg class="mk" viewBox="0 0 48 48" aria-hidden="true" style="--bd:-${(CREW.indexOf(c) * 1.3 + 0.4).toFixed(1)}s">${body}<g class="look"><g class="lids">${eye(-1)}${eye(1)}</g></g>${PORTRAITS ? `<image class="portrait" href="faces/${id}.png" x="1" y="1" width="46" height="46" onerror="this.remove()"/>` : ""}</svg>`;
  }

  const api = { CREW, BY_ID, agentOfStep, agentOfName, describe, mark };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.Crew = api;
})(typeof window !== "undefined" ? window : globalThis);
