#!/usr/bin/env bash
set -e

echo "1/4 Checking Python syntax..."
python3 -m compileall -q code/src/backend/app code/test

echo "2/4 Running offline pytest suite..."
if [ -f "code/src/backend/.venv/bin/pytest" ]; then
  code/src/backend/.venv/bin/pytest
else
  pytest
fi

echo "3/4 Running Node tests..."
(cd code/src/frontend && { [ -d node_modules ] || npm install --no-audit --no-fund; } && npm test --silent)

echo "4/4 Building frontend production bundle..."
(cd code/src/frontend && npm run build)

echo "ALL CHECKS PASSED!"
