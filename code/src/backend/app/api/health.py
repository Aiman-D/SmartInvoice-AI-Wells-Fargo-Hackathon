import time
from fastapi import APIRouter
from app.core.config import settings
from app.models.schemas import HealthResponse
from app.services.store import store

router = APIRouter(tags=["Health"])
START_TIME = time.time()


@router.get("/health", response_model=HealthResponse)
async def health_check():
    return HealthResponse(
        status="ok",
        app_name=settings.APP_NAME,
        environment=settings.ENVIRONMENT,
        uptime_seconds=round(time.time() - START_TIME, 2),
        ai_provider=settings.active_ai_provider,
        mock_mode=settings.MOCK_MODE,
        record_count=len(store.list_items()),
        allow_demo_role_switch=settings.ALLOW_DEMO_ROLE_SWITCH,
        features={
            "auth": settings.ENABLE_AUTH,
            "rbac": settings.ENABLE_RBAC,
            "rag": settings.ENABLE_RAG,
            "live_feed": settings.ENABLE_LIVE_FEED,
            "agents": settings.ENABLE_AGENTS,
            "multimodal": settings.ENABLE_MULTIMODAL,
            "guardrails": settings.ENABLE_GUARDRAILS,
        },
    )


@router.get("/health/ready")
def readiness():
    """Readiness for a load balancer: the database answers. 503 takes the replica out of rotation."""
    from fastapi.responses import JSONResponse

    from app.services import db, pg
    started = time.perf_counter()
    try:
        with db.db_session() as conn:
            conn.execute("SELECT 1").fetchone()
        ok, error = True, None
    except Exception as exc:  # noqa: BLE001 - report, never raise
        ok, error = False, type(exc).__name__
    body = {"ready": ok, "database": db.backend(), "latency_ms": round((time.perf_counter() - started) * 1000, 1),
            "pool": pg.pool_stats(), **({"error": error} if error else {})}
    return JSONResponse(body, status_code=200 if ok else 503)
