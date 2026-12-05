"""Automation-dial maths: what would happen if auto-pay used a different confidence threshold / amount limit.

A case would be auto-paid at threshold t when it is Authorised, confidence >= t, amount <= auto_limit and no check
other than the extraction-confidence check is FAIL/REVIEW. "Wrongly auto-paid" = would auto-pay but its known
(expected) label is not Authorised. Bench rows (synthetic, labelled) are included when a bench job has run.
"""
from __future__ import annotations

from typing import Any, Optional

from . import jobs
from . import repository as repo

INVOICES_PER_MONTH = 1500
MINUTES_PER_INVOICE = 5
_CONF_CHECK = "completeness.confidence"


def _amount(case: dict) -> float:
    v = ((case.get("invoice") or {}).get("fields", {}).get("total") or {}).get("value")
    return float(v) if isinstance(v, (int, float)) else 0.0


def _wo(case: dict) -> Optional[str]:
    return ((case.get("work_order") or {}).get("fields", {}).get("wo_number") or {}).get("value")


def _clean(case: dict) -> bool:
    return all(c["status"] == "PASS" or c["id"] == _CONF_CHECK for c in case.get("checks") or [])


def _items(expected: dict) -> list[dict]:
    """Normalised records: {label, expected, confidence, amount, clean, source}."""
    items = []
    for c in repo.list_cases():
        wo = _wo(c)
        items.append({"label": c.get("classification"), "expected": (expected.get(wo) or {}).get("expected"),
                      "confidence": float(c.get("confidence") or 0), "amount": _amount(c), "clean": _clean(c),
                      "case": c})
    bench = jobs.latest_bench()
    for r in (bench or {}).get("rows", []):
        if r.get("predicted") is None:
            continue
        auto = r.get("route") == "straight_through"
        items.append({"label": r["predicted"], "expected": r.get("expected"),
                      "confidence": float(r.get("confidence") or 0), "amount": float(r.get("amount") or 0),
                      "clean": False, "bench_auto": auto, "case": None})
    return items


def _would_auto(it: dict, t: float, limit: float) -> bool:
    if it["label"] != "Authorised" or it["confidence"] < t or it["amount"] > limit:
        return False
    # Bench rows carry no check list: they count as auto-payable only if the pipeline itself routed them straight through.
    return it["bench_auto"] if it["case"] is None else it["clean"]


def _wrong(it: dict) -> bool:
    return bool(it["expected"]) and it["expected"] != "Authorised"


def compute(threshold: float = 0.85, auto_limit: float = 1000.0) -> dict:
    from . import agent
    items = _items(agent._expected())
    n = len(items)

    def at(t: float) -> tuple[int, int]:
        auto = [i for i in items if _would_auto(i, t, auto_limit)]
        return len(auto), sum(1 for i in auto if _wrong(i))

    curve = []
    for k in range(50, 100):
        t = k / 100
        a, w = at(t)
        curve.append({"threshold": t, "stp_rate": round(a / n, 4) if n else 0.0,
                      "error_rate": round(w / a, 4) if a else 0.0})
    auto, wrong = at(threshold)
    stp = round(auto / n, 4) if n else 0.0

    cases = [i["case"] for i in items if i["case"]]
    overbilled = 0.0
    dups = 0
    for c in cases:
        checks = c.get("checks") or []
        if c.get("classification") == "Dispute":
            est = ((c.get("work_order") or {}).get("fields", {}).get("authorized_total") or {}).get("value")
            if isinstance(est, (int, float)):
                overbilled += max(0.0, _amount(c) - float(est))
        if any(ch["id"].startswith("duplicate.") and ch["status"] != "PASS" for ch in checks):
            dups += 1
    bench = jobs.latest_bench()
    return {"threshold": threshold, "auto_limit": auto_limit, "cases": n, "stp_rate": stp, "auto_paid": auto,
            "wrongly_auto_paid": wrong,
            "manual_reviews": n - auto,
            "hours_saved_month": hours_saved(stp), "overbilling_caught_usd": round(overbilled, 2),
            "duplicates_blocked": dups, "bench_included": bool(bench), "curve": curve}


def hours_saved(stp_rate: float) -> float:
    return round(INVOICES_PER_MONTH * stp_rate * MINUTES_PER_INVOICE / 60, 1)
