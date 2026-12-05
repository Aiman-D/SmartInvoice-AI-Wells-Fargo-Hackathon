from fastapi import APIRouter, Depends
from app.core.security import require_roles_if_rbac
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.services.agent_service import stream_agent_run, execute_hitl_action, list_actions

router = APIRouter(prefix="/agents", tags=["Multi-Agent Workflows & HITL"])


class AgentRunRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=4000)
    domain: str = Field(default="General Intelligence")
    force_mock: bool = False


class AgentApproveRequest(BaseModel):
    action_id: str
    approved: bool = True


@router.post("/run")
async def run_multi_agent(payload: AgentRunRequest):
    return StreamingResponse(
        stream_agent_run(goal=payload.goal, domain=payload.domain, force_mock=payload.force_mock),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/approve")
async def approve_agent_action(payload: AgentApproveRequest, _actor=Depends(require_roles_if_rbac("company", "admin"))):
    actor = (_actor.get("email") or _actor.get("sub") or "anonymous") if isinstance(_actor, dict) else "anonymous"
    return await execute_hitl_action(action_id=payload.action_id, approved=payload.approved, actor=actor)


@router.get("/pending")
async def list_pending_actions():
    return list_actions(status="pending")


@router.get("/history")
async def action_history(_actor=Depends(require_roles_if_rbac("company", "admin"))):
    """Every agent proposal with its decision, decider and timestamp (newest first)."""
    return list_actions()
