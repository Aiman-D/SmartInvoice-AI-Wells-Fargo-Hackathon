"""Approver learning: lessons from human decisions, admin vendor scope, cautious-only effect. Offline."""
from pathlib import Path

import pytest

from app.core.config import settings
from app.invoice import learning, review_agent
from app.invoice import reference as ref
from app.invoice import repository as repo

ZIP = Path(settings.SAMPLES_ZIP)
needs_zip = pytest.mark.skipif(not ZIP.exists(), reason="organiser data.zip not present in this clone")

CLEAN = [{"id": "quantity.sd_box", "status": "PASS"}, {"id": "contract.rate", "status": "PASS"}]
QTY = {"sd_box": {"requested": 4, "billed": 4, "completed": {"qty": 4}}, "lock": {"requested": 0, "billed": 0}}
AUTH = {"classification": "Authorised", "confidence": 0.95, "rationale": "ok", "drivers": []}


def _headers(client, role):
    r = client.post("/api/auth/demo-switch", json={"role": role})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _lesson(direction, vendor="V-1", frm="Authorised", to="Dispute"):
    return repo.add_lesson({"actor": "a@x", "case_id": "CASE-0009", "vendor_id": vendor, "direction": direction,
                            "signature": learning.signature(CLEAN, QTY), "from_cls": frm, "to_cls": to,
                            "note": "Vendor billed before sign-off"})


def test_signature_and_direction():
    assert learning.signature(CLEAN, QTY) == "clean|sd_box:full"
    partial = {"sd_box": {"requested": 6, "billed": 4, "completed": {"qty": 4}}}
    bad = CLEAN + [{"id": "quantity.lock", "status": "FAIL"}, {"id": "learning.precedent", "status": "REVIEW"}]
    assert learning.signature(bad, partial) == "quantity.lock|sd_box:partial"  # own check is ignored
    assert learning.direction("Authorised", "Rejected") == "stricter"
    assert learning.direction("Dispute", "Authorised") == "looser"
    assert learning.direction("Dispute", "Need Review") == "relabel"


def test_vendor_scope_is_an_admin_choice(client):
    _lesson("stricter", vendor="V-1")
    assert learning.enabled() and learning.scope() == "same_vendor"
    check, prec = learning.apply(AUTH, CLEAN, QTY, "V-1")
    assert check["id"] == learning.CHECK_ID and check["status"] == "REVIEW" and len(prec) == 1
    assert learning.apply(AUTH, CLEAN, QTY, "V-2") == (None, [])  # another vendor: not applied

    learning.configure("admin@x", new_scope="all_vendors")
    check, prec = learning.apply(AUTH, CLEAN, QTY, "V-2")
    assert check is not None and prec[0]["vendor_id"] == "V-1"

    learning.configure("admin@x", on=False)
    assert learning.apply(AUTH, CLEAN, QTY, "V-1") == (None, [])
    learning.configure("admin@x", on=True)  # back on, scope kept
    assert learning.scope() == "all_vendors" and learning.apply(AUTH, CLEAN, QTY, "V-2")[0] is not None


def test_lessons_never_loosen_a_result(client):
    _lesson("looser", frm="Dispute", to="Authorised")
    check, prec = learning.apply({**AUTH, "classification": "Dispute"}, CLEAN, QTY, "V-1")
    assert check is None and prec[0]["direction"] == "looser"  # shown, not applied
    _lesson("stricter")
    check, _ = learning.apply({**AUTH, "classification": "Dispute"}, CLEAN, QTY, "V-1")
    assert check is None  # only an Authorised result can be held
    assert learning.apply(AUTH, CLEAN, {"sd_box": {"requested": 6, "billed": 6, "completed": {"qty": 3}}}, "V-1")[0] is None


def test_learning_api_roles_and_retire(client):
    user, company, admin = (_headers(client, r) for r in ("user", "company", "admin"))
    assert client.get("/api/invoices/learning", headers=user).status_code == 403
    body = client.get("/api/invoices/learning", headers=company).json()
    assert body["enabled"] is True and body["scope"] == "same_vendor" and set(body["scopes"]) == {"same_vendor", "all_vendors"}

    url = "/api/invoices/learning/settings"
    assert client.put(url, headers=company, json={"enabled": False}).status_code == 403
    assert client.put(url, headers=admin, json={"scope": "everyone"}).status_code == 422
    assert client.put(url, headers=admin, json={"enabled": False}).json() == {"enabled": False, "scope": "same_vendor"}
    assert client.put(url, headers=admin, json={"enabled": True, "scope": "all_vendors"}).json() == {"enabled": True, "scope": "all_vendors"}

    lesson = _lesson("stricter")
    assert client.delete(f"/api/invoices/learning/lessons/{lesson['id']}", headers=company).status_code == 403
    assert client.delete(f"/api/invoices/learning/lessons/{lesson['id']}", headers=admin).status_code == 200
    assert client.delete(f"/api/invoices/learning/lessons/{lesson['id']}", headers=admin).status_code == 404
    summary = client.get("/api/invoices/learning", headers=admin).json()
    assert summary["counts"]["active"] == 0 and summary["counts"]["retired"] == 1
    assert learning.apply(AUTH, CLEAN, QTY, "V-1") == (None, [])
    events = [r["event"] for r in client.get("/api/invoices/audit", headers=admin).json()]
    assert "learning_settings_changed" in events and "lesson_retired" in events


@needs_zip
def test_rejected_authorised_invoice_holds_the_next_similar_one(client, monkeypatch):
    monkeypatch.setattr(ref, "CONFIDENCE_THRESHOLD", 1.01)  # every Authorised case waits for an approver
    user, company, admin = (_headers(client, r) for r in ("user", "company", "admin"))
    first = client.post("/api/invoices/samples/WO-101-A/process?use_ai=false", headers=user).json()
    assert first["classification"] == "Authorised" and first["status"] == "pending_approval"
    r = client.post(f"/api/invoices/cases/{first['id']}/decision", headers=company,
                    json={"action": "reject", "note": "Work not signed off by the branch"})
    assert r.status_code == 200, r.text
    lessons = client.get("/api/invoices/learning", headers=company).json()["lessons"]
    assert lessons[0]["direction"] == "stricter" and lessons[0]["case_id"] == first["id"]

    second = client.post("/api/invoices/samples/WO-105-A/process?use_ai=false", headers=user).json()
    assert second["classification"] == "Need Review"
    held = next(c for c in second["checks"] if c["id"] == learning.CHECK_ID)
    assert first["id"] in held["reason"] and "signed off" in held["reason"]
    assert second["precedents"][0]["case_id"] == first["id"]
    assert any(t["step"] == "approver_precedent" for t in second["trace"])

    out = review_agent.tool_approver_precedents(repo.get_case(second["id"]))
    assert out["precedents"][0]["case_id"] == first["id"]

    client.put("/api/invoices/learning/settings", headers=admin, json={"enabled": False})
    third = client.post("/api/invoices/samples/WO-109-A/process?use_ai=false", headers=user).json()
    assert third["classification"] == "Authorised" and not third["precedents"]

    assert client.post("/api/invoices/reset", headers=user).status_code == 200
    assert client.get("/api/invoices/learning", headers=company).json()["counts"]["active"] == 0


@needs_zip
def test_override_records_a_lesson_and_same_label_does_not(client):
    user, company = _headers(client, "user"), _headers(client, "company")
    case = client.post("/api/invoices/samples/WO-103-A/process?use_ai=false", headers=user).json()
    url = f"/api/invoices/cases/{case['id']}/decision"
    assert client.post(url, headers=company, json={"action": "override", "classification": "Dispute",
                                                   "note": "Agree"}).status_code == 200
    assert client.get("/api/invoices/learning", headers=company).json()["lessons"] == []
    assert client.post(url, headers=company, json={"action": "override", "classification": "Need Review",
                                                   "note": "Ask facilities"}).status_code == 200
    lesson = client.get("/api/invoices/learning", headers=company).json()["lessons"][0]
    assert lesson["direction"] == "relabel" and lesson["vendor_id"] == "V-204" and lesson["note"] == "Ask facilities"
