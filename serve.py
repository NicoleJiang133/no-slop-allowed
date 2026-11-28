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
        if u.path == "/api/log":
            slug = re.sub(r"[^a-zA-Z0-9_-]", "", (parse_qs(u.query).get("slug") or [""])[0])
            f = LOGS / f"{slug}.log"
            return self.reply(200, "\n".join(f.read_text().splitlines()[-60:]) if f.exists() else "", "text/plain; charset=utf-8")
        if u.path.startswith("/.env") or "/.env" in u.path or u.path.startswith("/.git"):
            return self.reply(404, {"error": "not found"})  # never serve secrets or the repo internals
        return super().do_GET()

    def do_POST(self):
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        except ValueError:
            return self.reply(400, {"error": "send JSON"})
        path = urlparse(self.path).path
        if path == "/api/run":
            mode = body.get("mode", "plan")
            if mode not in MODES:
                return self.reply(400, {"error": f"mode must be one of {list(MODES)}"})
            if body.get("brief"):
                brief = ROOT / "briefs" / (re.sub(r"[^a-zA-Z0-9_-]", "", body["brief"]) + ".md")
                if not brief.is_file():
                    return self.reply(404, {"error": "no such brief"})
            elif body.get("url") or body.get("prompt"):
                brief = brief_from(str(body.get("url") or ""), str(body.get("prompt") or ""))
            else:
                return self.reply(400, {"error": "give a brief, or a url and a prompt"})
            LOGS.mkdir(parents=True, exist_ok=True)
            cmd = [sys.executable, str(ROOT / "run.py"), str(brief), *MODES[mode]]
            with open(LOGS / f"{brief.stem}.log", "w") as log:
                subprocess.Popen(cmd, cwd=ROOT, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            return self.reply(200, {"slug": brief.stem, "command": " ".join(["python", "run.py", f"briefs/{brief.name}", *MODES[mode]])})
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
