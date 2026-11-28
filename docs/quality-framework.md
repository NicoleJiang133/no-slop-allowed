# Quality framework

This is how we decide whether a film is good. The director builds to it, every judge scores against it, and anyone on the team can hand-score a film with it to check whether the judge agrees with a person.

The source of truth is `quality_framework.json`. Change that file and the director and all judges change with it; this page is generated from it.

## The format

A 15-second vertical (9:16) short-form film.

| Window | Job |
|---|---|
| 0-3s hook | Stop the scroll. The most arresting image, motion or sound comes first, with no establishing shot and no slow build. |
| 3-11s development | One idea escalates. Something changes every 2 to 4 seconds, and every shot adds information the last one did not. |
| 11-15s payoff | The idea lands with a turn, a punchline or a reveal, and the viewer learns what the product is and what it is called. |

## The dimensions

Score each dimension 1 to 5 using its anchors. Most competent work is a 3. A 5 is rare.

### Hook (20%, 0-3s)

Would a stranger scrolling past stop within the first three seconds? Must score at least 3.

Look for: something already happening in the first frame; a question, tension or surprise that needs resolving; sound that grabs from the first second.

| Score | What it looks like |
|---|---|
| 1 | Opens on a slow establishing shot or a static product; nothing to wait for. |
| 3 | A clear subject in motion, but nothing surprising; easy to scroll past. |
| 5 | An arresting image or sound in the first second that makes you need to see what happens next. |

### Visual craft (20%, whole film)

Does every frame look made on purpose, with no AI artefacts? Must score at least 3.

Look for: no warped faces, hands or objects, no flicker, no garbled text; composed for a vertical frame with the subject in the central safe area; one consistent look across all shots.

| Score | What it looks like |
|---|---|
| 1 | Obvious artefacts or a look that changes shot to shot; reads as AI slop. |
| 3 | Clean enough, but generic stock-footage lighting and framing. |
| 5 | A distinct, deliberate look held across every shot, with nothing that breaks the illusion. |

### Product and brand truth (20%, whole film, especially 11-15s)

Is the product shown accurately, and could this film only be for this brand? Must score at least 3.

Look for: the product looks like the real product wherever it appears; tone and world fit this brand, not its category in general; by the end the viewer knows the name and what it is.

| Score | What it looks like |
|---|---|
| 1 | The product is wrong, distorted or absent, or the film could be for any competitor. |
| 3 | The product is recognisable and named, but the film is generic for its category. |
| 5 | The product is accurate and central, and the idea would stop working for any other brand. |

### One clear idea (10%, whole film)

After one viewing, can a viewer say in one sentence what happened and what it was for?

Look for: a single idea, not a montage of unrelated shots; cause and effect between shots; nothing that needs explaining.

| Score | What it looks like |
|---|---|
| 1 | Unrelated shots; no idea what it was about. |
| 3 | Understandable, but the point takes effort or a second viewing. |
| 5 | Instantly clear and retellable in a sentence. |

### Sound (10%, whole film)

Does the sound carry the film as much as the picture?

Look for: narration clear, well timed and in one voice; music continuous with no dropouts or clashes; sound effects matched to what is on screen.

| Score | What it looks like |
|---|---|
| 1 | Dropouts, clashing music, muffled or mistimed voice. |
| 3 | Clean but forgettable; the film would work the same muted. |
| 5 | The sound is part of the idea and makes the film better with headphones on. |

### Pacing and payoff (10%, 3-15s)

Is there no dead second, and does the ending land?

Look for: something changes every 2 to 4 seconds; the ending is a turn, punchline or reveal, not a fade-out; it rewards watching to the end or watching again.

| Score | What it looks like |
|---|---|
| 1 | Drags or repeats; ends by simply stopping. |
| 3 | Moves along, and ends tidily with no real payoff. |
| 5 | Tight throughout, and the last beat makes the whole film click. |

### Originality (5%, whole film)

Would ten other teams given the same brief not have made this?

Look for: not the category's standard advert; not a worn-out social format; a point of view.

| Score | What it looks like |
|---|---|
| 1 | The first idea anyone would have. |
| 3 | A familiar format done well. |
| 5 | An idea you have not seen before that still fits the brand. |

### Subject consistency (5%, one frame per shot)

Do recurring characters and the product match their reference sheets in every shot? Measured by code, not by opinion.

Look for: measured by comparing a frame from each shot with the reference sheets.

| Score | What it looks like |
|---|---|
| 1 | No shot matches. |
| 3 | About half the shots match. |
| 5 | Every shot matches. |

## A film passes when

- Every checklist must is met and every must-avoid is avoided.
- No dimension with a floor scores below its floor (hook, visual craft, product and brand truth: 3).
- The weighted score is at least the pass score.

## Using it to test the system

1. Run a brief: `python run.py briefs/your-brief.md --draft`.
2. Watch `outputs/<brief>/final.mp4` and score each dimension yourself from the tables above, before looking at the judge's scores.
3. Compare with the judge: `python run.py --scoreboard` prints every run's score per dimension.
4. Where you and the judge differ by 2 or more on a dimension, the anchor wording for that dimension needs sharpening in `quality_framework.json`. That is how the judge gets better.
