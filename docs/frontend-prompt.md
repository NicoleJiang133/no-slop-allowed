# Front-end design prompt

You are designing the front end for No Slop Allowed, a live hackathon demo that turns a user's brief into a finished short video through a self-improving multi-agent system.

First, inspect the repository and its current UI/backend before designing. Read:
- docs/ui-brief.md
- ui/index.html
- ui/scout.html
- the trace format and a real or mock trace
- the run server's API and output-file handling

Treat the user-provided agent list and API contract below as the source of truth if any referenced file is missing or out of date. Do not invent backend capabilities or display fake agent activity as real.

## Product experience

A judge arrives with their own prepared brief. They should be able to submit it immediately, without signing in, creating a project, answering interactive setup questions, or learning an agent framework.

The core promise is:
"A brief in. A finished video out."

The entry point should feel as direct as Grok's prompt composer:
- One clear text field for the brief.
- A simple record button beside the field, like ChatGPT's voice input.
- One obvious action to start the run.
- Accept a website URL and a prompt where relevant.
- Offer plan, draft, and full modes, but keep the mode choice compact and understandable.
- Do not make the judge choose agents or configure orchestration.

Typing and speaking are equal ways to start. If voice capture is included, show that recording is active, preserve a visible transcript, and let the user use that brief. Do not make the user hunt through settings to find the microphone.

After submission, transition directly into the studio. The user is an observer looking into the work, not a director who has to operate every agent. Keep the original brief accessible while the run proceeds.

## Research references

Study these sources directly before finalizing the design:

1. Grok Bot: https://x.ai/bot
   Use it as a reference for making a multi-agent system easy to understand: one clear entry point, named agents with distinct jobs, real examples of parallel work and handoffs, and an explanation of how the team delivers an outcome. Its landing page presents agents as work-oriented teammates; it does not depend on mascot characters. Borrow the clarity of its framing and the visibility of work, not its branding or enterprise setup.

2. Grok Bot files and results: https://docs.x.ai/grok-bot/files-and-results
   Study its treatment of reviewable outputs: artifacts appear as cards, can be previewed, saved, and revised. Our demo should make the final video file obvious and easy to open.

3. Meta Muse: https://muse.ai/
   Meta Muse voice and avatars: https://about.fb.com/news/2026/11/introducing-muse-ai-voice-expressive-avatars/
   Meta AI Research on Muse avatars: https://research.meta.ai/blog/bringing-your-muse-to-life
   Use Muse to understand responsive presence: an agent can react while listening and speaking, and its expressions and gestures can match the interaction. The important lesson is that an agent feels present through meaningful response and motion, not merely through a static avatar. Keep movement tied to real work states and preserve user control over how prominent characters are.

4. Base44 prompt guide: https://docs.base44.com/Getting-Started/Prompt-guide
   Base44 chat modes: https://docs.base44.com/Building-your-app/AI-chat-modes
   Use these only as interaction references for an understandable describe, build, review, refine cycle. Do not copy their visual style.

Do not confuse the references: Grok Bot informs how to communicate multi-agent work; Muse informs responsive character presence; neither should override our actual workflow or turn this interface into a generic chatbot.

## The crew: 14 agents

There are 10 agents that make the film, followed in order, and 4 checkers. Show the real roles and current work from the trace.

### Film crew, in order

1. Pip, Researcher. Reads the brief and the website, then rebuilds the brief with evidence.
2. Radar, Viral scout. Studies real short videos and learns what gets attention and what does not.
3. Tally, Checklist. Lists what the film must do and must avoid.
4. Quill, Writer. Writes three story options, then rewrites the selected story using feedback.
5. Hue, Art director. Defines the look, location, colours, and cast.
6. Slate, Director. Creates the shot list and the words.
7. Mimic, Casting. Makes reference images for the product and one person.
8. Lens, Camera. Generates the video.
9. Echo, Sound. Creates narration and music.
10. Splice, Editor. Adds captions and the end card, then creates the final mix.

### Checkers

11. Jev, The gate. A decision model. It answers yes/no and sorts items with a probability, quickly. Every pass/fail gate in the system is Jev's. Show its decision and reason clearly; do not portray it as the creative critic.
12. Iris, The critic. Explains and scores the work, including the finished video.
13. The Stranger, Cold viewer. Watches without context, like someone scrolling. If they cannot tell what is being sold by second 5, the film fails.
14. Fact-checker. Checks every word that appears on screen or is spoken.

The notebook and prompt checker are important system parts, but they are not agents. Do not add them to the agent count:
- The notebook carries lessons from earlier films, including human feedback, into future runs.
- The prompt checker flags wording known to produce AI-looking video.

## The central UI idea: show the conversation

The trace's conversation list is one of the most valuable things to put on screen. Make agent-to-agent communication a primary way users understand the system, not a hidden technical detail.

Show concise, chronological messages with clear speakers and recipients. For example:
- Radar and The Stranger report that the product appears too late.
- Quill responds and rewrites the story.
- Jev checks whether the revision passes.
- Slate or Splice updates the next artifact.

Make it easy to see:
- Who said what, to whom, and why.
- Which work or artifact the message refers to.
- Whether a message triggered a revision, a handoff, a pass, a fail, or a request for a human decision.

Keep the full trace readable without making every message equally prominent. Lead with the latest meaningful conversation and let users expand older or technical details.

## How to show agents

The agents should feel alive, but the product must remain professional and extremely clear.

- Preserve the stronger character designs from the earlier project direction. Use the supplied earlier agent artwork as the character reference where available. Do not replace them with realistic humans, generic 3D people, or newly invented cute mascots.
- Avoid a childish look: no baby-like proportions, exaggerated baby eyes, frantic bouncing, confetti, toy-room styling, or celebratory motion for routine events.
- Use restrained, purposeful animation tied to real activity: listening to the brief, researching, comparing, handing off an artifact, reviewing a cut, or waiting on a check.
- Keep the work and video more prominent than the characters. Agents should be visible as part of the studio, not oversized mascots competing with the task.
- Show current status in plain language next to each active agent. Use the trace's running list to determine who is actually working.
- The full crew contains 14 agents, but do not give all 14 equal visual weight at once. Focus attention on the active agents and their current handoffs; keep the complete crew available in a compact roster or expandable view.
- Make it possible to select an agent to inspect its role, current task, inputs, outputs, and trace evidence.

## Visual direction

Create an interface that is clean, distinctive, calm, and professional:
- No purple.
- Use a restrained neutral foundation with strong typography and generous whitespace. Any accent colour should have a clear purpose.
- Use a clear hierarchy: one primary action, one primary work surface, and secondary details available on demand.
- Avoid generic AI styling: gradients used as decoration, excessive cards, nested panels, glowing borders, random sparkles, busy metric grids, and generic "Thinking..." labels.
- Do not turn the studio into a film set or a cinematic episode. It is a third-person view into a real working system.
- Do not expose backend jargon unless it helps the user understand a decision, handoff, or result.

The interface should feel like a real product, not a design concept stuffed with every feature. Delight should come from the agents' distinctive, work-linked behavior and from seeing the system improve its own output.

## Self-improving loop

Make the loop understandable at a glance:
- Prior runs produce lessons in the notebook.
- The current run reads relevant lessons.
- Agents use those lessons while planning, writing, making, and reviewing.
- Human feedback can be submitted after a run.
- That feedback becomes learning material for later runs.

Show the prompt checker's warnings as useful, specific guidance, not as a generic "AI detected" badge.

## Output and run controls

The user's goal is a finished video file. Keep the output visible and reviewable:
- Show a video preview when one exists.
- Show the real output filename and a clear Open/Download action.
- Show whether the run is planning, making a draft, or running in full mode.
- Show honest states for waiting, running, passed, failed, blocked, and complete.
- Never invent progress percentages or claim an agent is working when the trace says otherwise.
- If a check fails, show the reason and the revision it triggered.
- Allow a human to submit feedback through the feedback endpoint, making clear that it informs future runs.

## Backend contract

Use the existing backend contract; keep all statuses and content trace-driven.

- Start the server with: python serve.py
- Open: http://127.0.0.1:8036/ui/
- GET /api/briefs returns available briefs.
- POST /api/run accepts {"url","prompt","mode"}. Modes: "plan" (no video; low cost), "draft", and "full".
- POST /api/run can also accept {"brief":"03-minor-figures","mode":"draft"} for a stored brief.
- POST /api/feedback accepts {"brief","text"} and records human feedback for learning.
- Poll outputs/live.json about once per second. It points to the current trace file.
- Read the trace's running list to know which agents are active.
- Use the step-to-agent table in docs/ui-brief.md to map trace events to the 14 agents.
- Run a mock flow with: python run.py briefs/04-granola.md --mock

Build the interface so it works for the live judging scenario: an unfamiliar judge submits their own brief, sees real agent work and conversation, and can inspect the generated video file.

## Acceptance criteria

A successful design lets a first-time judge:
1. Understand what to do immediately.
2. Type a brief or use one record button without signing in.
3. Start a run without answering setup questions.
4. See which agents are actually working and follow the meaningful conversations and handoffs.
5. Understand the checker decisions and any resulting revisions.
6. See how past lessons and current human feedback contribute to improvement.
7. Open or download the real final video file.

Before coding, verify the actual repository structure and trace schema. If a referenced file or endpoint is missing, report the mismatch and use the supplied contract rather than silently fabricating data.
