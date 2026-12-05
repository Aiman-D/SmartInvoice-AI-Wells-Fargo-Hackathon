"""Auto-pay policy: the confidence threshold and amount limit an admin sets on the Automation dial.

Stored in the same settings table as approver learning. Defaults are 85% and $1,000. The limit can't go above
the $5,000 contract cap per invoice, so a bigger invoice always waits for a person.
"""
from __future__ import annotations

from . import reference as ref
from . import repository as repo

DEFAULT_LIMIT = 1000.0
MIN_THRESHOLD, MAX_LIMIT = 0.5, 5000.0


def current() -> dict:
    return {"threshold": float(repo.get_setting("auto_pay_threshold", str(ref.CONFIDENCE_THRESHOLD))),
            "auto_limit": float(repo.get_setting("auto_pay_limit", str(DEFAULT_LIMIT)))}


def threshold() -> float:
    return current()["threshold"]


def auto_limit() -> float:
    return current()["auto_limit"]


def save(new_threshold: float, new_limit: float, actor: str) -> dict:
    if not MIN_THRESHOLD <= new_threshold <= 1.0:
        raise ValueError(f"Threshold must be between {MIN_THRESHOLD:.2f} and 1.00.")
    if not 0 <= new_limit <= MAX_LIMIT:
        raise ValueError(f"Auto-pay limit must be between $0 and ${MAX_LIMIT:,.0f}.")
    old = current()
    repo.save_setting("auto_pay_threshold", str(round(new_threshold, 2)), actor)
    repo.save_setting("auto_pay_limit", str(round(new_limit, 2)), actor)
    new = current()
    repo.audit_append(None, actor, "policy_changed", {"from": old, "to": new})
    return new
