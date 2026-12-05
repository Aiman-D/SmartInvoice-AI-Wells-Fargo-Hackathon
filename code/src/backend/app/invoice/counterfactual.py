"""Deterministic invoice edits that show what could resolve a case."""
from __future__ import annotations

import copy
from typing import Any

from . import policy, reference as ref
from .rules import (
    classify, completed_units, decide, fmt_q, money, num, run_checks, val, _qty_by_code,
)


_RATE_CHECKS = {
    "SD_BOX_MAINT": "contract.unit_price",
    "LOCK_REPLACE": "contract.unit_price",
    "LOCK_INSPECT": "contract.unit_price",
}


def _set_value(field: Any, value: Any) -> Any:
    if isinstance(field, dict) and "value" in field:
        field["value"] = value
        return field
    return value


def _clauses(check_id: str) -> list[str]:
    return [cid for cid in policy.CHECK_CLAUSES.get(check_id, []) if cid in policy.BY_ID]


def _checks(wo: dict, inv: dict, notes: dict, ctx: dict) -> tuple[list[dict], dict, dict]:
    checks = run_checks(wo, inv, notes, ctx)
    cls = classify(wo, inv, notes, checks)
    decision = decide(cls, checks, num(inv.get("total")))
    return checks, cls, decision


def _retotal(inv: dict) -> None:
    subtotal = sum(num(line.get("amount")) for line in inv.get("line_items") or [])
    inv["subtotal"] = _set_value(inv.get("subtotal"), subtotal)
    inv["total"] = _set_value(inv.get("total"), subtotal)


def _reprice(line: dict) -> None:
    line["amount"] = _set_value(line.get("amount"), num(line.get("qty")) * num(line.get("unit_rate")))


def _apply(inv: dict, action: dict) -> None:
    items = inv.get("line_items") or []
    kind = action["kind"]
    if kind == "qty":
        remaining = action["from"] - action["to"]
        for line in reversed(items):
            if line.get("service_code") != action["code"] or remaining <= 0:
                continue
            old_qty = num(line.get("qty"))
            reduction = min(old_qty, remaining)
            line["qty"] = _set_value(line.get("qty"), old_qty - reduction)
            remaining -= reduction
            _reprice(line)
    elif kind == "rate":
        line = items[action["index"]]
        line["unit_rate"] = _set_value(line.get("unit_rate"), action["to"])
        _reprice(line)
    elif kind == "other":
        inv["line_items"] = [line for line in items if line.get("service_code") != "OTHER"]
    _retotal(inv)  # "total" needs only this; it uses the current lines so combined fixes add up


def what_would_pass(wo: dict, inv: dict, rules_notes: dict, ctx: dict,
                    cls: dict, decision: dict) -> dict | None:
    """Return isolated and combined invoice edits; never mutate source documents."""
    try:
        if not inv or (cls.get("classification") == "Authorised"
                       and decision.get("route") == "straight_through"):
            return None

        original_total = num(inv.get("total"))
        original_items = inv.get("line_items") or []
        actions: list[dict] = []

        requested = {
            "SD_BOX_MAINT": _qty_by_code(wo.get("line_items"), "SD_BOX_MAINT"),
            "LOCK_REPLACE": _qty_by_code(wo.get("line_items"), "LOCK_REPLACE"),
            "LOCK_INSPECT": _qty_by_code(wo.get("line_items"), "LOCK_INSPECT"),
        }
        for code, key in (("SD_BOX_MAINT", "sd_box"), ("LOCK_REPLACE", "lock"),
                          ("LOCK_INSPECT", "lock")):
            billed = _qty_by_code(original_items, code)
            completed, action = completed_units(rules_notes, key)
            if code == "LOCK_INSPECT" and action == "inspected":
                completed = int((rules_notes.get("lock") or {}).get("qty") or 0)
            billable = min(requested[code], completed)
            if billed > billable:
                label = ("safe-deposit boxes" if code == "SD_BOX_MAINT"
                         else "lock inspections" if code == "LOCK_INSPECT" else "lock replacements")
                actions.append({
                    "id": f"qty:{code}",
                    "label": f"Bill {fmt_q(billable)} {label} instead of {fmt_q(billed)} "
                             f"(the completed count).",
                    "from": billed, "to": billable, "code": code, "kind": "qty",
                    "clauses": _clauses("quantity.sd_box" if code == "SD_BOX_MAINT" else "quantity.lock"),
                })

        contract = ref.find_contract(val(wo.get("vendor_id")), on_date=val(inv.get("invoice_date")))
        for index, line in enumerate(original_items):
            code = line.get("service_code")
            rate = ref.get_rate(contract, code) if code in _RATE_CHECKS else None
            billed_rate = num(line.get("unit_rate"))
            if rate is not None and abs(billed_rate - rate) > 0.01:
                label = val(line.get("item")) or code.replace("_", " ").lower()
                actions.append({
                    "id": f"rate:{code}" if sum(x.get("service_code") == code for x in original_items) == 1
                         else f"rate:{code}:{index + 1}",
                    "label": f"Charge {money(rate)} per {label} instead of {money(billed_rate)}.",
                    "from": billed_rate, "to": rate, "index": index, "kind": "rate",
                    "clauses": _clauses(_RATE_CHECKS[code]),
                })

        other = [line for line in original_items if line.get("service_code") == "OTHER"]
        if other:
            count = len(other)
            amount = sum(num(line.get("amount")) for line in other)
            actions.append({
                "id": "remove:OTHER",
                "label": f"Remove {count} unrequested {'service line' if count == 1 else 'service lines'} "
                         f"worth {money(amount)}.",
                "from": count, "to": 0, "kind": "other", "clauses": _clauses("quantity.scope"),
            })

        line_sum = sum(num(line.get("amount")) for line in original_items)
        if abs(original_total - line_sum) > 0.01:
            actions.append({
                "id": "total:line_items",
                "label": f"Set the invoice total to the line-item sum of {money(line_sum)}.",
                "from": original_total, "to": line_sum, "kind": "total",
                "clauses": _clauses("contract.line_math"),
            })

        fixes = []
        for action in actions:
            changed = copy.deepcopy(inv)
            _apply(changed, action)
            checks, fixed_cls, fixed_decision = _checks(wo, changed, rules_notes, ctx or {})
            fixes.append({
                "id": action["id"], "label": action["label"],
                "from": action["from"], "to": action["to"],
                "amount_delta": round(num(changed.get("total")) - original_total, 2),
                "clauses": action["clauses"],
                "classification": fixed_cls["classification"], "route": fixed_decision["route"],
                "still_failing": [check["id"] for check in checks if check["status"] != "PASS"],
            })

        combined_inv = copy.deepcopy(inv)
        for action in actions:
            _apply(combined_inv, action)
        combined_checks, combined_cls, combined_decision = _checks(wo, combined_inv, rules_notes, ctx or {})
        failing = [check for check in combined_checks if check["status"] != "PASS"]
        if not actions and not failing:
            return None

        return {
            "current": {
                "classification": cls.get("classification", ""),
                "route": decision.get("route", ""),
                "total": original_total,
            },
            "fixes": fixes,
            "combined": {
                "label": "Corrected invoice (all fixes)",
                "total_from": original_total,
                "total_to": num(combined_inv.get("total")),
                "classification": combined_cls["classification"],
                "route": combined_decision["route"],
                "still_failing": [{"id": check["id"], "name": check["name"]} for check in failing],
            },
            "not_fixable": [{"id": check["id"], "name": check["name"], "reason": check["reason"]}
                            for check in failing],
        }
    except Exception:
        return None
