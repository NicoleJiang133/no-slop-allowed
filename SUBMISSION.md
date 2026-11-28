# Submission

Fill this in before the submission deadline and submit your fork link through the hackathon portal.

## Team

- **Team name**: ANZ
- **Members**: Ahmed Elamin, Nicole Jiang, Zafer Siar Konyar
- **Hidden brief(s) run**:

## How it works

`run.py` takes a brief file and runs these agents with no human input. Writers and judges are different model families.

1. **Research**: reads the brief and scrapes the product's homepage.
2. **Checklist**: one model extracts what the brief states and infers what it leaves unsaid (tagged must, nice to have, must avoid); a second model hunts for gaps and wrong tags; code merges and adds default must-avoids for known AI-video failure modes.
3. **Three stories**: written through creative lenses drawn at random from the ones this brief has not used, after ruling out the three most obvious ideas.
4. **Judge**: each story is scored alone, reasoning before score, against the checklist and four criteria. A failed must gets one code-written fix round. Near-ties go to a head-to-head asked twice with the order swapped.
5. **Style bible**: look, palette and a cast of up to three recurring subjects with fixed descriptions, reused word for word downstream.
6. **Shot list** (judge review plus code checks on timing and prompt length) and **character sheets** (vision-checked reference images) run in parallel.
7. **Video**: one multi-shot Kling 4 generation using the sheets as elements, falling back to Kling 3, then to stitched Veo shots.
8. **Sound and assembly**: narration, one music bed and an end card are added with ffmpeg.
9. **Final judge**: a video model watches the cut with sound and a vision model compares frames to the sheets. A failing cut is revised and regenerated once if time allows; the best-scoring version ships.
10. **Memory**: each run writes its score, defects and lessons to `memory/`, and every later run reads them, so repeat runs differ and avoid earlier mistakes.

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
