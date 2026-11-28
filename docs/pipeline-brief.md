# Context for the pipeline

For Zafer. Paste this into your coding agent as the starting prompt, then add what you want it to take on.

## The task

We are team ANZ at "No Slop Allowed" (36 Labs × fal). The system takes a short brief (a name, a URL, two sentences, no creative direction) and produces one finished promotional video plus a `traces.json`, end to end, with no questions and no manual edits.

- Judges score video quality first, then diversity across briefs and repeat runs, then novelty.
- Hidden briefs unlock at 15:40 and the fork is due at 16:00, so two or more briefs must finish in under 20 minutes.
- All generation goes through fal with the shared `FAL_KEY` in `.env`.

## Where it is

Everything is in `run.py` (Python, one file). The studio UI in `ui/` only reads the trace files and is Nicole's area.

```bash
python -m venv .venv && .venv/bin/pip install -r requirements.txt   # needs ffmpeg
cp .env.example .env                                                 # add FAL_KEY
.venv/bin/python run.py briefs/01-ep-133.md            # full quality
.venv/bin/python run.py briefs/*.md                    # several briefs in parallel
.venv/bin/python run.py briefs/02-nike.md --draft      # 720p, no regeneration, about $3
.venv/bin/python run.py briefs/04-granola.md --mock    # no API calls, about 15 seconds
```

Output lands in `outputs/<brief>/final.mp4` and `outputs/<brief>/traces.json`.

## How quality is defined

`quality_framework.json` is the single definition, read by the writer, the director and every judge. The baseline is no slop. Above it, a film scores higher the more likely it is to move the viewer toward the behavioural goal (buy, book a call, sign up), which the enrichment agent takes from the brief or from the site's own calls to action and the judge audits. Dimensions are scored 1 to 5 against written anchors and tied to named behavioural-science mechanisms. `docs/quality-framework.md` is the readable version; regenerate it with `python run.py --write-docs`. `python run.py --scoreboard` prints every run's score per dimension, for comparing the judge with a person's hand-scoring.

## The stages

Each is a logged step in the trace. Three kinds of model, all on fal: writers use `anthropic/claude-opus-5.5`; the reasoning and watching judge uses `google/gemini-3.1-pro-preview` (both through `openrouter/router`, which requires `reasoning: true`); and every gate, meaning every true/false and every tag, is decided by TypeSafe's Jev decision model through `openrouter/router/decisions` (`decide()` in the code), which returns a typed answer with a probability in about a second. If a Jev call fails, the LLM's own check is used.

1. **Research** (`research`, `web_research`): scrape the brief's URL and its most informative pages for text and candidate product images, and run a web search for independent information.
   **Brief enrichment** (`enrich_brief`): the writer rebuilds the thin brief with a source and quote for every claim, including who the customer is. The judge audits it against the material, strikes unsupported claims, and caps the customer confidence. If the site turns out to be a different company, only the client's own words are kept. Low confidence makes later agents build on the product, not on an invented persona.
   **Trend scout** (`trend_research`): a web search for what is holding attention in short-form video for this category now, returned as sourced patterns marked fresh, common or overused. It runs in parallel and feeds the story writer and the director. It reads what is written about current work; it cannot watch videos.
2. **Checklist** (`build_checklist`): the writer extracts stated requirements and infers unstated ones, tagged must / nice_to_have / must_avoid. The judge hunts gaps and wrong tags. Code merges and adds default must-avoids (close-up hands, on-screen text, crowds, real people).
3. **Stories** (`pick_lenses`, `write_stories`): Jev rules out styles that clash with the brand; three are drawn from the rest. Three writers then work at the same time, one style each, so the three ideas are independent.
4. **Judge** (`choose_story`): each story scored alone, reasoning before score, on checklist compliance plus watchability, feasibility, brand fit and originality. A failed must gets one fix round with code-written feedback. Scores within 0.1 go to a head-to-head asked twice with the order swapped.
5. **Style bible** (`write_style_bible`): look, a 140-character look line, medium, palette, and up to three cast members with fixed descriptions.
6. **In parallel:** the shot list (`write_shot_list`: 3 to 6 shots, exact total seconds, judge review, code checks) and the character sheets (`make_sheets`: a front and a three-quarter image per cast member from `fal-ai/nano-banana-pro`, vision-checked, one regeneration).
7. **Video** (`make_video`): `kling/v4/reference-to-video`, shots as `multi_prompt` (512 characters each, cast named as `@Element1` to `@Element3`), sheets as `elements`. Fallbacks: `fal-ai/kling-video/v3/pro/text-to-video`, then per-shot `fal-ai/veo3.1/fast` stitched with ffmpeg.
8. **Sound and assembly** (`make_narration`, `make_music`, `assemble`): ElevenLabs narration, one ace-step music bed and an end card, mixed in ffmpeg.
9. **Final judge** (`judge_final`): `openrouter/router/video` watches the cut with sound; a vision call compares one frame per shot to the sheets. Below 3.8 out of 5, or with a failed must, the shot list is revised and the video regenerated once if the time budget allows. The best-scoring version ships.
10. **Memory** (`Memory`): score, defects and lessons are appended to `memory/` and read by every later run.

## What is proven

One real run has completed on the EP-133 brief in draft mode: 7 minutes 37 seconds, every stage worked, Kling 4 took 192 seconds for a 15-second, five-shot video.

- The film itself looked strong: consistent characters, coherent story, good sound.
- The judge scored it 2.16, correctly, because the product was drawn wrong. The reference sheet had been built from an image of the wrong side of the device, and Kling reproduced that sheet faithfully.
- So reference-sheet quality decides product accuracy. The sheet prompts and the product-image picker have been changed since; that fix has not yet been confirmed by a second real run.

## Where quality work is needed

1. **Product accuracy.** Confirm the new product-image picker chooses a correct reference on each starter brief.
2. **The final judge.** It is the most important agent to tune. Check that its scores track what a person sees, on more than one brief.
3. **Checklist discipline.** On the first run it tagged an invented requirement ("hands pressing pads") as a stated must, which fought a default must-avoid. The prompts now forbid that; check it holds.
4. **Timing.** A full run with one regeneration is roughly 12 to 13 minutes. Two hidden briefs in parallel must fit in 20.
5. **Other briefs.** Nike, Minor Figures, Granola and 36 Labs have not had a real run yet.

## Ground rules

- Do not change trace field names without telling Nicole; the UI reads them.
- Run `--mock` after any change to `run.py` before spending credits.
- Roughly $150 of fal credit in total. A full run is $5 to $9; a draft is about $3.
- Commit small and often. Public commits during the day are part of the judging.
- Never cap or shrink a video to fit GitHub. No file-size limit, no higher CRF, no lower bitrate or resolution, no re-encode to make it smaller. Quality comes first. If a `final.mp4` is over GitHub's 100 MB limit, it stays out of git: `traces.json` is committed and the video is linked in `SUBMISSION.md`, as the README allows. `scripts/hidden.sh` already does this.
