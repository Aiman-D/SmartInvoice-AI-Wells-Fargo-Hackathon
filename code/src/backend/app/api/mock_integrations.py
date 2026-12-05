"""Mock enterprise systems for UC05: Corrigo work orders, supplier master, contracts, contacts,
approval matrix, SAP payment requests and a mailbox. All data is synthetic."""
from typing import Any, Dict, Optional, Union

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import BaseModel

from app.core.security import require_roles_if_rbac
from app.invoice import agent, notifications, reference as ref, repository as repo
from app.invoice.documents import extract_work_order, load_document

router = APIRouter(prefix="/mock", tags=["Mock integrations"])

SAP_REQUIRED = ("paymentRequestId", "currency", "invoice", "workOrder", "vendor", "payment")


@router.get("/work-orders/{wo}")
def work_order(wo: str):
    found = agent.sample_work_order(wo)
    if not found:
        raise HTTPException(404, f"Work order {wo} not found")
    doc = load_document(found[1], found[0])
    data = extract_work_order(doc)
    return {"wo": data["wo_number"]["value"], "filename": found[0],
            "fields": {k: v for k, v in data.items() if isinstance(v, dict) and "confidence" in v},
            "line_items": data.get("line_items", [])}


@router.get("/suppliers")
def suppliers():
    return [dict(s) for s in ref.SUPPLIERS.values()]


@router.get("/suppliers/{vendor_id}")
def supplier(vendor_id: str):
    s = ref.get_supplier(vendor_id)
    if not s:
        raise HTTPException(404, "Supplier not found")
    return s


@router.get("/contracts")
def contracts(vendor_id: Optional[str] = None):
    return [c for c in ref.CONTRACTS if not vendor_id or c["supplier_id"] == vendor_id]


@router.get("/contacts")
def contacts(role_or_location: Optional[str] = None):
    return ref.contacts_for(role_or_location)


@router.get("/approval-matrix")
def approval_matrix():
    return ref.APPROVAL_MATRIX


@router.get("/sap/payment-requests")
def sap_list():
    return repo.list_sap_requests()


@router.post("/sap/payment-requests")
def sap_submit(payload: Dict[str, Any], idempotency_key: Optional[str] = Header(default=None)):
    missing = [k for k in SAP_REQUIRED if k not in payload]
    if missing:
        raise HTTPException(422, f"Missing required keys: {', '.join(missing)}")
    rec = repo.add_sap_request((payload.get("validationEvidence") or {}).get("caseId"), payload,
                               idempotency_key or payload.get("idempotencyKey"))
    return {"id": rec["id"], "status": rec["status"]}


@router.get("/mailbox")
def mailbox():
    return repo.list_emails()


class EmailIn(BaseModel):
    to: str = ""
    cc: Union[list[str], str] = []
    bcc: Union[list[str], str] = []
    subject: str
    body: str
    case_id: Optional[str] = None


def _parse_mock_recipients(raw: Union[list[str], str, None], label: str) -> list[str]:
    try:
        return notifications.parse_recipients(raw, strict=True)
    except notifications.NotificationError as exc:
        raise HTTPException(
            422,
            f"Invalid email address in {label} ({exc.message.split(':', 1)[-1].strip()}). "
            "Use commas or semicolons to separate multiple addresses.",
        ) from exc


@router.post("/email/send")
def email_send(mail: EmailIn):
    to_list = _parse_mock_recipients(mail.to, "To / Vendor email")
    cc_list = _parse_mock_recipients(mail.cc, "CC")
    bcc_list = _parse_mock_recipients(mail.bcc, "BCC")
    return repo.add_email(mail.case_id, ", ".join(to_list), cc_list, mail.subject, mail.body, bcc=bcc_list)


class ApprovalIn(BaseModel):
    decision: str
    note: str = ""


@router.post("/approvals/{case_id}/respond")
def approval_respond(case_id: str, body: ApprovalIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    """Mock approver response (what an e-mail/workflow tool would call). Same maker-checker rules as the UI."""
    if body.decision not in ("approve", "reject"):
        raise HTTPException(400, "decision must be approve or reject")
    actor = (user or {}).get("email") or (user or {}).get("sub") or "anonymous"
    try:
        return agent.decide_case(case_id, body.decision, actor, None, body.note)
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)
