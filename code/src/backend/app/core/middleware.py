"""Cross-cutting HTTP concerns: request IDs + structured access log, security headers, rate limits.

Rate limits are in-memory per instance (fixed one-minute windows per client IP). In production put the
same limits at the API gateway or in a shared store so they hold across replicas.
"""
import json
import logging
import threading
import time
import uuid
from collections import defaultdict
from typing import Dict, Optional, Tuple

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.core import metrics
from app.core.config import settings

access_log = logging.getLogger("app.access")

# Swagger UI loads its assets from a CDN, so the strict CSP is skipped on the docs pages only.
_DOCS_PATHS = ("/docs", "/redoc", "/openapi.json")
_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com data:; "
    "img-src 'self' data: blob:; "
    "connect-src 'self' ws: wss:; "
    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
)
_SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), geolocation=(), payment=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}

_AUTH_PATHS = ("/api/auth/login", "/api/auth/register")
_AI_PREFIXES = ("/api/ai/", "/api/agents/run", "/api/rag/query", "/api/fraud/batch",
                "/api/invoices/process", "/api/invoices/samples/", "/api/invoices/batch",
                "/api/vendor/", "/api/ops/jobs")


class RateLimiter:
    def __init__(self) -> None:
        self._hits: Dict[Tuple[str, str, int], int] = defaultdict(int)
        self._lock = threading.Lock()

    def hit(self, bucket: str, client: str, limit: int) -> Optional[int]:
        """Count one request; return seconds to wait if the limit is exceeded, else None."""
        now = time.time()
        window = int(now // 60)
        key = (bucket, client, window)
        with self._lock:
            self._hits[key] += 1
            count = self._hits[key]
            if len(self._hits) > 10_000:  # drop old windows
                for k in [k for k in self._hits if k[2] < window]:
                    del self._hits[k]
        if count > limit:
            return max(1, int(60 - (now % 60)))
        return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


rate_limiter = RateLimiter()


def _bucket(path: str, method: str) -> Optional[Tuple[str, int]]:
    if method != "POST":
        return None
    if path in _AUTH_PATHS:
        return "auth", settings.RATE_LIMIT_AUTH_PER_MIN
    if path.startswith(_AI_PREFIXES) or path.endswith("/investigate"):
        return "ai", settings.RATE_LIMIT_AI_PER_MIN
    return None


def install(app: FastAPI) -> None:
    @app.middleware("http")
    async def request_context(request: Request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex[:16]
        client = request.client.host if request.client else "unknown"
        if settings.TRUST_PROXY_HEADERS and request.headers.get("x-forwarded-for"):
            client = request.headers["x-forwarded-for"].split(",")[-1].strip() or client
        path = request.url.path
        start = time.perf_counter()

        bucket = _bucket(path, request.method) if settings.RATE_LIMIT_ENABLED else None
        retry_after = rate_limiter.hit(bucket[0], client, bucket[1]) if bucket else None
        if retry_after is not None:
            response = JSONResponse(
                status_code=429,
                content={"detail": f"Too many requests. Try again in {retry_after}s."},
                headers={"Retry-After": str(retry_after)},
            )
        else:
            response = await call_next(request)

        response.headers["X-Request-ID"] = request_id
        for name, value in _SECURITY_HEADERS.items():
            response.headers.setdefault(name, value)
        if not path.startswith(_DOCS_PATHS):
            response.headers.setdefault("Content-Security-Policy", _CSP)
        if request.url.scheme == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")

        if path != "/metrics":
            metrics.observe_request(request.method, path, response.status_code, time.perf_counter() - start)

        access_log.info(json.dumps({
            "event": "http_request",
            "request_id": request_id,
            "method": request.method,
            "path": path,
            "status": response.status_code,
            "duration_ms": round((time.perf_counter() - start) * 1000, 1),
            "client": client,
        }))
        return response
