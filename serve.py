#!/usr/bin/env python3
"""The link between the front end and the pipeline.

    python serve.py            # then open http://127.0.0.1:8036/ui/

It serves the UI and the output files, and exposes a small API. Every run it starts is the same
`run.py` command a person would type, so a video made from the page is identical to one made from
the terminal. It listens on this machine only.

    GET  /api/briefs                      -> [{"slug", "name", "has_url"}]
    POST /api/run      {"url", "prompt", "mode"}   or   {"brief": slug, "mode"}
                       mode: "plan" (cents, no video) | "draft" (720p) | "full" (1080p, may regenerate)
                       -> {"slug", "command"}
    POST /api/feedback {"brief": slug, "text"}     -> {"ok": true}
    GET  /api/log?slug=...                -> last lines of that run's log, as text
    POST /api/transcribe  (body: the recorded audio; Content-Type audio/webm, audio/mp4 or audio/wav)
                       -> {"text": "what was said"}   (add ?mock=1 to test without credits)
Progress is read from the files the pipeline writes: outputs/live.json and each run's traces.json.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

ROOT = Path(__file__).resolve().parent
LOGS = ROOT / "outputs" / "logs"
MODES = {"plan": ["--plan-only"], "draft": ["--draft"], "full": []}
AIMS = ["watch_to_end", "likes", "shares", "clicks", "remember_brand"]


def versions(slug: str) -> list:
    """Every version made of one brief: what each was built to earn, and what the judge predicts it will."""
    base = slug.split("--")[0]
    out, live = [], {}
    try:
        live = json.loads((ROOT / "outputs" / "live.json").read_text())
    except (OSError, ValueError):
        pass
    names = sorted({d.name for d in (ROOT / "outputs").glob(f"{base}*") if d.is_dir() and d.name.split("--")[0] == base}
                   | {k for k in live if k.split("--")[0] == base}, key=lambda n: (n != base, n))
    for name in names:
        trace = None
        for f in ([ROOT / live[name]] if name in live else []) + [ROOT / "outputs" / name / "traces.json"]:
            try:
                trace = json.loads(f.read_text())
                break
            except (OSError, ValueError):
                continue
        if not trace:
            continue
        aim = trace.get("aimed_at") or {}
        if not aim:  # films made before versions existed: read the aim off the brief's own goal
            kind = (((trace.get("checklist") or {}).get("strategy") or {}).get("behavioural_goal") or {}).get("type")
            aim = {"response": "remember_brand", "label": "Remember the brand"} if kind in (None, "awareness", "other") \
                else {"response": "clicks", "label": "Click or buy"}
            aim["why"] = "read from the brief's goal"
        last = (trace.get("versions") or [{}])[-1]
        video = ROOT / "outputs" / name / "final.mp4"
        done = bool(trace.get("finished_at"))
        out.append({"slug": name, "goal": aim.get("response"), "goal_label": aim.get("label"), "why": aim.get("why"),
                    "state": "done" if done else "running", "score": trace.get("final_score") if done else None,
                    "predicted": {k: (v or {}).get("level") if isinstance(v, dict) else v
                                  for k, v in (last.get("predicted_response") or {}).items()} if done else {},
                    "video": f"outputs/{name}/final.mp4" if done and video.exists() else None})
    return out


def brief_from(url: str, prompt: str) -> Path:
    site = url.strip()
    if site and not site.startswith("http"):
        site = "https://" + site
    host = urlparse(site).netloc.removeprefix("www.") if site else ""
    title = host.split(".")[0].replace("-", " ").title() if host else " ".join(prompt.split()[:5]) or "Brief"
    slug = re.sub(r"[^a-z0-9]+", "-", (host.split(".")[0] if host else title).lower()).strip("-") or "brief"
    path = ROOT / "briefs" / f"{slug}.md"
    path.write_text(f"# {title}\n\n" + (f"URL: {site}\n\n" if site else "") + f"{prompt.strip()}\n")
    return path


def brief_from_text(text: str) -> Path:
    """The whole brief as one paste: a name, maybe a website, a couple of sentences. Saved as it came,
    so the pipeline reads exactly what the person gave."""
    text = text.replace("\r\n", "\n").strip()
    lines = [l.strip() for l in text.split("\n") if l.strip()]
    link = re.search(r"https?://[^\s)>\]]+|\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|co|io|ai|app|org|net|uk|dev|shop|store|studio|xyz|me|us|de|fr)\b[^\s)>\]]*", text, re.I)
    host = urlparse(link.group(0) if link and link.group(0).startswith("http") else "https://" + link.group(0)).netloc.removeprefix("www.") if link else ""
    first = lines[0].lstrip("# ").strip() if lines else ""
    named = bool(lines) and (lines[0].startswith("#") or (len(lines) > 1 and len(first) <= 60 and not first.endswith(".") and not (link and link.group(0) in first)))
    title = first if named else (host.split(".")[0].replace("-", " ").title() if host else " ".join(text.split()[:5]) or "Brief")
    title = re.sub(r"^(?:brief|name|product|company)\s*[:\-]\s*", "", title, flags=re.I).strip() or "Brief"
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:40] or "brief"
    body = "\n".join(text.split("\n")[1:]).strip() if named else text
    path = ROOT / "briefs" / f"{slug}.md"
    path.write_text(f"# {title}\n\n{body}\n")
    return path


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def log_message(self, *a):  # keep the terminal quiet; the pipeline's own log is what matters
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")  # traces change every second
        super().end_headers()

    def reply(self, status: int, body, kind="application/json"):
        data = body.encode() if isinstance(body, str) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/briefs":
            out = []
            for f in sorted((ROOT / "briefs").glob("*.md")):
                text = f.read_text()
                head = re.search(r"^#\s+(.+)$", text, re.M)
                out.append({"slug": f.stem, "name": head.group(1) if head else f.stem, "has_url": "http" in text})
            return self.reply(200, out)
        if u.path == "/api/versions":
            return self.reply(200, versions(re.sub(r"[^a-zA-Z0-9_-]", "", (parse_qs(u.query).get("slug") or [""])[0])))
        if u.path == "/api/log":
            slug = re.sub(r"[^a-zA-Z0-9_-]", "", (parse_qs(u.query).get("slug") or [""])[0])
            f = LOGS / f"{slug}.log"
            return self.reply(200, "\n".join(f.read_text().splitlines()[-60:]) if f.exists() else "", "text/plain; charset=utf-8")
        if u.path.startswith("/.env") or "/.env" in u.path or u.path.startswith("/.git"):
            return self.reply(404, {"error": "not found"})  # never serve secrets or the repo internals
        return super().do_GET()

    def do_POST(self):
        raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        if urlparse(self.path).path == "/api/transcribe":
            # The record button posts the recording itself (audio/webm, audio/mp4 or audio/wav).
            if len(raw) < 1000:
                return self.reply(400, {"error": "no audio received"})
            LOGS.mkdir(parents=True, exist_ok=True)
            kind = (self.headers.get("Content-Type") or "audio/webm").split(";")[0].split("/")[-1]
            ext = {"webm": "webm", "mp4": "m4a", "x-m4a": "m4a", "wav": "wav", "mpeg": "mp3", "ogg": "ogg"}.get(kind, "webm")
            audio = LOGS / f"spoken-{len(list(LOGS.glob('spoken-*')))+1}.{ext}"
            audio.write_bytes(raw)
            mock = ["--mock"] if parse_qs(urlparse(self.path).query).get("mock") else []
            out = subprocess.run([sys.executable, str(ROOT / "run.py"), "--transcribe", str(audio), *mock],
                                 cwd=ROOT, capture_output=True, text=True, timeout=120)
            try:
                return self.reply(200, json.loads(out.stdout.strip().splitlines()[-1]))
            except (ValueError, IndexError):
                return self.reply(502, {"error": "could not transcribe", "detail": out.stderr[-300:]})
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            return self.reply(400, {"error": "send JSON"})
        path = urlparse(self.path).path
        if path == "/api/run":
            mode = body.get("mode", "draft")
            if mode not in MODES:
                return self.reply(400, {"error": f"mode must be one of {list(MODES)}"})
            if body.get("brief"):
                brief = ROOT / "briefs" / (re.sub(r"[^a-zA-Z0-9_-]", "", body["brief"]) + ".md")
                if not brief.is_file():
                    return self.reply(404, {"error": "no such brief"})
            elif str(body.get("text") or "").strip():
                brief = brief_from_text(str(body["text"]))
            elif body.get("url") or body.get("prompt"):
                brief = brief_from(str(body.get("url") or ""), str(body.get("prompt") or ""))
            else:
                return self.reply(400, {"error": "give a brief, or a url and a prompt"})
            LOGS.mkdir(parents=True, exist_ok=True)
            goal = str(body.get("goal") or "")
            if goal and goal not in AIMS:
                return self.reply(400, {"error": f"goal must be one of {AIMS}"})
            extra = ["--aim", goal] if goal else []
            slug = f"{brief.stem}--{goal}" if goal else brief.stem
            cmd = [sys.executable, str(ROOT / "run.py"), str(brief), *MODES[mode], *extra]
            with open(LOGS / f"{slug}.log", "w") as log:
                subprocess.Popen(cmd, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            return self.reply(200, {"slug": slug, "command": " ".join(["python", "run.py", f"briefs/{brief.name}", *MODES[mode], *extra])})
        if path == "/api/feedback":
            slug, text = re.sub(r"[^a-zA-Z0-9_-]", "", str(body.get("brief", ""))), str(body.get("text", "")).strip()
            if not slug or not text:
                return self.reply(400, {"error": "give a brief and some text"})
            subprocess.run([sys.executable, str(ROOT / "run.py"), "--feedback", slug, text], cwd=ROOT, check=False)
            return self.reply(200, {"ok": True})
        return self.reply(404, {"error": "not found"})


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8036
    print(f"Studio: http://127.0.0.1:{port}/ui/", flush=True)
    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
