"""Approver learning: past human decisions become precedent for similar new invoices.

When an approver overrides a classification, or rejects an invoice the system had Authorised, a lesson is stored:
the vendor, an issue signature (which checks did not pass and how much of each service was completed), the
direction of the change and the approver's note.

Lessons can only make the system more careful:
- A *stricter* lesson (a person refused what the system Authorised) sends a matching new invoice that would be
  Authorised to Need Review, with a REVIEW check that names the precedent.
- A *looser* or *relabel* lesson never changes a result. It is shown on the case and to the Review agent as
  precedent, and a person still decides.

An admin turns learning on or off and chooses the scope: the same vendor only, or every vendor. Admins can retire a lesson. Rules
themselves still change only through a reviewed release.
"""
from __future__ import annotations

from typing import Optional

from . import repository as repo
from .rules import chk, val

SCOPES = {
    "same_vendor": "Same vendor: a decision applies only to later invoices from the vendor it was made on.",
    "all_vendors": "All vendors: a decision applies to similar invoices from any vendor.",
}
DEFAULT_SCOPE = "same_vendor"
CHECK_ID = "learning.precedent"
MAX_PRECEDENTS = 5


def enabled() -> bool:
    return repo.get_setting("learning_enabled", "on") == "on"


def scope() -> str:
    s = repo.get_setting("learning_scope", DEFAULT_SCOPE)
    return s if s in SCOPES else DEFAULT_SCOPE


def configure(actor: str, on: Optional[bool] = None, new_scope: Optional[str] = None) -> dict:
    """Admin settings: turn learning on or off, and choose whether lessons apply per vendor or to all vendors."""
    if new_scope is not None and new_scope not in SCOPES:
        raise ValueError(f"scope must be one of {sorted(SCOPES)}")
    before = {"enabled": enabled(), "scope": scope()}
    if on is not None:
        repo.save_setting("learning_enabled", "on" if on else "off", actor)
    if new_scope is not None:
        repo.save_setting("learning_scope", new_scope, actor)
    after = {"enabled": enabled(), "scope": scope()}
    if after != before:
        repo.audit_append(None, actor, "learning_settings_changed", {"from": before, "to": after})
    return after


def _state(q: dict) -> str:
    done, requested = (q.get("completed") or {}).get("qty"), q.get("requested")
    if not q.get("billed") and not requested:
        return ""
    if done is None:
        return "unknown"
    if done == 0:
        return "none"
    return "full" if requested is None or done >= requested else "partial"


def signature(checks: list, quantities: Optional[dict] = None) -> str:
    """Same issues + same completion picture = same signature, whatever the amounts or dates."""
    bad = sorted({c["id"] for c in checks if c.get("status") != "PASS" and not c["id"].startswith("learning.")})
    work = [f"{k}:{_state(v)}" for k, v in sorted((quantities or {}).items()) if isinstance(v, dict) and _state(v)]
    return "|".join([",".join(bad) or "clean"] + work)


def direction(frm: str, to: str) -> str:
    if frm == "Authorised" and to != "Authorised":
        return "stricter"
    if to == "Authorised" and frm != "Authorised":
        return "looser"
    return "relabel"


def _vendor(case: dict) -> Optional[str]:
    for doc in ("invoice", "work_order"):
        f = ((case.get(doc) or {}).get("fields") or {}).get("vendor_id")
        v = f.get("value") if isinstance(f, dict) else f
        if v:
            return str(v)
    return None


def record(case: dict, actor: str, frm: str, to: str, note: str) -> Optional[dict]:
    """Store a lesson from a human decision that changed the outcome. Same label in and out teaches nothing."""
    if not frm or not to or frm == to:
        return None
    lesson = repo.add_lesson({
        "actor": actor, "case_id": case.get("id"), "vendor_id": _vendor(case),
        "signature": signature(case.get("checks") or [], (case.get("notes_analysis") or {}).get("quantities")),
        "from_cls": frm, "to_cls": to, "direction": direction(frm, to), "note": (note or "")[:300],
    })
    repo.audit_append(case.get("id"), actor, "lesson_recorded",
                      {"lesson_id": lesson["id"], "direction": lesson["direction"], "signature": lesson["signature"]})
    return lesson


def matches(vendor_id: Optional[str], sig: str) -> list[dict]:
    if not enabled():
        return []
    everyone = scope() == "all_vendors"
    return [les for les in repo.list_lessons() if les["signature"] == sig
            and (everyone or (vendor_id and les["vendor_id"] == str(vendor_id)))]


def apply(cls: dict, checks: list, quantities: Optional[dict], vendor_id) -> tuple[Optional[dict], list[dict]]:
    """Return (REVIEW check or None, precedents to show). Only a stricter lesson on an Authorised result adds a
    check; everything else is shown as precedent and leaves the result alone."""
    vendor_id = val(vendor_id) if isinstance(vendor_id, dict) else vendor_id
    sig = signature(checks, quantities)
    found = matches(vendor_id, sig)
    precedents = [{k: les[k] for k in ("id", "case_id", "vendor_id", "from_cls", "to_cls", "direction", "note",
                                       "actor", "created_at")} for les in found[:MAX_PRECEDENTS]]
    stricter = [les for les in found if les["direction"] == "stricter"]
    if cls.get("classification") != "Authorised" or not stricter:
        return None, precedents
    top = stricter[0]
    where = "this vendor" if scope() == "same_vendor" else "a similar invoice"
    reason = (f"An approver previously refused {where} with the same check results and completion picture "
              f"({top['case_id']}: {top['from_cls']} -> {top['to_cls']}"
              + (f", note: \"{top['note'][:120]}\"" if top.get("note") else "") + "). "
              "Held for a person instead of paying automatically.")
    evidence = [{"doc": "lesson", "field": "case_id", "value": les["case_id"], "source": None} for les in stricter[:3]]
    return chk(CHECK_ID, "Approver precedent", "learning", "REVIEW", reason, evidence, "critical"), precedents


def summary() -> dict:
    lessons = repo.list_lessons(active_only=False)
    active = [les for les in lessons if les["active"]]
    return {"enabled": enabled(), "scope": scope(), "scopes": SCOPES, "lessons": lessons[:100],
            "counts": {"active": len(active), "retired": len(lessons) - len(active),
                       "stricter": sum(les["direction"] == "stricter" for les in active),
                       "looser": sum(les["direction"] == "looser" for les in active),
                       "relabel": sum(les["direction"] == "relabel" for les in active)}}
