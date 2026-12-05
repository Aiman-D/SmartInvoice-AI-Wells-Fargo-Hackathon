#!/usr/bin/env bash
set -e

echo "Starting Code'IT'On Full-Stack Kit (v5)..."

[ ! -f ".env" ] && [ -f ".env.example" ] && cp .env.example .env

# Activate repo git hooks (strips AI co-author trailers from commit messages)
git config core.hooksPath .githooks 2>/dev/null && chmod +x .githooks/* 2>/dev/null || true

cd code/src/auth
[ -d node_modules ] || npm install
node server.mjs &
AUTH_PID=$!
cd ../../..
export AUTH_SERVICE_URL="http://127.0.0.1:3001"

cd code/src/backend
if [ ! -d ".venv" ]; then
  echo "Creating Python virtualenv..."
  python3 -m venv .venv
fi
source .venv/bin/activate
pip install -q -r requirements.txt
uvicorn app.main:app --reload --port 8000 &
BACK_PID=$!
cd ../../..

cd code/src/frontend
if [ ! -d "node_modules" ]; then
  echo "Installing npm dependencies..."
  npm install
fi
npm run dev &
FRONT_PID=$!
cd ../../..

trap "kill $AUTH_PID $BACK_PID $FRONT_PID 2>/dev/null" EXIT
echo "Backend API: http://localhost:8000/docs"
echo "Frontend UI: http://localhost:5173 (homepage at /)"
wait
