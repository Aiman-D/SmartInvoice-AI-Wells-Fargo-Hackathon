import logging
from pathlib import Path
from fastapi import FastAPI, Request, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.config import settings
from app.api import health, items, ai, fraud, invoices, mock_integrations, notifications, ops, mcp
from app.core import middleware

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s %(message)s")
logger = logging.getLogger(__name__)

app = FastAPI(
    title=settings.APP_NAME,
    version="5.0.0",
    description="Code'IT'On Ready FastAPI + SQLite + React SPA + Multi-Agent HITL + RBAC + Guardrails + Local RAG + Ollama/Cloud LLM.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
middleware.install(app)  # request IDs, access log, security headers, rate limits


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "error": "Internal Server Error",
            "path": str(request.url.path),
        },
    )


# Core Routers (Always On)
app.include_router(health.router, prefix="/api")
app.include_router(items.router, prefix="/api")
app.include_router(ai.router, prefix="/api")
app.include_router(fraud.router, prefix="/api")
app.include_router(invoices.router, prefix="/api")
app.include_router(notifications.router, prefix="/api")
app.include_router(mock_integrations.router, prefix="/api")
app.include_router(ops.router, prefix="/api")
app.include_router(mcp.router, prefix="/api")
app.include_router(ops.root_router)  # Prometheus scrape endpoint: GET /metrics
try:  # vendor reply loop is built separately; keep the app booting without it
    from app.api import vendor
    app.include_router(vendor.router, prefix="/api")
except ImportError:
    logger.info("app.api.vendor not available; vendor reply endpoints disabled")

# Optional Modular Routers
if settings.ENABLE_AUTH:
    from app.api import auth
    app.include_router(auth.router, prefix="/api")

if settings.ENABLE_RBAC and settings.ENABLE_AUTH:
    from app.api import admin
    app.include_router(admin.router, prefix="/api")

if settings.ENABLE_RAG:
    from app.api import rag
    app.include_router(rag.router, prefix="/api")

if settings.ENABLE_LIVE_FEED:
    from app.api import ws
    app.include_router(ws.router)

if settings.ENABLE_AGENTS:
    from app.api import agents
    app.include_router(agents.router, prefix="/api")


# Serve built React SPA when STATIC_DIR (or /app/static) is present (single-container Docker mode)
_candidate_static = Path(settings.STATIC_DIR) if settings.STATIC_DIR else Path("/app/static")
if (_candidate_static / "index.html").exists():
    assets_dir = _candidate_static / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    # index.html names the current hashed bundle, so browsers must revalidate it (cheap via ETag) or they keep
    # showing the old UI after a redeploy. Hashed /assets files never change and can be cached normally.
    def _index() -> FileResponse:
        return FileResponse(str(_candidate_static / "index.html"), headers={"Cache-Control": "no-cache"})

    @app.get("/", include_in_schema=False)
    async def serve_spa_root():
        return _index()

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa_fallback(full_path: str):
        if full_path.startswith(("api/", "ws/", "docs", "redoc", "openapi.json")) or full_path == "metrics":
            raise HTTPException(status_code=404, detail="Not found")
        static_root = _candidate_static.resolve()
        target = (static_root / full_path).resolve()
        if target.is_file() and static_root in target.parents:
            return FileResponse(str(target))
        return _index()
else:
    @app.get("/")
    async def root():
        return {
            "message": f"{settings.APP_NAME} is running",
            "version": "5.0.0",
            "docs": "/docs",
            "health": "/api/health",
            "features": {
                "auth": settings.ENABLE_AUTH,
                "rbac": settings.ENABLE_RBAC,
                "rag": settings.ENABLE_RAG,
                "live_feed": settings.ENABLE_LIVE_FEED,
                "agents": settings.ENABLE_AGENTS,
                "multimodal": settings.ENABLE_MULTIMODAL,
                "guardrails": settings.ENABLE_GUARDRAILS,
            },
        }
