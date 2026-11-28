# Context for the studio UI

For Nicole. This is everything needed to design and build the interface for our hackathon entry. Paste it into your coding agent as the starting prompt, then add what you want it to do first.

## The situation

We are team ANZ (Ahmed, Nicole, Zafer) at "No Slop Allowed", a one-day hackathon run by 36 Labs and fal on Saturday 28 November.

- **The task:** build a system that takes a short brief and produces one finished promotional video worth watching, end to end, with no questions asked and no manual editing.
- **The input:** each brief is a name, a URL and two sentences. No creative direction. Starter briefs are in `briefs/`: a Teenage Engineering sampler, Nike, Minor Figures oat milk, Granola, and one we added for 36 Labs itself.
- **The output per brief:** `outputs/<brief>/final.mp4` and `outputs/<brief>/traces.json`, a log of every step.
- **How we are judged:** video quality first, then diversity (different briefs and repeat runs must look different, or get better), then novelty.
- **The clock:** hidden briefs unlock at 15:40. Code freeze and submission are at 16:00. Judges visit each table from 16:05. Eight finalists then give a two-minute presentation.

Video quality is the priority and the pipeline already exists. The UI's job is the novelty and the demo: in the 20 seconds a judge stands at our table, it should show how the system thinks and that it improves itself.

## The one hard rule

**The UI is a read-only viewer.** It reads the JSON and video files the pipeline writes. It never calls the pipeline, never changes a prompt, and never sits in the path of a run. If the UI is broken or closed, the videos must come out identical. This is what lets us gamify without risking quality.

## The concept

A film studio where every agent is a character at a desk, and two judges walk the floor inspecting everyone's work.

Every line a character "says" must come from that step's real output in the trace. No invented chatter, no fake progress. If the trace has nothing, the character says nothing.

### The crew

| Character | Agent | Trace step names | What it produces |
|---|---|---|---|
| Pip, the scout | Research and brief enrichment | `research_website`, `brief_web_research`, `brief_enrich`, `brief_final` | Site pages and web findings, then an enriched brief where every claim has a source, with a customer profile and a confidence level (also at top-level `enriched_brief`) |
| Radar, the trend scout | Attention research | `trend_research` | 4 to 6 patterns holding attention in this category now, each with a mechanic, an example, a source and how worn out it is (also at top-level `attention_patterns`) |
| Tally, the checklist keeper | Checklist | `checklist_extract`, `checklist_merge` | Strategy (audience, insight, tone), format, and items tagged must / nice_to_have / must_avoid, each marked stated or inferred |
| Quill, the writer | Stories | `story_write`, `story_fix_*` | Three obvious ideas it rejected, then three stories, each through a different creative lens |
| Hue, the art director | Style bible | `style_bible`, `style_bible_checks` | Look, a one-line look, three palette colours, a cast of up to three with fixed descriptions |
| Slate, the director | Shot list | `shot_list`, `shot_list_revise`, `shot_list_revise_after_judge` | 3 to 6 shots with seconds, visual and sound; narration lines; music prompt; end card |
| Mimic, casting | Character sheets | `character_sheet_<name>` | A front and a three-quarter reference image for each cast member (image URLs are in the step's outputs) |
| Lens, the camera | Video | `generate_video_v1_kling4`, `..._kling3`, `..._veo_shot_N`, `stitch_v1` | One multi-shot video. Failed engines appear as steps with an `error` |
| Echo, sound | Narration and music | `narration_v1_N`, `generate_music` | Narrator audio and one music track |
| Splice, the editor | Assembly | `assemble_v1`, `upload_v1`, `sample_frames_v1` | The finished cut with end card and mix |

### The judges

Two characters, and they are two different kinds of model.

| Judge | What it really is | Step names | Visits |
|---|---|---|---|
| Jev | TypeSafe's Jev decision model on fal (`openrouter/router/decisions`). It answers typed questions (yes/no, pick one) with a probability, in about a second. Every gate is Jev's: is this claim supported, how should this requirement be tagged, does this story meet each must, which of two tied stories wins, does the shot list cover each must, is each line accurate | `brief_verify`, `checklist_tag`, `gate_story_A_r1` (and `_r2`), `tiebreak_1`, `tiebreak_2`, `gate_shot_list`, `gate_facts` | Pip, Tally, Quill, Slate |
| Iris | The LLM judge (Gemini). It reasons in words, scores against the framework and watches images and video | `product_photo`, `checklist_gaps`, `judge_story_A_r1`, `shot_list_review`, `character_sheets_review`, `cold_viewer_v1`, `judge_video_v1`, `judge_frames_v1` | Pip, Tally, Quill, Slate, Mimic, Splice |

Each Jev step's `outputs` holds the answer and its probability for every question (`noul` is the probability of yes). Showing those probabilities is a nice detail: the gate is not a mood, it is a number.

Other things in the trace worth showing: `conversation` (every message one agent sent another: `from`, `to`, `about`, `message`), `prompt_lint` (the prompt checker's warnings), and `versions[].cold_viewer` (what a stranger with no context made of the film).

### The notebook

The self-improvement loop. After every run the final judge writes up to three lessons, and the run's score and defects are saved. Every later run reads them. This is the story the judges most want to see, so it deserves real screen space.

## The data contract

Everything is plain files served over HTTP from the repo root.

| File | What it is |
|---|---|
| `outputs/live.json` | Map of brief name to the path of its current run's trace. Updated when a run starts |
| `outputs/<brief>/run-<timestamp>/traces.json` | The live trace. Rewritten after every step |
| `outputs/<brief>/traces.json` and `final.mp4` | Copies of the finished run. These are what we submit |
| `outputs/<brief>/run-<timestamp>/final_v1.mp4`, `final_v2.mp4` | Each judged cut |
| `memory/runs.jsonl` | One line per finished run: brief, run_id, title, lens, logline, look, score, engine, defects |
| `memory/lessons.json` | List of lessons: scope (`craft` or `brief`), brief, run_id, lesson |

Top-level fields in a trace:

- `brief`, `run_id`, `seed`, `started_at`, `finished_at` (null while running), `config`
- `running`: steps in progress right now, each with `name`, `model`, `started_at`
- `steps`: finished steps, in order
- `memory_read`: the lessons and earlier runs this run was given
- `enriched_brief`: `entity`, `claims` (each with `source` and `quote`), `claims_struck`, `product`, `customer` (with `confidence`), `brand`, `unknowns`
- `checklist`: `strategy` (includes `customer`, `audience_confidence` and `behavioural_goal`: the action we want from the viewer, with its evidence and confidence), `format`, `items`
- `attention_patterns`: the trend scout's patterns, each with `mechanic`, `behavioural_mechanism`, `response`, `saturation`, `url`
- `story_scores`: each story's `id`, `title`, `total`, `failed`, `rounds`
- `chosen_story`, `style_bible`
- `versions`: each cut's `version`, `file`, `engine`, `score`, `scores` (one per framework dimension), `below_floor`, `predicted_effect` (who it would move, who it loses, weakest component, suggested change), `failed`, `defects`
- `chosen_version`, `final_score`, `lessons_written`, `output_video`

Each step has `id`, `name`, `model`, `inputs`, `prompt`, `system_prompt` (LLM steps), `tool_calls`, `outputs`, `duration_ms`, and `error` if it failed. Judge steps put a `reasoning` and a `score` for each criterion in `outputs.criteria`, and a pass or fail with a reason for each checklist item in `outputs.checklist`.

Please treat these field names as fixed. If you need a new field, ask Ahmed or Zafer rather than changing `run.py`, so the trace we submit stays valid.

## The quality framework

`quality_framework.json` at the repo root defines quality for every agent and judge, and the UI can read it directly. It has the 15-second timeline, ten named behavioural-science mechanisms with their sources, and ten scored dimensions in two tiers: baseline (no slop) and behavioural impact (does the film move the viewer toward the goal). Each story in the trace lists the `mechanisms` it uses. Showing the goal, the mechanisms in play and the per-dimension scores is the clearest way to show judges how we define good. A readable version is `docs/quality-framework.md`.

## Starting a run from the page

`serve.py` is the link between the front end and the pipeline. Start it with `python serve.py` and open http://127.0.0.1:8036/ui/ . It serves the UI and the output files, and adds a small API. Every run it starts is the same command a person would type in the terminal.

| Call | Body | Returns |
|---|---|---|
| `GET /api/briefs` | | `[{"slug", "name", "has_url"}]` |
| `POST /api/run` | `{"url", "prompt", "mode"}` or `{"brief": slug, "mode"}`. `mode` is `"plan"` (cents, no video), `"draft"` (720p) or `"full"` (1080p) | `{"slug", "command"}` |
| `POST /api/feedback` | `{"brief": slug, "text"}` | `{"ok": true}` |
| `GET /api/log?slug=...` | | the last lines of that run's log, as text |

Progress is not pushed. Poll `outputs/live.json` (brief name to the path of its live trace) and then that trace file, about once a second. A plan-only run puts the exact video prompt in the trace's `video_prompt` and the prompt checker's warnings in `prompt_lint`.

The prototype page already has a working form (website, prompt, "See the plan", "Make a draft video") wired to this API.

## What exists now

`ui/index.html` is a working prototype: one file, plain JavaScript, no build step. It polls the trace every 1.2 seconds, lights up each desk as its step runs, moves Jev and Iris to the desk they are reviewing, shows the final video with its score, the story scores, the checklist, the notebook and a step log. A "Replay this run" button plays a finished run back step by step.

It is functional, not designed. The blob characters, emoji tools and dark dashboard layout are placeholders, and they are exactly the kind of thing that reads as AI slop. Replacing the look is the main job.

### Running it

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/python run.py briefs/04-granola.md --mock     # fake run, no credits, about 15 seconds
.venv/bin/python -m http.server 8036 --bind 127.0.0.1   # from the repo root
# open http://127.0.0.1:8036/ui/?root=outputs/.mock      (mock data)
# open http://127.0.0.1:8036/ui/                         (real runs)
```

Mock mode exercises every path, including a story sent back for a fix, a tie-break, a redrawn character sheet and a failed first cut that is regenerated. Use it to design against. Real traces have much richer text.

## What to build, most valuable first

1. **A look that is ours.** Original characters with some personality, and a studio floor that reads at arm's length on a laptop. No characters or art from existing games.
2. **Run-over-run improvement.** From `memory/runs.jsonl` and `memory/lessons.json`: for one brief, each run's title, lens, look and score in order, with the lessons learned between them. This is the self-improvement proof.
3. **Click a character to see its real work.** The actual prompt it was given and what it returned. Judges like seeing that nothing is faked.
4. **Judge scorecards.** Jev's and Iris's reasoning and scores per criterion, and the checklist with pass or fail against the finished film.
5. **Version one against version two.** Both cuts side by side with the defects that triggered the regeneration.
6. **Several briefs at once.** At 15:40 we run two or more hidden briefs in parallel, and the UI should show them all.
7. **A demo mode for the two-minute presentation.** Replay a finished run at a controlled pace, ending on the video.

## Constraints

- Keep it without a build step if you can, so it runs from the repo with one command on any of our laptops.
- It must work both live during a run and as a replay of a finished one.
- Legible from a metre away. Table judging is a few people looking over a shoulder.
- Commit small and often. Public commits during the day are part of how we are judged.
- An MVP within the hour, then we iterate.

## Open design questions for you

- One screen, or a floor view plus a detail view?
- How much do the judges move? Constant motion is charming for ten seconds and tiring after thirty.
- What does a judge rejecting something look like? It happens in most runs and is the most interesting moment.
- Sound or no sound in the UI, given the video itself has audio?
