# Submission

Fill this in before the submission deadline and submit your fork link through the hackathon portal.

## Team

- **Team name**: ANZ
- **Members**: Ahmed Elamin, Nicole Jiang, Zafer Siar Konyar
- **Hidden brief(s) run**:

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
.venv/bin/python run.py briefs/*.md                                  # several, in parallel
# output: outputs/<brief>/final.mp4 and outputs/<brief>/traces.json
```

Required environment variables (names only, no keys):
- `FAL_KEY`

## Outputs

Include the final video (repo path or public link) and `traces.json` path for each hidden brief:

| Brief | Final video | Trace |
|---|---|---|
| Hidden brief 1 | | |
| Hidden brief 2 | | |

## Notes for judges

Anything worth flagging about what worked, what broke or what you would build next.
