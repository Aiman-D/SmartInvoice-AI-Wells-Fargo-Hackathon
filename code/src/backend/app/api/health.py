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
