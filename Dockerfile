# ==============================================================================
# Multi-Stage Production Dockerfile for Code"IT"On (Single-Container Full Stack)
# Stage 1 builds React 18 (Vite + Tailwind) SPA on Node 22.
# Stage 2 runs Python 3.12 FastAPI + SQLite + pytest, serving both /api/* and SPA on 0.0.0.0:8000.
# ==============================================================================

FROM node:22-alpine AS frontend-builder
WORKDIR /build/frontend
COPY code/src/frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY code/src/frontend/ ./
ENV VITE_API_URL=""
RUN npm run build

FROM python:3.12-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENVIRONMENT=production \
    PYTHONPATH=/app/code/src/backend \
    STATIC_DIR=/app/static \
    SQLITE_DB_PATH=/app/data/app.db

# OCR engine for scanned invoices (pytesseract calls the tesseract binary)
RUN apt-get update \
    && apt-get install -y --no-install-recommends tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

COPY code/src/backend/requirements.txt ./code/src/backend/requirements.txt
RUN pip install --no-cache-dir -r code/src/backend/requirements.txt

COPY pyproject.toml ./pyproject.toml
COPY code/src/backend ./code/src/backend
COPY code/test ./code/test
COPY scripts/run_holdout.py ./scripts/run_holdout.py
COPY artifacts/holdout ./artifacts/holdout
COPY docs ./docs
COPY --from=frontend-builder /build/frontend/dist ./static

# Run as an unprivileged user; only the SQLite data directory is writable
RUN useradd --system --uid 10001 --no-create-home app \
    && mkdir -p /app/data && chown -R app:app /app/data
USER app

EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=3)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
