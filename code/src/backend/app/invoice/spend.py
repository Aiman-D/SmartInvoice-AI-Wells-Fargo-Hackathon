"""Vendor spending from analysed invoices: the total billed across all vendors and the split per vendor.

Amounts are the invoice totals read from the documents, stored per case in ``invoice_cases`` (amount,
vendor_id, vendor_name, source). Each total is also split by where the money stands now. Red-team cases
from the Attack it page are synthetic test invoices, so they are left out.
"""
from __future__ import annotations

from . import repository as repo

CURRENCY = "USD"
NOTE = ("Invoice totals read from the analysed documents. Paid means submitted to SAP or approved; held means "
        "in the exception queue. Attack it test cases are excluded.")

_BUCKETS = {
    "submitted_to_sap": "paid",
    "approved": "paid",
    "pending_approval": "awaiting_approval",
    "rejected": "rejected",
}
_FIELDS = ("billed", "paid", "awaiting_approval", "held", "rejected")


def _blank() -> dict:
    return {"invoices": 0, "missing_amount": 0, **{f: 0.0 for f in _FIELDS}}


def _add(acc: dict, amount, status: str) -> None:
    acc["invoices"] += 1
    if amount is None:
        acc["missing_amount"] += 1
        return
    acc["billed"] += amount
    acc[_BUCKETS.get(status, "held")] += amount


def _rounded(acc: dict) -> dict:
    return {**acc, **{f: round(acc[f], 2) for f in _FIELDS}}


def vendor_spend() -> dict:
    total = _blank()
    vendors: dict[str, dict] = {}
    for row in repo.spend_rows():
        if row["source"] == "attack":
            continue
        key = row["vendor_id"] or (row["vendor_name"] or "").upper() or "UNKNOWN"
        v = vendors.setdefault(key, {"vendor_id": row["vendor_id"], "name": row["vendor_name"] or row["vendor_id"]
                                     or "Unknown vendor", "last_case_id": None, **_blank()})
        if row["vendor_name"] and not v["name"]:
            v["name"] = row["vendor_name"]
        v["last_case_id"] = row["id"]  # rows come in case-id order, so this ends on the newest
        _add(v, row["amount"], row["status"])
        _add(total, row["amount"], row["status"])

    out = []
    for v in vendors.values():
        v = _rounded(v)
        v["share"] = round(v["billed"] / total["billed"], 4) if total["billed"] else 0.0
        out.append(v)
    out.sort(key=lambda v: (-v["billed"], v["name"]))
    return {"currency": CURRENCY, "total": {**_rounded(total), "vendors": len(out)}, "vendors": out, "note": NOTE}
