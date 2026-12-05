#!/usr/bin/env bash
# Local rehearsal of the organisers' "Submission self-check": a fresh clone of what is COMMITTED,
# Docker build, offline tests, app start on 0.0.0.0, and the submission checklist.
# Usage: ./scripts/selfcheck.sh        (uncommitted changes are not checked, same as the judges)
set -uo pipefail
ROOT="$(git rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
NAME="selfcheck-$$"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker rmi -f "$NAME" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
FAIL=0; WARN=0
step() { printf '\n==> %s\n' "$1"; }
ok()   { printf '    ok: %s\n' "$1"; }
bad()  { printf '    FAIL: %s\n' "$1"; FAIL=$((FAIL + 1)); }
warn() { printf '    WARN: %s\n' "$1"; WARN=$((WARN + 1)); }

[ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no)" ] && echo "Note: you have uncommitted changes; they are NOT part of this check."
git clone -q "$ROOT" "$WORK/repo" && cd "$WORK/repo" || { echo "clone failed"; exit 1; }
echo "Checking $(git branch --show-current) @ $(git log -1 --format='%h %s')"

step "Docker build from a fresh clone"
if docker build -q -t "$NAME" . >/dev/null; then ok "image built"; else bad "docker build failed (is every file the Dockerfile copies committed?)"; fi

step "Python tests with no network"
if docker run --rm --network none "$NAME" pytest -q -p no:warnings; then ok "pytest passed offline"; else bad "pytest failed offline (mock every external call)"; fi

step "Node tests"
if command -v npm >/dev/null; then
  if (cd code/src/frontend && npm ci --no-audit --no-fund --silent >/dev/null 2>&1 && npm test --silent >/dev/null 2>&1); then ok "npm test passed"; else bad "npm test failed (cd code/src/frontend && npm test)"; fi
else warn "npm not installed; skipped"; fi

step "App starts and listens on 0.0.0.0:8000"
docker run -d --name "$NAME" -p 8765:8000 "$NAME" >/dev/null
up=0; for _ in $(seq 1 30); do curl -sf http://localhost:8765/api/health >/dev/null && up=1 && break; sleep 1; done
if [ $up -eq 1 ]; then ok "/api/health responds"; else bad "app did not answer on port 8000 inside the container"; docker logs "$NAME" 2>&1 | tail -15; fi
if curl -sf http://localhost:8765/ | grep -q 'id="root"'; then ok "UI served at /"; else bad "UI not served at /"; fi

step "Submission checklist"
for f in README.md Dockerfile .env.example artifacts/demo/DEMO.md submission.yaml; do
  [ -e "$f" ] && ok "$f present" || warn "$f missing"
done
ls artifacts/arch/ 2>/dev/null | grep -qiE '\.(png|svg)$' && ok "architecture image in artifacts/arch/" || warn "no PNG/SVG in artifacts/arch/"
[ -d code/src ] && [ -d code/test ] && ok "code/src and code/test exist" || bad "code must live in code/src, tests in code/test"
grep -qiE 'PASTE YOUR LINK|\[link\]' artifacts/demo/DEMO.md 2>/dev/null && warn "demo video link not filled in artifacts/demo/DEMO.md"
grep -qE 'youtu|loom\.com' artifacts/demo/DEMO.md 2>/dev/null && ok "demo link looks like YouTube/Loom"
grep -rlI --include='*.md' 'Delete this file' . 2>/dev/null | grep -v node_modules | sed 's/^/    WARN: placeholder still present: /' && WARN=$((WARN + 1))
grep -qE '\[PROJECT NAME\]|\[Teammate|\[Role' README.md && warn "README still has template placeholders"
git ls-files | grep -qE '(^|/)\.env$' && bad ".env is committed: remove it and rotate the keys"
git ls-files -z | xargs -0 grep -lIE '(sk-[A-Za-z0-9_-]{32,}|AIza[0-9A-Za-z_-]{35}|gsk_[A-Za-z0-9]{40,})' 2>/dev/null | sed 's/^/    FAIL: possible API key in /' | grep . && FAIL=$((FAIL + 1))

echo ""
if [ $FAIL -eq 0 ]; then echo "SELF-CHECK PASSED ($WARN warning(s))"; else echo "SELF-CHECK FAILED: $FAIL problem(s), $WARN warning(s)"; exit 1; fi
