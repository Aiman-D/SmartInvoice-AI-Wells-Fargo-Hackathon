"""Synthetic master data for UC05 SmartInvoice (supplier master, contract, approval matrix,
accounting map, contacts, payment history). Pure Python dicts, deterministic, no I/O.
Every email uses the reserved ``.example`` domain. All data is made up."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any, Optional

CONFIDENCE_THRESHOLD = 0.85

SUPPLIERS = {
    "V-204": {
        "vendor_id": "V-204",
        "name": "XYZ Corp",
        "status": "active",
        "bank_account_masked": "****4821",
        "bank_last_changed": "2025-03-14",
        "payment_method": "BANK_TRANSFER",
        "billing_email": "billing@xyz-corp.example",
    },
    "V-310": {
        "vendor_id": "V-310",
        "name": "Northwind Facilities Ltd",
        "status": "inactive",
        "bank_account_masked": "****9937",
        "bank_last_changed": "2026-10-20",
        "payment_method": "BANK_TRANSFER",
        "billing_email": "ar@northwind.example",
    },
}

CONTRACTS = [
    {
        "contract_id": "CTR-XYZ-2026-01",
        "supplier_id": "V-204",
        "category": "Vault & security asset maintenance",
        "valid_from": "2026-01-01",
        "valid_to": "2026-12-31",
        "payment_terms": "Net 30",
        "payment_days": 30,
        "tax_treatment": "exempt",
        "tax_rate": 0.0,
        "max_per_invoice": 5000.00,
        "unit_price_variance_pct": 0.0,
        "amount_tolerance": 0.01,
        "rate_card": {
            "SD_BOX_MAINT": {"description": "SD box maintenance", "rate": 50.00},
            "LOCK_REPLACE": {"description": "Dual-custody lock replacement", "rate": 120.00},
            "LOCK_INSPECT": {"description": "Dual-custody lock inspection", "rate": 0.00},
        },
        "owner_role": "Contract Manager",
    }
]

# Highest tier last. Each tier covers amounts up to ``max`` (None = no upper bound).
APPROVAL_MATRIX = [
    {"tier": 1, "max": 1000.00, "role": "Facilities Manager", "auto_eligible": True,
     "human_approval": False},
    {"tier": 2, "max": 5000.00, "role": "Regional Operations Director", "auto_eligible": False,
     "human_approval": True},
    {"tier": 3, "max": None, "role": "AP Controller + CFO delegate", "auto_eligible": False,
     "human_approval": True},
]

_DEFAULT_ACCOUNTING = {"accounting_unit": "AU-1000", "gl_account": "640150",
                       "gl_description": "Repairs & Maintenance - Security Assets",
                       "cost_centre": "CC-9000"}
ACCOUNTING = {
    "downtown": {**_DEFAULT_ACCOUNTING, "accounting_unit": "AU-1101", "cost_centre": "CC-4101"},
    "west market": {**_DEFAULT_ACCOUNTING, "accounting_unit": "AU-1102", "cost_centre": "CC-4102"},
    "north park": {**_DEFAULT_ACCOUNTING, "accounting_unit": "AU-1103", "cost_centre": "CC-4103"},
}

CONTACTS = [
    {"role": "AP Processor", "name": "Dana Whitfield", "email": "ap.processing@abc-corp.example"},
    {"role": "AP Controller", "name": "Marcus Lee", "email": "ap.controller@abc-corp.example"},
    {"role": "CFO Delegate", "name": "Priya Raman", "email": "cfo.delegate@abc-corp.example"},
    {"role": "Contract Manager", "name": "Helen Ortiz", "email": "contracts@abc-corp.example"},
    {"role": "Facilities Manager", "name": "Tom Becker", "email": "facilities.manager@abc-corp.example"},
    {"role": "Regional Operations Director", "name": "Alicia Grant",
     "email": "regional.ops@abc-corp.example"},
    {"role": "Facilities Coordinator", "name": "Sam Okafor", "location": "downtown",
     "email": "facilities.downtown@abc-corp.example"},
    {"role": "Facilities Coordinator", "name": "Rita Alvarez", "location": "west market",
     "email": "facilities.westmarket@abc-corp.example"},
    {"role": "Facilities Coordinator", "name": "Ben Carter", "location": "north park",
     "email": "facilities.northpark@abc-corp.example"},
    {"role": "Vendor Billing Contact", "name": "XYZ Corp Billing",
     "email": "billing@xyz-corp.example", "vendor_id": "V-204"},
]

# Prior paid invoices (drive the duplicate scenarios). WO numbers are outside the sample set.
_PAYMENT_HISTORY = [
    {"invoice_number": "INV-77101", "wo_number": "WO-090-A", "vendor_id": "V-204",
     "amount": 300.00, "paid_on": "2026-09-14", "status": "paid"},
    {"invoice_number": "INV-77102", "wo_number": "WO-091-A", "vendor_id": "V-204",
     "amount": 490.00, "paid_on": "2026-09-28", "status": "paid"},
    {"invoice_number": "INV-77103", "wo_number": "WO-092-A", "vendor_id": "V-204",
     "amount": 1240.00, "paid_on": "2026-10-09", "status": "paid"},
    {"invoice_number": "INV-77104", "wo_number": "WO-093-A", "vendor_id": "V-204",
     "amount": 600.00, "paid_on": "2026-10-21", "status": "paid"},
]


def payment_history() -> list[dict]:
    return [dict(h) for h in _PAYMENT_HISTORY]


def parse_date(value: Any) -> Optional[date]:
    """Tolerant date parser: ISO, 'Nov 11, 2026', 'November 11 2026', 11/11/2026."""
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if not value:
        return None
    text = str(value).strip().replace(",", " ")
    text = " ".join(text.split())
    for fmt in ("%Y-%m-%d", "%b %d %Y", "%B %d %Y", "%m/%d/%Y", "%d %b %Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def get_supplier(vendor_id: Optional[str]) -> Optional[dict]:
    if not vendor_id:
        return None
    key = str(vendor_id).strip().upper().replace(" ", "")
    s = SUPPLIERS.get(key)
    return dict(s) if s else None


def find_contract(vendor_id: Optional[str], category: Optional[str] = None,
                  on_date: Any = None) -> Optional[dict]:
    """Contract for the supplier valid on ``on_date`` (any date format). None if not found.
    If ``on_date`` is given and outside every contract's validity, returns None."""
    if not vendor_id:
        return None
    vid = str(vendor_id).strip().upper().replace(" ", "")
    when = parse_date(on_date)
    for c in CONTRACTS:
        if c["supplier_id"] != vid:
            continue
        if category and category.lower() not in c["category"].lower():
            continue
        if when and not (parse_date(c["valid_from"]) <= when <= parse_date(c["valid_to"])):
            continue
        return dict(c)
    return None


def get_rate(contract: Optional[dict], service_code: str) -> Optional[float]:
    if not contract:
        return None
    entry = contract.get("rate_card", {}).get(service_code)
    return None if entry is None else entry["rate"]


def approval_for(amount: float) -> dict:
    amount = float(amount or 0)
    for tier in APPROVAL_MATRIX:
        if tier["max"] is None or amount <= tier["max"]:
            out = dict(tier)
            out["approver"] = contacts_for(tier["role"].split(" + ")[0])[:1]
            return out
    return dict(APPROVAL_MATRIX[-1])


def _loc_key(location: Optional[str]) -> Optional[str]:
    low = (location or "").lower()
    for key in ACCOUNTING:
        if key in low:
            return key
    return None


def accounting_for(location: Optional[str]) -> dict:
    return dict(ACCOUNTING.get(_loc_key(location), _DEFAULT_ACCOUNTING))


def contacts_for(role_or_location: Optional[str]) -> list[dict]:
    q = (role_or_location or "").lower().strip()
    if not q:
        return [dict(c) for c in CONTACTS]
    loc = _loc_key(q)
    out = []
    for c in CONTACTS:
        if c["role"].lower() == q or (loc and c.get("location") == loc):
            out.append(dict(c))
    return out


def responsible_contact(issue_type: str, location: Optional[str] = None) -> dict:
    """Who gets the exception email: {"to": contact, "cc": [contacts]}."""
    it = (issue_type or "").lower()
    coord = (contacts_for(location) or contacts_for("Facilities Coordinator")[:1])[0]
    ap = contacts_for("AP Processor")[0]
    vendor = contacts_for("Vendor Billing Contact")[0]
    if it in ("dispute", "work_not_done", "quantity", "price"):
        return {"to": coord, "cc": [ap, vendor]}
    if it in ("contract", "rate", "terms"):
        return {"to": contacts_for("Contract Manager")[0], "cc": [ap]}
    if it in ("duplicate", "bank", "security", "approval"):
        return {"to": contacts_for("AP Controller")[0], "cc": [ap]}
    return {"to": ap, "cc": [coord]}  # need_review / missing information
