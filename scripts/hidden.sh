#!/usr/bin/env bash
# One command for the hidden briefs.
#
#   scripts/hidden.sh path/to/a.md path/to/b.md      # real run, then commit and push
#   scripts/hidden.sh ~/Downloads/hidden/            # a folder of .md briefs works too
#   scripts/hidden.sh --mock path/to/a.md ...        # free 15-second practice; no commit, no push
#
# Steps: copy briefs into briefs/, run them all in parallel (--budget 13),
# check each produced a fresh final.mp4 and traces.json, fill the SUBMISSION.md
# table, then commit and push. Briefs that fail are reported; the ones that
# succeeded are still submitted.

set -uo pipefail

BUDGET_MINUTES=13
# GitHub refuses files over 100 MB. We never shrink a video to fit: an oversized
# final.mp4 stays local, its traces.json is still committed, and SUBMISSION.md
# says to link the video (README: "keep traces.json in the repo and link the video").
GITHUB_MAX_BYTES=$((100 * 1024 * 1024))
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PY="$ROOT/.venv/bin/python"
[ -x "$PY" ] || { echo "No .venv found. Run: python -m venv .venv && .venv/bin/pip install -r requirements.txt"; exit 1; }

IS_MOCK=0
SOURCES=()
for arg in "$@"; do
  case "$arg" in
    --mock) IS_MOCK=1 ;;
    *) SOURCES+=("$arg") ;;
  esac
done
[ ${#SOURCES[@]} -gt 0 ] || { echo "Usage: scripts/hidden.sh [--mock] <brief.md | folder> ..."; exit 1; }

# 1. Gather the briefs and copy them into briefs/.
BRIEF_FILES=()
for src in "${SOURCES[@]}"; do
  if [ -d "$src" ]; then
    for f in "$src"/*.md; do [ -f "$f" ] && BRIEF_FILES+=("$f"); done
  elif [ -f "$src" ]; then
    BRIEF_FILES+=("$src")
  else
    echo "Not found: $src"; exit 1
  fi
done
[ ${#BRIEF_FILES[@]} -gt 0 ] || { echo "No .md briefs found in: ${SOURCES[*]}"; exit 1; }

TARGETS=()
STEMS=()
for f in "${BRIEF_FILES[@]}"; do
  name="$(basename "$f")"
  dest="briefs/$name"
  if [ "$(cd "$(dirname "$f")" && pwd)/$name" != "$ROOT/$dest" ]; then
    cp "$f" "$dest"
  fi
  TARGETS+=("$dest")
  STEMS+=("${name%.md}")
done
echo "Briefs: ${STEMS[*]}"

# 2. Run them all at once. A failed brief must not stop the others being submitted.
MARKER="$(mktemp)"
RUN_ARGS=("${TARGETS[@]}" --budget "$BUDGET_MINUTES")
[ $IS_MOCK -eq 1 ] && RUN_ARGS+=(--mock)
echo "Running: python run.py ${RUN_ARGS[*]}"
"$PY" run.py "${RUN_ARGS[@]}"
RUN_STATUS=$?
[ $RUN_STATUS -eq 0 ] || echo "run.py exited with $RUN_STATUS; checking which briefs finished."

# 3. Check each brief has a final.mp4 and traces.json written during this run.
OUT_DIR="outputs"
[ $IS_MOCK -eq 1 ] && OUT_DIR="outputs/.mock"
OK_STEMS=()
FAILED_STEMS=()
LARGE_STEMS=()
for stem in "${STEMS[@]}"; do
  video="$OUT_DIR/$stem/final.mp4"
  trace="$OUT_DIR/$stem/traces.json"
  if ! { [ -s "$video" ] && [ -s "$trace" ] && [ "$video" -nt "$MARKER" ] && [ "$trace" -nt "$MARKER" ]; }; then
    echo "  MISSING $stem (no fresh $video or $trace)"
    FAILED_STEMS+=("$stem")
    continue
  fi
  size_bytes=$(stat -f %z "$video" 2>/dev/null || stat -c %s "$video")
  if [ "$size_bytes" -gt "$GITHUB_MAX_BYTES" ]; then
    echo "  OK      $stem ($((size_bytes / 1048576)) MB: too big for GitHub, video stays local, trace is committed)"
    LARGE_STEMS+=("$stem")
  else
    echo "  OK      $stem ($((size_bytes / 1048576)) MB)"
  fi
  OK_STEMS+=("$stem")
done
rm -f "$MARKER"
[ ${#OK_STEMS[@]} -gt 0 ] || { echo "No brief produced output. Nothing to submit."; exit 1; }

# 4. Fill the table in SUBMISSION.md (a scratch copy when practising).
SUBMISSION="SUBMISSION.md"
if [ $IS_MOCK -eq 1 ]; then
  SUBMISSION="$(mktemp -t submission).md"
  cp SUBMISSION.md "$SUBMISSION"
fi
"$PY" - "$SUBMISSION" "$OUT_DIR" "${LARGE_STEMS[*]:-}" "${OK_STEMS[@]}" <<'PYEOF'
import re
import sys

path, out_dir, large_arg, *stems = sys.argv[1:]
large = set(large_arg.split())
text = open(path, encoding="utf-8").read()


def video_cell(stem):
    if stem in large:
        return "over 100 MB, not in git: LINK TO BE ADDED"
    return f"`{out_dir}/{stem}/final.mp4`"


header = "| Brief | Final video | Trace |\n|---|---|---|\n"
rows = "".join(f"| {s} | {video_cell(s)} | `{out_dir}/{s}/traces.json` |\n" for s in stems)
table = re.compile(r"\| Brief \| Final video \| Trace \|\n\|---\|---\|---\|\n(?:\|.*\|\n?)*")
if not table.search(text):
    sys.exit(f"Could not find the outputs table in {path}")
text = table.sub(lambda _: header + rows, text, count=1)

run_line = re.compile(r"(- \*\*Hidden brief\(s\) run\*\*:).*")
text = run_line.sub(lambda m: f"{m.group(1)} {', '.join(stems)}", text, count=1)

open(path, "w", encoding="utf-8").write(text)
PYEOF
[ $? -eq 0 ] || { echo "Failed to update $SUBMISSION"; exit 1; }

# 5. Commit and push (skipped when practising).
if [ $IS_MOCK -eq 1 ]; then
  echo
  echo "Practice run: SUBMISSION.md would change like this:"
  diff -u SUBMISSION.md "$SUBMISSION"
  rm -f "$SUBMISSION"
  echo "Practice done. No commit, no push."
else
  FILES=(SUBMISSION.md)
  for stem in "${OK_STEMS[@]}"; do
    FILES+=("briefs/$stem.md" "outputs/$stem/traces.json")
    case " ${LARGE_STEMS[*]:-} " in
      *" $stem "*) git rm --cached --quiet --ignore-unmatch "outputs/$stem/final.mp4" ;;
      *) FILES+=("outputs/$stem/final.mp4") ;;
    esac
  done
  git add -- "${FILES[@]}" || { echo "git add failed"; exit 1; }
  git commit -m "feat: hidden brief outputs (${OK_STEMS[*]})" || { echo "git commit failed"; exit 1; }
  git pull --rebase --autostash || { echo "git pull --rebase failed; resolve, then run: git push"; exit 1; }
  git push || { echo "git push failed; retry: git push"; exit 1; }
  echo "Pushed: ${OK_STEMS[*]}"
fi

if [ ${#LARGE_STEMS[@]} -gt 0 ]; then
  echo "ACTION: upload these videos somewhere (e.g. Google Drive) and replace 'LINK TO BE ADDED' in SUBMISSION.md:"
  for stem in "${LARGE_STEMS[@]}"; do echo "  $OUT_DIR/$stem/final.mp4"; done
fi

if [ ${#FAILED_STEMS[@]} -gt 0 ]; then
  echo "WARNING: these briefs did not finish: ${FAILED_STEMS[*]}"
  exit 2
fi
