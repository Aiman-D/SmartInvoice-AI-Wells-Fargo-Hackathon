"""Build the SAP payment request (organiser template keys plus audit extras)."""
from __future__ import annotations

import re
from datetime import timedelta
from typing import Optional

from . import reference as ref
from .rules import RULE_VERSION, num, val


def _request_id(case_id: str) -> str:
    digits = re.sub(r"\D", "", str(case_id or ""))
    return f"PR-{100000 + int(digits or 0)}"


_PHONE = re.compile(r"\+?\d[\d\s().-]{7,}\d")


def redact_contact(text):
    """Payloads leave the bank's boundary: drop phone numbers copied from document free text."""
    return _PHONE.sub("[redacted phone]", text) if isinstance(text, str) else text


def build_payment_request(wo: dict, inv: dict, ctx_lookup: Optional[dict], checks: list,
                          case_id: str, classification) -> dict:
    ctx_lookup = ctx_lookup or {}
    total = round(num(inv.get("total")), 2)
    vendor_id = val(inv.get("vendor_id")) or val(wo.get("vendor_id"))
    contract = ctx_lookup.get("contract") or ref.find_contract(vendor_id, on_date=val(inv.get("invoice_date")))
    location = val(wo.get("location")) or val(inv.get("location"))
    accounting = ctx_lookup.get("accounting") or ref.accounting_for(location)
    approval = ctx_lookup.get("approval") or ref.approval_for(total)
    supplier = ctx_lookup.get("supplier") or ref.get_supplier(vendor_id) or {}
    inv_date = ref.parse_date(val(inv.get("invoice_date")))
    days = (contract or {}).get("payment_days", 30)
    due = (inv_date + timedelta(days=days)).isoformat() if inv_date else None
    cls = classification if isinstance(classification, dict) else {"classification": classification}
    approver = (approval.get("approver") or [{}])[0]
    attachments = [a for a in (inv.get("attachments") or [])]
    ft = val(inv.get("field_ticket")) or val(wo.get("field_ticket"))
    if ft and ft not in attachments:
        attachments.append(ft)
    return {
        "paymentRequestId": _request_id(case_id),
        "currency": val(inv.get("currency")) or "USD",
        "invoice": {
            "invoiceNumber": val(inv.get("invoice_number")),
            "invoiceDate": inv_date.isoformat() if inv_date else val(inv.get("invoice_date")),
            "amount": total,
            "tax": round(num(inv.get("tax")), 2),
        },
        "workOrder": {"workOrderNumber": val(wo.get("wo_number")),
                      "description": redact_contact(val(wo.get("description")))},
        "vendor": {"vendorId": vendor_id,
                   "vendorName": supplier.get("name") or val(inv.get("supplier_name"))},
        "payment": {"paymentMethod": supplier.get("payment_method", "BANK_TRANSFER"),
                    "paymentAmount": total,
                    "paymentTerms": val(inv.get("payment_terms")) or (contract or {}).get("payment_terms"),
                    "dueDate": due},
        "accounting": {"accountingUnit": accounting.get("accounting_unit"),
                       "glAccount": accounting.get("gl_account"),
                       "costCenter": accounting.get("cost_centre")},
        "contractReference": (contract or {}).get("contract_id"),
        "approver": {"role": approval.get("role"), "name": approver.get("name"),
                     "email": approver.get("email"), "humanApprovalRequired": bool(approval.get("human_approval"))},
        "attachments": attachments,
        "validationEvidence": {
            "caseId": case_id,
            "classification": cls.get("classification"),
            "confidence": cls.get("confidence"),
            "checksPassed": sum(1 for c in checks if c["status"] == "PASS"),
            "checksTotal": len(checks),
            "ruleVersion": RULE_VERSION,
        },
    }
