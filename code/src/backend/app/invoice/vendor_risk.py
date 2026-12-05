"""Deterministic, advisory-only vendor risk signals derived from invoice cases."""
from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Optional

from . import reference, repository as repo

ADVISORY_NOTE = "Advisory. Signals never change a decision; the rules do."


def _value(fields: dict, key: str):
    field = fields.get(key)
    return field.get("value") if isinstance(field, dict) else field


def _case_vendor(case: dict) -> Optional[str]:
    invoice = (case.get("invoice") or {}).get("fields") or {}
    work_order = (case.get("work_order") or {}).get("fields") or {}
    value = _value(invoice, "vendor_id") or _value(work_order, "vendor_id")
    return str(value).strip().upper() if value else None


def _date(value) -> Optional[date]:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _checks(case: dict) -> list[dict]:
    return [check for check in case.get("checks", []) if check.get("status") != "PASS"]


def _signal(signal_id: str, label: str, weight: int, hits: int, detail: str,
            case_ids: list[str]) -> dict:
    return {"id": signal_id, "label": label, "weight": weight, "hits": hits,
            "detail": detail, "case_ids": case_ids}


def _summarize_vendor(vendor_id: str, cases: list[dict], today: date) -> dict:
    supplier = reference.get_supplier(vendor_id)
    name = (supplier or {}).get("name") or vendor_id
    # synthetic red-team cases from the Attack it page are not the vendor's real behaviour
    vendor_cases = [case for case in cases if _case_vendor(case) == vendor_id and case.get("source") != "attack"]
    signals = []

    exceptions = [case for case in vendor_cases if case.get("classification") != "Authorised"]
    if exceptions:
        weight = round(20 * len(exceptions) / len(vendor_cases))
        signals.append(_signal("exceptions", "Exception rate", weight, len(exceptions),
                               f"{len(exceptions)} of {len(vendor_cases)} invoices went to exceptions",
                               [case["id"] for case in exceptions]))

    overbilled, overbilling_cases = 0.0, []
    for case in vendor_cases:
        triggered = any(
            check.get("id", "").startswith("quantity.")
            or check.get("id") in ("contract.unit_price", "contract.line_math")
            for check in _checks(case)
        )
        if not triggered:
            continue
        overbilling_cases.append(case)
        combined = ((case.get("counterfactuals") or {}).get("combined") or {})
        current_total = repo._val(case, "total")
        corrected_total = combined.get("total_to")
        if isinstance(current_total, (int, float)) and isinstance(corrected_total, (int, float)):
            overbilled += max(0.0, current_total - corrected_total)
    if overbilling_cases:
        signals.append(_signal(
            "overbilling", "Overbilling indicators", min(30, 10 * len(overbilling_cases)),
            len(overbilling_cases),
            f"{len(overbilling_cases)} invoices have quantity, rate or line-math exceptions; "
            f"estimated overbilling ${overbilled:,.2f}",
            [case["id"] for case in overbilling_cases],
        ))

    duplicate_cases = [
        case for case in vendor_cases
        if any(check.get("id", "").startswith("duplicate.") for check in _checks(case))
    ]
    if duplicate_cases:
        signals.append(_signal("duplicates", "Duplicate indicators", min(30, 15 * len(duplicate_cases)),
                               len(duplicate_cases), f"{len(duplicate_cases)} invoices have duplicate checks "
                               "that did not pass", [case["id"] for case in duplicate_cases]))

    bank_cases = [
        case for case in vendor_cases
        if any(check.get("id") == "security.bank_change" for check in _checks(case))
    ]
    bank_changed = _date((supplier or {}).get("bank_last_changed"))
    recent_bank_change = bool(bank_changed and timedelta(0) <= today - bank_changed <= timedelta(days=90))
    if bank_cases or (recent_bank_change and vendor_cases):
        hits = max(len(bank_cases), 1 if recent_bank_change else 0)
        details = []
        if bank_cases:
            details.append(f"{len(bank_cases)} invoices flagged a bank change")
        if recent_bank_change:
            details.append(f"supplier bank details changed {bank_changed.isoformat()}")
        signals.append(_signal("bank_change", "Bank detail changes", 20, hits, "; ".join(details),
                               [case["id"] for case in bank_cases] or [case["id"] for case in vendor_cases]))

    instruction_cases = [
        case for case in vendor_cases
        if any(check.get("id") in ("security.injection", "security.vendor_message")
               for check in _checks(case))
    ]
    if instruction_cases:
        signals.append(_signal("instructions", "Instruction-like vendor content", 25, len(instruction_cases),
                               f"{len(instruction_cases)} invoices contain instruction-like or pressure text",
                               [case["id"] for case in instruction_cases]))

    lower_bound = today - timedelta(days=29)
    recent_cases = [
        case for case in vendor_cases
        if (created := _date(case.get("created_at"))) and lower_bound <= created <= today
    ]
    history = [row for row in reference.payment_history() if str(row.get("vendor_id", "")).upper() == vendor_id]
    history_dates = [_date(row.get("paid_on")) for row in history]
    history_dates = [day for day in history_dates if day]
    if history_dates:
        first, last = min(history_dates), max(history_dates)
        month_span = (last.year - first.year) * 12 + last.month - first.month + 1
        average_monthly = len(history) / month_span
        if len(recent_cases) > 2 * average_monthly:
            signals.append(_signal("volume_spike", "Invoice volume spike", 10, len(recent_cases),
                                   f"{len(recent_cases)} invoices in the last 30 days; payment history "
                                   f"averages {average_monthly:g} per month",
                                   [case["id"] for case in recent_cases]))

    score = min(100, sum(signal["weight"] for signal in signals))
    level = "high" if score >= 50 else "medium" if score >= 20 else "low"
    return {"vendor_id": vendor_id, "name": name, "cases": len(vendor_cases),
            "score": score, "level": level, "signals": signals}


def list_vendor_risks(cases: Optional[list[dict]] = None, today: Optional[date] = None) -> list[dict]:
    """Return one advisory risk summary for each known or observed vendor."""
    stored_cases = repo.list_cases() if cases is None else cases
    vendors = set(reference.SUPPLIERS)
    vendors.update(vendor_id for case in stored_cases if (vendor_id := _case_vendor(case)))
    summaries = [_summarize_vendor(vendor_id, stored_cases, today or date.today()) for vendor_id in vendors]
    return sorted(summaries, key=lambda row: (-row["score"], row["vendor_id"]))


def get_vendor_risk(vendor_id: str, cases: Optional[list[dict]] = None,
                    today: Optional[date] = None) -> Optional[dict]:
    """Get one vendor summary, or None when neither the master nor cases know the vendor."""
    normalized = str(vendor_id).strip().upper()
    stored_cases = repo.list_cases() if cases is None else cases
    known = normalized in reference.SUPPLIERS or any(_case_vendor(case) == normalized for case in stored_cases)
    if not known:
        return None
    return _summarize_vendor(normalized, stored_cases, today or date.today())


def case_vendor_risk(case: dict, cases: Optional[list[dict]] = None,
                     today: Optional[date] = None) -> Optional[dict]:
    vendor_id = _case_vendor(case)
    if not vendor_id:
        return None
    risk = get_vendor_risk(vendor_id, cases, today)
    if not risk:
        return None
    return {"vendor_id": risk["vendor_id"], "score": risk["score"], "level": risk["level"],
            "top": [signal["label"] for signal in risk["signals"][:3]]}
