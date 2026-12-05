from collections import Counter
from typing import Dict, Any
from fastapi import APIRouter, Depends

from app.core.config import settings
from app.core.security import require_roles
from app.services.store import store
from app.services.audit import audit_log
from app.api.auth import list_all_users

router = APIRouter(prefix="/admin", tags=["Admin Console (RBAC Protected)"])


@router.get("/overview")
async def admin_overview(admin: Dict[str, Any] = Depends(require_roles("admin"))):
    """Strictly Admin-only platform telemetry & audit feed (403 for user & company roles)."""
    items = store.list_items()
    users = list_all_users()
    role_counts = Counter(u["role"] for u in users)
    return {
        "authorized_as": admin.get("sub"),
        "role": admin.get("role"),
        "total_users": len(users),
        "users_by_role": {
            "user": role_counts.get("user", 0),
            "company": role_counts.get("company", 0),
            "admin": role_counts.get("admin", 0),
        },
        "total_records": len(items),
        "flagged_records": sum(1 for i in items if i.status == "flagged" or i.priority == "critical"),
        "ai_provider": settings.active_ai_provider,
        "features": {
            "auth": settings.ENABLE_AUTH,
            "rbac": settings.ENABLE_RBAC,
            "rag": settings.ENABLE_RAG,
            "live_feed": settings.ENABLE_LIVE_FEED,
            "agents": settings.ENABLE_AGENTS,
            "multimodal": settings.ENABLE_MULTIMODAL,
            "guardrails": settings.ENABLE_GUARDRAILS,
        },
        "audit_events": audit_log.list_events(25),
    }


@router.get("/company-check")
async def company_or_admin_check(actor: Dict[str, Any] = Depends(require_roles("company", "admin"))):
    """Accessible to Company and Admin roles; returns 403 Forbidden for User role."""
    return {
        "ok": True,
        "message": f"Access granted to {actor.get('sub')} (role: {actor.get('role')})",
        "scope": "company_and_admin",
    }
