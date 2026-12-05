@echo off
echo Starting Code'IT'On Full-Stack Kit (v5)...
if not exist .env (if exist .env.example copy .env.example .env)

start "FastAPI Backend" cmd /k "cd code\src\backend && (if not exist .venv python -m venv .venv) && call .venv\Scripts\activate && pip install -r requirements.txt && uvicorn app.main:app --reload --port 8000"
start "React Frontend" cmd /k "cd code\src\frontend && (if not exist node_modules npm install) && npm run dev"

echo Backend API: http://localhost:8000/docs
echo Frontend UI: http://localhost:5173
