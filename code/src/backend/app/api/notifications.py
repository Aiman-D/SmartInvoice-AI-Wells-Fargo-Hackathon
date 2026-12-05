"""Email notification configuration, policy, preview, test/live send, and retry endpoints."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.core.security import require_roles_if_rbac
from app.invoice import notifications, repository as repo

router = APIRouter(prefix="/notifications", tags=["Notifications"])


def _actor(user) -> str:
    return (user or {}).get("email") or (user or {}).get("sub") or "system"


class PolicyUpdateIn(BaseModel):
    enabled: bool
    recipients: list[str] = Field(default_factory=list)


class PreviewIn(BaseModel):
    event_type: str
    case_id: Optional[str] = None
    is_test: bool = False
    to: Optional[list[str]] = None
    subject: Optional[str] = Field(None, max_length=200)
    body: Optional[str] = Field(None, max_length=4000)


class SendIn(BaseModel):
    event_type: str
    case_id: Optional[str] = None
    to: Optional[list[str]] = None
    subject: Optional[str] = Field(None, max_length=200)
    body: Optional[str] = Field(None, max_length=4000)
    preview_confirmed: bool = False


class TestEmailIn(BaseModel):
    event_type: str = "human_review_required"
    case_id: Optional[str] = None
    to: list[str] = Field(default_factory=list)
    subject: Optional[str] = Field(None, max_length=200)
    body: Optional[str] = Field(None, max_length=4000)


@router.get("/config")
def notification_config(user=Depends(require_roles_if_rbac("company", "admin"))):
    return notifications.get_public_config()


@router.put("/policy/{event_type}")
def update_policy(event_type: str, body: PolicyUpdateIn, user=Depends(require_roles_if_rbac("admin"))):
    try:
        return notifications.update_policy(event_type, body.enabled, body.recipients, _actor(user))
    except notifications.NotificationError as exc:
        raise HTTPException(exc.status, exc.message)


@router.get("")
def list_notifications(case_id: Optional[str] = None, status: Optional[str] = None, limit: int = 100,
                       user=Depends(require_roles_if_rbac("user", "company", "admin"))):
    rows = repo.list_notifications(case_id=case_id, status=status, limit=limit)
    role = (user or {}).get("role", "company")
    if role == "user":
        return [{
            "id": r["id"], "case_id": r["case_id"], "event_type": r["event_type"], "reason": r["reason"],
            "delivery_mode": r["delivery_mode"], "is_test": r["is_test"], "provider": r["provider"],
            "status": r["status"], "attempts": r["attempts"], "max_attempts": r["max_attempts"],
            "last_error": r["last_error"], "created_at": r["created_at"], "updated_at": r["updated_at"],
            "sent_at": r["sent_at"], "recipient_count": len(r.get("to") or []),
        } for r in rows]
    return rows


@router.post("/preview")
def preview_notification(body: PreviewIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    try:
        return notifications.preview_notification(
            body.event_type, case_id=body.case_id, is_test=body.is_test,
            to_override=body.to, custom_subject=body.subject, custom_body=body.body,
        )
    except notifications.NotificationError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/test")
def send_test_email(body: TestEmailIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    try:
        allowed = set(notifications.configured_test_recipients())
        targets = notifications.parse_recipients(body.to, strict=True) if body.to else (
            notifications.parse_recipients(notifications.settings.EMAIL_TEST_RECIPIENT)
            or notifications.resolve_recipients(body.event_type, case_id=body.case_id)[0]
        )
        if not targets:
            raise HTTPException(422, "Configure EMAIL_TEST_RECIPIENT or event recipients before sending a test email.")
        if allowed and not set(targets).issubset(allowed):
            raise HTTPException(422, "Test recipient must be one of the configured test or policy recipients.")
        case = repo.get_case(body.case_id) if body.case_id else None
        if body.case_id and not case:
            raise HTTPException(404, f"Case {body.case_id} not found")
        return notifications.dispatch_notification(
            body.event_type,
            case=case,
            case_id=body.case_id,
            to_override=targets,
            custom_subject=body.subject,
            custom_body=body.body,
            is_test=True,
            preview_confirmed=True,
            actor=_actor(user),
            async_dispatch=False,
            sync_mock_mailbox=True,
        )
    except notifications.NotificationError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/send")
def send_live_email(body: SendIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    if not body.preview_confirmed:
        raise HTTPException(400, "Preview confirmation is required before sending a live notification.")
    try:
        pol = notifications.policy_for_event(body.event_type)
        targets = None
        if body.to is not None:
            targets = notifications.parse_recipients(body.to, strict=True)
            if pol["recipients"] and not set(targets).issubset(set(pol["recipients"])):
                raise HTTPException(422, "Live recipients must belong to the configured policy allowlist.")
        case = repo.get_case(body.case_id) if body.case_id else None
        if body.case_id and not case:
            raise HTTPException(404, f"Case {body.case_id} not found")
        return notifications.dispatch_notification(
            body.event_type,
            case=case,
            case_id=body.case_id,
            to_override=targets,
            custom_subject=body.subject,
            custom_body=body.body,
            is_test=False,
            preview_confirmed=True,
            actor=_actor(user),
            async_dispatch=False,
            sync_mock_mailbox=True,
        )
    except notifications.NotificationError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/{notification_id}/retry")
def retry_notification(notification_id: str, user=Depends(require_roles_if_rbac("company", "admin"))):
    try:
        return notifications.retry_notification(notification_id, actor=_actor(user), preview_confirmed=True)
    except notifications.NotificationError as exc:
        raise HTTPException(exc.status, exc.message)
