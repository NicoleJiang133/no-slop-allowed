# Studio front end: notes for whoever takes it over

The new UI lives in `ui/studio/`. The old `ui/index.html` and `ui/scout.html` are untouched and still work.
The brief it was built to is `docs/frontend-prompt.md`; the look follows x.ai/bot (roster, one thread, one
composer) with the warm neutrals and single orange accent of the Gawa project.

## Open it

```bash
python serve.py                                   # already how the team runs it
# real runs:   http://127.0.0.1:8036/ui/studio/
# mock data:   http://127.0.0.1:8036/ui/studio/?root=outputs/.mock
.venv/bin/python run.py briefs/04-granola.md --mock   # makes mock data, free, about 15 seconds
```

On `?root=outputs/.mock` the page shows a "mock" tag, calls `/api/transcribe?mock=1`, and switches off
Start and feedback (see "Back-end gaps"). Add `&mock=1` to the real page to keep only the microphone free.

Links for the presentation (all can be combined with `root`):

| Link | What it does |
|---|---|
| `?run=03-minor-figures` | opens that run's studio |
| `&replay=play` | starts the replay; `&replay=40` opens it paused at step 40 |
| `&agent=quill` | opens an agent's detail panel |
| `&tab=notebook` | picks the right-hand tab (`log`, `lint`, `notebook`) |

In a replay: space plays and pauses, the arrow keys step, the slider scrubs, and there are three speeds.

## What is where

| File | What it holds |
|---|---|
| `index.html` | The two views' skeleton: the ring with the composer, and the ring with the log beside it. No content |
| `studio.css` | All styling. Colours are the variables at the top. Orange means working now, green passed, red failed |
| `crew.js` | The 14 agents, the table that maps a step name to an agent, each step name in plain words, and the faces |
| `trace.js` | Pure functions that turn one trace into what the page shows. No DOM, so it runs in Node |
| `app.js` | Polling, drawing, the composer, recording, feedback, the agent panel and the replay |

No build step, no packages, no web fonts, no images. System fonts only.

## How state gets from the trace to the screen

1. `tick()` in `app.js` runs every 1.2 seconds. It reads `<root>/live.json`, then the trace that file points
   to for the open run. A half-written trace fails to parse and the last good one stays on screen.
2. `derive()` calls `trace.js`:
   - `runState` gives Working, Between steps, Stopped, Plan ready or Complete. "Stopped" is not in the trace:
     it is inferred from the trace file's `Last-Modified` header (unfinished, nothing running and not written
     for 45 seconds; or something "running" but not written for 12 minutes).
   - `agents` puts every step and every `running` entry under one of the 14 agents. A roster row is
     "working" only if that agent has an entry in `running`.
   - `summaries` writes each finished agent's one-line status by counting its real outputs.
   - `threads` groups `conversation` into subjects and attaches what followed (a rewrite, a gate result, a
     score), each one a real step. `decisions` lists every checker ruling; Jev's rows carry the question from
     the step's `prompt` and the probability from its `outputs`. `cuts` joins the editor's files with their verdicts.
3. Each panel builds an HTML string and replaces its contents only when the string changes, so the video
   keeps playing and open panels stay open between polls.
4. A replay never fetches. `sliceAt(trace, k)` returns the trace as it stood after `k` steps, holding back
   top-level results (`versions`, `plan`, `prompt_lint`, the score) until the step that produced them.

To add a new pipeline step: add its name to `STEP_RULES` and `DESCRIBE` in `crew.js`. An unknown step still
appears in the trace-driven counts but belongs to no agent. To check a trace without a browser:
`node -e "const T=require('./ui/studio/trace.js');const t=require('./outputs/03-minor-figures/traces.json');console.log(T.threads(t).map(x=>x.title))"`.

## The layout now (third pass, after the lead's review)

- **One ring in both views.** The 14 faces sit on a circle (`ANG`, `buildRing`, `paintRing` in `app.js`): the
  film crew clockwise from the top in pipeline order, the four checkers as their own arc. On the landing view
  the centre is the round composer (brief, microphone, send). After send the same ring is the live loop and the
  centre shows the brief, then the video as soon as a cut exists. The file name, Open and Download sit under it.
- **What moves on the ring, and what drives it** (`loopState`): an agent in `running` steps toward the centre
  with the orange ring; the newest `conversation` message draws a line from sender to receiver, both look at
  each other, and its first words show under the ring; when the latest finished step is Jev's, the agent it
  checked flashes green or red with the deciding probability; the arc between the crew member who last finished
  and the one now working lights up. Finished agents carry a green dot, unreached ones are dim.
- **Every step is one list** (`logHTML`, the "Every step" tab): each step, each message and each decision in
  order, one line each with the agent's face, newest at the bottom. A row opens to show all of it; decisions
  open to Jev's questions and probabilities. Prompt checker and Notebook are the other two tabs.
- **No modes.** Every run the page starts is a draft (`MODE` in `app.js`). The landing view has no runs list:
  the clock icon top right opens the run selector, and `?run=<slug>` still works.
- **Faces** are drawn in `crew.js` (`FACES`). The Gawa folder had no agent artwork to reuse.
- **Old traces.** A gate step whose `model` is not Jev is credited to Iris. Missing fields say so.

## Fourth pass (round 4)

- **No orbit line, loose cluster.** `JIT` in `app.js` gives each agent its own distance and size; faces drift a
  few pixels (`drift` in `studio.css`), blink, and follow the pointer (`aimAll`). On the landing view they look
  at the brief box and lean in when it has focus, nod once on paste, and swell with the live microphone level.
- **Job labels everywhere.** `crew.js` names each agent by its job (Researcher ... Decision gate, Critic, Cold
  viewer, Fact-checker). The ids are still the pipeline's names, which is how `conversation` is matched.
- **One box.** Send posts `{"text": <box, verbatim>, "mode": "draft"}`. Enter sends, Shift+Enter adds a line.
- **Speech bubbles** (`bubbleFeed`, `paintBubbles`): each agent's latest action beside its face for about six
  seconds, three at most. A message uses the trace's own words; a step uses its plain description or result;
  the decision gate's bubble is the ruling with its probability.
- **"All steps N"** in the top bar opens the list; it is closed by default. The feedback box is inside its
  Notebook tab.
- **Versions.** On a finished run the bottom bar offers "Make another version for" Shares, Clicks, Likes,
  Watch to end, posting `{"brief": <base slug>, "mode": "draft", "goal"}`. `/api/versions` feeds the switcher and
  the "Built for ... Predicted: ..." line under the film; if it errors, both are hidden.

## Fifth pass

- **Motion on the whole avatar** (portrait included): each `.rf` wanders 10 to 16 px on its own period (`drift`),
  its picture tilts (`tilt`), it leans toward the pointer (`--lean`, `--px`, `--py` set in `aimAll`), a working
  agent pulses, and an agent whose bubble has just appeared hops once. All are off under reduced motion.
- **Under the film**: the "Built ... Predicted ..." line, Open, Download, and the cut toggle only when a run
  has two or more cuts. The file path is the buttons' tooltip.

## What was checked, and how

- `node --check` on the three scripts; `trace.js` run in Node over every trace in `outputs/` and the mock.
- Headless Chrome driven over the DevTools protocol, on mock data: composer, website detection, mode
  switch, a real recording from a fake microphone posted to `/api/transcribe?mock=1`, opening a run, the 14-row
  roster, threads, the video file and its Open and Download links, a Jev decision with probabilities, the
  agent panel with a step's prompt and output, the replay, and the back button. No page errors.
- `/api/run` and `/api/feedback` were never called. Their request bodies were checked with the two POSTs
  stubbed inside the test.
- Screenshots at 1440 by 900 and 1100 by 760.

## Not checked

- A real run started from the page (no credits spent), so the "Starting" screen has only been seen with a stub.
- A real, unstubbed feedback post, and real (non-mock) transcription.
- Safari and Firefox. Recording in Safari should send `audio/mp4`; nobody has tried it.
- Phone widths: the layout stacks under 920 pixels but was only glanced at.
- A plan-only run's finished screen (no plan-only trace existed to look at).

## Back-end gaps

None of these is faked in the UI. Each is something `run.py` or `serve.py` would have to add.

1. **Steps have no timestamps.** Messages have `at`, steps only `duration_ms`. The page places each message
   after the step that produced it using fixed rules (`anchors` in `trace.js`). A `finished_at` on each step
   would make that exact.
2. **The trace does not say a run is plan-only until it ends.** `config` has `draft` but not `plan_only`. A run
   started from this page remembers its mode in the browser; any other unfinished non-draft run is labelled
   "Full or plan".
3. **A crashed run looks unfinished for ever.** There is no top-level `error` or `status`. The page infers
   "Stopped" from the file's age and shows the tail of `/api/log`.
4. **`/api/run` has no mock option**, so composer to studio cannot be rehearsed without credits. Start is off on
   the mock page.
5. **`/api/feedback` always writes to the real `memory/`**, never to `outputs/.mock/memory`. Feedback is off on
   the mock page so test notes cannot reach the real notebook.
6. **Messages do not name the step or artifact they refer to**, only a free-text `about`. A `step` id on each
   message would let the page link them directly. The `about` text also leaks "shot None" for whole-cut notes
   (the page hides it).
7. **Nothing in the trace asks for a human decision**, so the page shows no such state.
8. **Mock reference images are `file://` addresses**, which a web page cannot load. Real runs give `https://`
   addresses and those show in the agent panel, if the venue network reaches them.
9. `shot_list_review` is run by the judge LLM but its notes are sent as "Jev" in `conversation`. The page shows
   the names the trace gives.
