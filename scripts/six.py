#!/usr/bin/env python3
"""Several films per hidden brief, all made at the same time, then submitted.

    .venv/bin/python scripts/six.py a.md b.md c.md                 # 3 films of a, 2 of b, 1 of c
    .venv/bin/python scripts/six.py --counts 2,2,1 a.md b.md c.md
    .venv/bin/python scripts/six.py --deadline 15:57 a.md b.md c.md  # submit whatever is finished at that time, then again at the end
    .venv/bin/python scripts/six.py --mock a.md b.md c.md           # free practice: no commit, no push

Each film of the same brief is built to earn a different response (the brief's own goal, then shares,
likes, clicks), so the versions differ on purpose. Every film is one ordinary `run.py` run with its
own traces.json. Films land in outputs/<brief>/ and outputs/<brief>--<aim>/.
"""
import argparse
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PY = ROOT / ".venv" / "bin" / "python"
AIMS = [None, "shares", "likes", "clicks", "watch_to_end"]
LABEL = {None: "the brief's own goal", "shares": "shares", "likes": "likes", "clicks": "clicks", "watch_to_end": "watch to the end"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("briefs", nargs="+")
    ap.add_argument("--counts", default="3,2,1")
    ap.add_argument("--deadline", help="HH:MM: submit what is finished at this time, keep the rest running, submit again at the end")
    ap.add_argument("--budget", default="12")
    ap.add_argument("--full", action="store_true", help="1080p instead of the 720p draft")
    ap.add_argument("--mock", action="store_true")
    args = ap.parse_args()
    counts = [int(x) for x in args.counts.split(",")]
    counts += [1] * (len(args.briefs) - len(counts))
    out_dir = ROOT / "outputs" / (".mock" if args.mock else "")
    logs = ROOT / "outputs" / "logs"
    logs.mkdir(parents=True, exist_ok=True)
    started = time.time()

    jobs = []  # (slug, brief stem, aim, process)
    for src, n in zip(args.briefs, counts):
        src = Path(src).expanduser()
        dest = ROOT / "briefs" / src.name
        if src.resolve() != dest.resolve():
            shutil.copy(src, dest)
        for aim in AIMS[:max(1, n)]:
            slug = dest.stem + (f"--{aim}" if aim else "")
            cmd = [str(PY), str(ROOT / "run.py"), str(dest), "--budget", args.budget]
            cmd += [] if args.full else ["--draft"]
            cmd += ["--aim", aim] if aim else []
            cmd += ["--mock"] if args.mock else []
            log = open(logs / f"{slug}.log", "w")
            jobs.append((slug, dest.stem, aim, subprocess.Popen(cmd, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)))
            print(f"started {slug}", flush=True)
            time.sleep(1.5)

    def finished():
        ok = []
        for slug, stem, aim, _ in jobs:
            video, trace = out_dir / slug / "final.mp4", out_dir / slug / "traces.json"
            if video.exists() and trace.exists() and video.stat().st_mtime >= started and video.stat().st_size > 10000:
                ok.append((slug, stem, aim))
        return ok

    def submit(note):
        ok = finished()
        print(f"[{datetime.now():%H:%M:%S}] {note}: {len(ok)} of {len(jobs)} films finished: {[s for s, _, _ in ok]}", flush=True)
        if not ok or args.mock:
            return
        sub = ROOT / "SUBMISSION.md"
        text = sub.read_text()
        header = "| Brief | Final video | Trace |\n|---|---|---|\n"
        rows = "".join(f"| {stem}: film {[a for a in AIMS].index(aim) + 1}, built for {LABEL[aim]} | `outputs/{slug}/final.mp4` | `outputs/{slug}/traces.json` |\n"
                       for slug, stem, aim in ok)
        table = re.compile(r"\| Brief \| Final video \| Trace \|\n\|---\|---\|---\|\n(?:\|.*\|\n?)*")
        if table.search(text):
            text = table.sub(lambda _: header + rows, text, count=1)
        text = re.sub(r"(- \*\*Hidden brief\(s\) run\*\*:).*", lambda m: f"{m.group(1)} {', '.join(sorted({stem for _, stem, _ in ok}))} "
                      f"({len(ok)} films: several per brief, each built to earn a different response)", text, count=1)
        sub.write_text(text)
        files = ["SUBMISSION.md"] + sorted({f"briefs/{stem}.md" for _, stem, _ in ok})
        for slug, _, _ in ok:
            files += [f"outputs/{slug}/final.mp4", f"outputs/{slug}/traces.json"]
            if (ROOT / "outputs" / slug / "post_kit.md").exists():
                files.append(f"outputs/{slug}/post_kit.md")
        git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True)
        git("add", "--", *files)
        git("commit", "-q", "-m", f"Hidden brief films ({len(ok)}): {', '.join(s for s, _, _ in ok)}\n\nCo-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>")
        git("fetch", "-q", "team", "main")
        if git("merge-base", "--is-ancestor", "team/main", "HEAD").returncode != 0:
            print(git("-c", "rebase.autoStash=true", "pull", "-q", "--rebase", "team", "main").stderr[-300:])
        for _ in range(4):
            r = git("push", "-q", "team", "anz-pipeline:main")
            if r.returncode == 0:
                print(f"[{datetime.now():%H:%M:%S}] pushed: {git('log', '--oneline', '-1').stdout.strip()}", flush=True)
                return
            time.sleep(4)
        print("PUSH FAILED:", r.stderr[-300:], flush=True)

    early_done = False
    while any(p.poll() is None for *_, p in jobs):
        time.sleep(5)
        if args.deadline and not early_done and datetime.now().strftime("%H:%M") >= args.deadline:
            submit("deadline reached")
            early_done = True
    submit("all runs ended")
    for slug, _, _, p in jobs:
        print(f"  {'OK     ' if (out_dir / slug / 'final.mp4').exists() else 'MISSING'} {slug} (exit {p.returncode})")


if __name__ == "__main__":
    main()
