#!/bin/sh
# Container entry point: BetterAuth on loopback (restarted if it exits) and the public app on :8000.
export AUTH_SERVICE_URL="${AUTH_SERVICE_URL:-http://127.0.0.1:3001}"
export AUTH_DB_PATH="${AUTH_DB_PATH:-/app/data/auth.db}"
(while true; do node /app/code/src/auth/server.mjs; sleep 1; done) &
exec uvicorn app.main:app --host 0.0.0.0 --port 8000
