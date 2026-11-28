# Siar's decisions: read and apply these first

**These are really important notes.** They come from Siar, who decides how the pipeline should work. They are decisions, not suggestions. Siar does not write the code: Ahmed's agent does.

For Ahmed's agent:

- Pick up each note below and fix it in `run.py` and the docs.
- Each note says what the code does now and what has to change. How to build it is your call.
- After each fix:
  - Run `--mock`.
  - Name the note number in the commit message, for example "Siar #4".
  - Tick the box here.
- **These notes apply to the default fast lane too, not only to `--thorough`.** If a note costs too much time under the limit of 2 fal requests at a time, find a faster way to meet it, such as running the three story writers at the same time. Don't drop the note.

## 1. Styles must fit the brief and the brand

- [x] Done

**Applied:** Done. Jev rules on each of the 16 styles for this brand (`styles_fit`); the three are drawn at random from the ones that fit and that this brief has not used. `pick_lenses` in `run.py`.

**Now:** `run_brief` draws 3 lenses at random from `LENSES`, choosing only lenses this brief has not used before. A lens can be chosen even if it has nothing to do with the brand.

**Change:** only use styles that are relevant to this brief and this brand.
- Randomness is still welcome among the relevant styles.
- Still avoid repeating styles this brief has used before.
- A style that clashes with the brand's tone or product must never be chosen. A silly parody for a luxury skincare brand is one example.

## 2. Three stories, written by three agents in parallel

- [x] Done

**Applied:** Done. Three writers run at the same time, one style each (`story_write_A`, `_B`, `_C`). Docs updated.

**Now:** one `story_write` call writes all three stories.

**Change:** three separate agents run at the same time, one per style, and each writes one story. This gives three independent ideas instead of one writer's three variations.

Update the docs to match: stage 3 in `docs/pipeline-brief.md` and in `SUBMISSION.md`.

## 3. People may act, if the action is well described

- [x] Done

**Applied:** Done. People may act: the story and director rules ask for one clear physical action described precisely (what, with what, at what pace). The linter now blocks only vague or exaggerated acting and close-ups of hands. The film's one character gets a reference image so they stay the same person.

**Now:** after the teammate review, people must stay still or partly out of frame:
- The story rules say the story is told "not through an actor".
- A default must-avoid bans "a person as the moving subject".
- The prompt linter rejects words like walks, smiles, sips and nods.

**Change:** people can do things, as long as each action is described well enough to look realistic.
- One clear physical action per shot.
- Concrete details: what they do, with what, and at what pace.
- Block vague or exaggerated acting, not all acting. Relax the rules and the linter to match.

## 4. Up to 2 fix rounds for a story

- [x] Done

**Applied:** Done. The room's rewrite is fix one; `settle_story` then judges again, fixes once more if it fails, and judges a last time: judge, fix, judge, fix, judge.

**Now:** `choose_story` gives a story that fails the checklist one fix, then judges it once more.

**Change:** up to **2** fix rounds: judge, fix, judge, fix, judge. Our original plan had 3 and the code has 1, so 2 is the middle ground.

## 5. Shots do not need a 3-second minimum

- [x] Done

**Applied:** Done. No minimum in the plan or the linter. Kling 4's own minimum is 1 second per shot (its schema: integer 1 to 30), and that is the only limit. 3 to 6 shots.

**Now:** the plan asks for 3 to 5 shots of at least 3 seconds each, and the linter rejects shots under 3 seconds.

**Change:** remove the fixed minimum. Each shot is as long as the story needs. Check Kling 4's real minimum per shot and use only that as the limit.

## 6. Keep the "not" rule

- [x] Kept

**Applied:** Kept.

The linter rejecting negations such as "not" and "no" is a strong decision. Keep it. Video models draw what you name, so "no cup" puts a cup on screen.

## 7. Reminder: separate sound can drift

- [x] Checked, and the decision written down

**Applied:** Checked. Decision: keep the narrator and music separate, and measure instead of trusting. Reasons: every spoken word is fact-checked before it is voiced, the brand name is pronounced correctly, and one music bed cannot drop out between shots. The drift risk is real, so `sync_narration` now finds where each cut actually falls in the generated video and moves each narration line by the same amount; the measured drift is logged in the trace (`largest_drift_s`). If real runs show drift it cannot correct, we go back to native sound.

**Now:** Kling is told "no background music". The narrator comes from ElevenLabs and the music from ace-step, mixed in afterwards with ffmpeg.

**The problem:** we first decided that Kling makes all the sound in one call. Sound made separately can drift away from the picture:
- A narration line lands on the wrong shot.
- The music fights the sound effects or the cuts.
- The voice doesn't match the mood of the scene.

**Change:** check this properly.
- If you are confident it will not drift, keep the current approach and write down why, here or in `docs/pipeline-brief.md`.
- If you are not confident, go back to native sound from Kling.

## 8. Text on the video must not look like AI slop

- [x] Done

**Applied:** Done. Much less text: only the opening line and the end card. Narration is spoken, not written across the film (`--captions` turns it back on). The art director picks a typeface, case and colour for each film from seven faces, and the end card uses the same. The final judge now rules on whether the text looks designed (`text_design`); if not, the film is re-cut without it, which is local and free.

**Now:** the film gets a hook caption for the first 3 seconds, captions for the narration, and an end card with the product name, the real product photo and the website address.

**Siar's view:** this is probably a bad idea. Added text easily makes a film look cheap and templated, which is exactly the AI slop the judges are looking for.

**Change:** text stays only if it looks designed, not generated.
- Good typography that fits the film's look.
- Little of it, placed with care.
- The final judge must check how the text looks, not only whether it is spelled right.
- If that can't be guaranteed, remove the captions, and keep the end card only if it passes the same check.
