# Submission

Fill this in before the submission deadline and submit your fork link through the hackathon portal.

## Team

- **Team name**: ANZ
- **Members**: Ahmed Elamin, Nicole Jiang, Zafer Siar Konyar
- **Hidden brief(s) run**: drake, louis-vuitton, no-slop-allowed (6 films; several per brief, each built to earn a different response)

## How it works

`run.py` takes a brief file and runs fourteen agents with no human input. Three kinds of model, all on fal: a writer model, an LLM judge from a different family, and Jev, a decision model that rules on every gate with a probability.

1. **Research and brief enrichment**: reads the brief and the brand's own site, then rebuilds the thin brief with a source for every claim, the customer, and the action the client wants from a viewer. Jev strikes anything unsupported.
2. **Viral scout**: ahead of time, watches the most- and least-viewed real short videos in a category and records what separates them. Runs read that library.
3. **Checklist**: what the film must do and must avoid; Jev tags every item.
4. **Three stories**: Jev rules out styles that clash with the brand; three writers then work in parallel, one style each.
5. **Gate and pick**: Jev checks each story against the checklist and scores it.
6. **The room**: the researcher, the scout and a "stranger" each tell the writer what is wrong; the writer answers and rewrites. Up to two fix rounds.
7. **Style bible, shot list and reference images**: one location, one look, a typeface; a prompt checker rejects wording known to produce AI-looking video before anything is generated.
8. **Video**: one multi-shot Kling 4 generation using the real product photo as its reference, with Kling 3 and stitched Veo shots as fallbacks.
9. **Sound and assembly**: fact-checked narration, one music bed and an end card, with the narration re-timed to where the cuts actually fall.
10. **Final judges**: a stranger with no context watches the cut; a critic scores it against `quality_framework.json`, which is grounded in published behavioural research. A failing cut is revised and regenerated once if time allows.
11. **Memory**: scores, defects, lessons and human feedback are saved and read by every later run.

## How to run

Setup and command to pass in a brief and produce a final video plus `traces.json`.

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt   # needs ffmpeg on PATH
cp .env.example .env                                                 # then add FAL_KEY
.venv/bin/python run.py briefs/01-ep-133.md                          # one brief
.venv/bin/python run.py briefs/a.md briefs/b.md                      # several, in parallel
scripts/hidden.sh path/to/hidden-briefs/                             # hidden briefs: run, check, fill this file, push
# output: outputs/<brief>/final.mp4, traces.json and post_kit.md
# options: --draft (720p), --plan-only (no video), --thorough (web search and extra reviews), --mock (no API calls)
.venv/bin/python serve.py                                            # the studio UI at http://127.0.0.1:8036/ui/studio/
```

Required environment variables (names only, no keys):
- `FAL_KEY`

## Outputs

Include the final video (repo path or public link) and `traces.json` path for each hidden brief:

| Brief | Final video | Trace |
|---|---|---|
| louis-vuitton: built for the brief's own goal | `outputs/louis-vuitton/final.mp4` | `outputs/louis-vuitton/traces.json` |
| louis-vuitton: built for shares | `outputs/louis-vuitton--shares/final.mp4` | `outputs/louis-vuitton--shares/traces.json` |
| louis-vuitton: built for likes | `outputs/louis-vuitton--likes/final.mp4` | `outputs/louis-vuitton--likes/traces.json` |
| no-slop-allowed: built for the brief's own goal | `outputs/no-slop-allowed/final.mp4` | `outputs/no-slop-allowed/traces.json` |
| no-slop-allowed: built for shares | `outputs/no-slop-allowed--shares/final.mp4` | `outputs/no-slop-allowed--shares/traces.json` |
| drake: built for the brief's own goal | `outputs/drake/final.mp4` | `outputs/drake/traces.json` |

## Notes for judges

**What the system is built around**

- One file, `quality_framework.json`, defines what a good film is. The writer, the director and every judge read it. It is grounded in published behavioural research and platform evidence, each with a source link (`docs/quality-framework.md`).
- Every brief is first rebuilt from evidence: who the customer is and what action the client wants. A decision model strikes any claim its source does not support, so a thin brief is enriched without being invented.
- A scout watches real short videos, ranks them by public view counts and records what the most-viewed do that the least-viewed do not (`memory/viral_library.json`).
- The agents talk to each other and it changes the film: every message is in the trace under `conversation`.
- A "stranger" judge watches each cut with no context. If it cannot say what is being sold by second 5, the film fails.
- Each run writes its lessons, and anything a person on the team said about a film, to `memory/`. Later runs read them first.
- Each film comes with `post_kit.md`: caption, alternative openings to test, a shot list for filming the same idea on a phone, and why it should work.

**What worked**

- Different briefs and repeat runs come out visibly different: three runs of one brief gave a tax-office comedy, a silent-film strongman and a macro study.
- Briefs with no website and names shared with famous companies (a clinic called "Target") were handled without confusion.
- Giving the video model the real product photo as a reference keeps packaging accurate when the camera is still.

**What broke, and what we did**

- The fal account allows two requests at a time. Parallel calls queued behind each other, so the default path was cut to about half the calls and every gate moved to a one-second decision model.
- Early films scored well with our own LLM judge but were rejected by people. The stranger judge and recorded human feedback were added because of that.
- Generated people move unconvincingly and small printed text warps when the camera moves. A prompt checker now rejects the wording that caused these before anything is generated.
- Made-up products have no real photo, so their look can drift between shots.

**What we would build next**

- Measure the predictions: post the films and compare real watch-through and clicks with what the judges predicted.
- Add TikTok and Instagram to the scout automatically; today those were looked up by hand for a few categories.
- Regenerate only the weak shot, not the whole film.
