"""UC05 SmartInvoice API: process invoices, review queue, decisions, batch evaluation, dashboard."""
import asyncio
import io
from typing import Literal, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.security import get_optional_user, require_roles_if_rbac
from app.invoice import agent, attack, costs, learning, notifications, repository as repo, review_agent, spend, vendor_risk
from app.invoice.documents import render_page_png

router = APIRouter(prefix="/invoices", tags=["SmartInvoice"])

MAX_UPLOAD = 10 * 1024 * 1024
_PNG_CACHE: dict = {}
_MAGIC = (b"%PDF", b"\x89PNG", b"\xff\xd8\xff")


async def _read_upload(f: UploadFile, label: str) -> bytes:
    data = await f.read(MAX_UPLOAD + 1)
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, f"{label} is larger than 10 MB")
    if not data.startswith(_MAGIC):
        raise HTTPException(415, f"{label} must be a PDF, PNG or JPEG file")
    return data


def _who(user) -> str:
    return (user or {}).get("sub") or (user or {}).get("email") or "system"


def _base(request: Request) -> str:
    return str(request.base_url).rstrip("/")


class AttackIn(BaseModel):
    kind: Literal["notes", "vendor_message", "invoice_line"]
    text: str = Field(min_length=1, max_length=1500)
    use_ai: bool = False


@router.get("/attack/presets")
def attack_presets():
    return attack.PRESETS


@router.post("/attack")
async def run_invoice_attack(body: AttackIn, request: Request, user=Depends(get_optional_user)):
    if not body.text.strip():
        raise HTTPException(422, "text must not be blank")
    return await attack.run_attack(body.kind, body.text, body.use_ai, _who(user), _base(request))


@router.get("/samples")
def samples():
    return agent.list_samples()


@router.post("/samples/{wo}/process")
async def process_sample(wo: str, request: Request, use_ai: bool = True, user=Depends(get_optional_user)):
    pair = agent.sample_pair(wo)
    if not pair:
        raise HTTPException(404, f"Sample {wo} not found (is the organiser data.zip available?)")
    inv_name, inv_b, wo_name, wo_b = pair
    try:
        return await agent.process_case(inv_b, inv_name, wo_b, wo_name, use_ai=use_ai, actor="demo",
                                        prepared_by=_who(user), base_url=_base(request))
    except Exception as exc:  # noqa: BLE001
        notifications.notify_processing_failed(wo, notifications.sanitize_error(exc), actor=_who(user),
                                               source="sample_process")
        raise HTTPException(500, "Invoice processing failed; an operations notification was recorded.") from exc


def _existing(data: bytes) -> dict:
    """Live cases that already hold this exact invoice file, so the UI can open one instead of re-running."""
    sha = repo.sha256_hex(data)
    found = [c for c in (repo.get_case(i) for i in repo.find_hash_duplicates(sha)) if c]
    return {"sha256": sha, "cases": [{"id": c["id"], "classification": c.get("classification"), "status": c.get("status"),
                                      "created_at": c.get("created_at"),
                                      "total": ((c.get("invoice") or {}).get("fields") or {}).get("total", {}).get("value")}
                                     for c in found]}


@router.get("/samples/{wo}/existing")
def sample_existing(wo: str):
    pair = agent.sample_pair(wo)
    if not pair:
        raise HTTPException(404, f"Sample {wo} not found")
    return _existing(pair[1])


@router.post("/existing")
async def upload_existing(invoice: UploadFile = File(...)):
    return _existing(await _read_upload(invoice, "Invoice"))


@router.post("/process")
async def process_upload(request: Request, invoice: UploadFile = File(...),
                         work_order: Optional[UploadFile] = File(None), use_ai: bool = Form(True),
                         user=Depends(get_optional_user)):
    inv_b = await _read_upload(invoice, "Invoice")
    wo_b = await _read_upload(work_order, "Work order") if work_order is not None and work_order.filename else None
    try:
        return await agent.process_case(inv_b, invoice.filename or "invoice.pdf", wo_b,
                                        (work_order.filename if wo_b else None), use_ai=use_ai, actor="upload",
                                        prepared_by=_who(user), base_url=_base(request))
    except Exception as exc:  # noqa: BLE001
        notifications.notify_processing_failed(invoice.filename or "upload", notifications.sanitize_error(exc),
                                               actor=_who(user), source="upload_process")
        raise HTTPException(500, "Invoice processing failed; an operations notification was recorded.") from exc


@router.post("/batch")
async def batch(use_ai: bool = False):
    result = await agent.run_batch(use_ai=use_ai)
    if not result["rows"]:
        raise HTTPException(404, "No sample pairs available (organiser data.zip not found)")
    return {"rows": result["rows"], "metrics": result["metrics"], "outcome_url": "/api/invoices/outcome.xlsx"}


@router.post("/reset")
def reset_cases(user=Depends(require_roles_if_rbac("user", "company", "admin"))):
    """Reset demo: any signed-in role can clear all cases. The audit log is kept and records who cleared what."""
    n = repo.clear_cases()
    actor = (user.get("email") if isinstance(user, dict) else None) or "admin"
    repo.audit_append(None, actor, "cases_cleared", {"cases": n})
    return {"cleared": n}


class LearningSettingsIn(BaseModel):
    enabled: Optional[bool] = None
    scope: Optional[Literal["same_vendor", "all_vendors"]] = None


def _actor(user) -> str:
    return (user.get("email") if isinstance(user, dict) else None) or "admin"


@router.get("/learning")
def learning_summary(user=Depends(require_roles_if_rbac("company", "admin"))):
    """Approver learning: the scope an admin chose and the lessons taken from past decisions."""
    return learning.summary()


@router.put("/learning/settings")
def set_learning(body: LearningSettingsIn, user=Depends(require_roles_if_rbac("admin"))):
    """Admin only: turn learning on or off, and apply lessons to the same vendor or to all vendors."""
    return learning.configure(_actor(user), on=body.enabled, new_scope=body.scope)


@router.delete("/learning/lessons/{lesson_id}")
def retire_lesson(lesson_id: int, user=Depends(require_roles_if_rbac("admin"))):
    """Admin only: stop using one lesson. It stays listed as retired."""
    if not repo.retire_lesson(lesson_id):
        raise HTTPException(404, "Lesson not found or already retired")
    repo.audit_append(None, _actor(user), "lesson_retired", {"lesson_id": lesson_id})
    return {"retired": lesson_id}


@router.get("/graph")
def pipeline_graph():
    """The agent pipeline as a LangGraph graph (Mermaid), drawn from the compiled graph the agent runs."""
    return {"mermaid": agent.pipeline_mermaid(), "parallel": ["match_lines", "analyse_notes", "screen_text"],
            "conditional": {"extract_invoice": ["vision_assist", "work_order"],
                            "analyse_notes": ["reconcile_notes", "notes_ready"]}}


@router.get("/guardrails")
def guardrails_status():
    """NeMo Guardrails engine, rails and how many model inputs/answers were checked and blocked."""
    from app.services import nemo_rails
    return nemo_rails.status()


@router.get("/outcome.xlsx")
async def outcome_xlsx():
    """The filled organiser outcome.xlsx, built fresh from the cases processed so far (one row per work order).
    It never processes anything itself: one processed invoice gives one row, none gives just the header."""
    data = agent.outcome_xlsx_from_cases()
    return StreamingResponse(io.BytesIO(data), media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": 'attachment; filename="outcome.xlsx"'})


@router.get("/cases")
def cases(status: Optional[str] = None):
    return repo.list_cases(status)


@router.get("/vendors/risk")
def vendor_risks():
    return {"vendors": vendor_risk.list_vendor_risks(), "note": vendor_risk.ADVISORY_NOTE}


@router.get("/vendors/spend")
def vendor_spend():
    """Total vendor spending and the per-vendor split, from the analysed invoices."""
    return spend.vendor_spend()


@router.get("/vendors/{vendor_id}/risk")
def vendor_risk_detail(vendor_id: str):
    risk = vendor_risk.get_vendor_risk(vendor_id)
    if risk is None:
        raise HTTPException(404, "Vendor not found")
    return risk


@router.get("/cases/{case_id}")
def case(case_id: str):
    found = repo.get_case(case_id)
    if not found:
        raise HTTPException(404, "Case not found")
    found["vendor_risk"] = vendor_risk.case_vendor_risk(found)
    found["notifications"] = repo.list_notifications(case_id=case_id)
    return found


@router.get("/cases/{case_id}/documents/{doc}/page/{n}.png")
async def page_png(case_id: str, doc: str, n: int):
    if doc not in ("invoice", "work_order"):
        raise HTTPException(404, "Unknown document")
    key = (case_id, doc, n)
    if key not in _PNG_CACHE:
        stored = repo.get_document(case_id, doc)
        if not stored:
            raise HTTPException(404, "Document not found")
        try:
            _PNG_CACHE[key] = await asyncio.to_thread(render_page_png, stored[1], stored[0], n)
        except Exception as exc:  # noqa: BLE001
            raise HTTPException(404, f"Cannot render page {n}") from exc
    return Response(_PNG_CACHE[key], media_type="image/png", headers={"Cache-Control": "private, max-age=300"})


class DecisionIn(BaseModel):
    action: str
    classification: Optional[str] = None
    note: str = ""


class SendDraftIn(BaseModel):
    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=4000)
    is_test: bool = False
    preview_confirmed: bool = True


@router.post("/cases/{case_id}/decision")
def decision(case_id: str, body: DecisionIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    actor = (user or {}).get("email") or (user or {}).get("sub") or "anonymous"
    try:
        return agent.decide_case(case_id, body.action, actor, body.classification, body.note)
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/cases/{case_id}/send-draft")
def send_draft(case_id: str, body: SendDraftIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    actor = (user or {}).get("email") or (user or {}).get("sub") or "anonymous"
    try:
        return agent.send_draft(case_id, actor, body.subject, body.body,
                                is_test=body.is_test, preview_confirmed=body.preview_confirmed)
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/cases/{case_id}/ask-vendor")
def ask_vendor(case_id: str, request: Request, user=Depends(require_roles_if_rbac("company", "admin"))):
    """Email the vendor one plain question per open check, with a single-use reply link. Nothing is paid."""
    try:
        return agent.ask_vendor(case_id, _who(user), _base(request))
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/cases/{case_id}/investigate")
async def investigate(case_id: str, use_ai: bool = True, user=Depends(require_roles_if_rbac("company", "admin"))):
    """Run the review agent on a case. It only recommends; nothing is approved, paid or changed."""
    actor = (user or {}).get("email") or (user or {}).get("sub") or "anonymous"
    result = await review_agent.investigate_case(case_id, actor, use_ai)
    if result is None:
        raise HTTPException(404, "Case not found")
    return result


@router.get("/dashboard")
def dashboard():
    return agent.dashboard()


@router.get("/cost")
def invoice_cost():
    return {**costs.aggregate(repo.list_cases()), "ai_provider": settings.active_ai_provider}


@router.get("/tokens")
def token_usage(job_id: Optional[str] = None):
    """Model input/output tokens per model, per document and per work order + invoice; optionally one batch job."""
    return {**costs.token_usage(repo.list_cases(), job_id=job_id), "ai_provider": settings.active_ai_provider}


@router.post("/cases/{case_id}/resubmit-sap")
def resubmit_sap(case_id: str, user=Depends(require_roles_if_rbac("admin"))):
    """Demo of idempotent SAP intake: replay the submission; SAP answers DUPLICATE_IGNORED."""
    actor = (user or {}).get("sub") or "anonymous"
    try:
        return agent.resubmit_sap(case_id, actor)
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)


@router.get("/audit")
def audit(case_id: Optional[str] = None, limit: int = 100, user=Depends(require_roles_if_rbac("company", "admin"))):
    return repo.list_audit(case_id, limit)


@router.get("/audit/page")
def audit_page(page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=200), case_id: Optional[str] = None,
               user=Depends(require_roles_if_rbac("company", "admin"))):
    """One page of the audit ledger, newest first, with the total so the UI can page through all of it."""
    total = repo.count_audit(case_id)
    pages = max(1, -(-total // page_size))
    page = min(page, pages)
    return {"entries": repo.list_audit(case_id, page_size, (page - 1) * page_size), "total": total,
            "page": page, "page_size": page_size, "pages": pages}


@router.get("/audit/verify")
def audit_verify(user=Depends(require_roles_if_rbac("company", "admin"))):
    return repo.verify_audit()
