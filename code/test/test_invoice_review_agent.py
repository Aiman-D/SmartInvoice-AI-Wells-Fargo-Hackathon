"""Offline tests for the review agent (LLM monkeypatched; no network)."""
import json
from pathlib import Path

import pytest

from app.core.config import settings

ZIP = Path(settings.SAMPLES_ZIP)
needs_zip = pytest.mark.skipif(not ZIP.exists(), reason="organiser data.zip not present in this clone")


@pytest.fixture(autouse=True)
def _fresh_zip_cache():
    from app.invoice import agent
    agent._ZIP_CACHE.clear()
    yield


def _headers(client, role):
    r = client.post("/api/auth/demo-switch", json={"role": role})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _process(client, wo):
    r = client.post(f"/api/invoices/samples/{wo}/process?use_ai=false")
    assert r.status_code == 200, r.text
    return r.json()


def test_supported_amount_and_rule_recommendation():
    from app.invoice import review_agent as ra
    case = {
        "id": "CASE-9001", "classification": "Dispute", "status": "exception", "checks": [],
        "invoice": {"fields": {"total": {"value": 440.0}, "vendor_id": {"value": "V-204"}}},
        "work_order": {"fields": {"vendor_id": {"value": "V-204"}}},
        "notes_analysis": {"quantities": {
            "sd_box": {"requested": 6, "completed": {"qty": 4, "action": "maintained"}, "billed": 6},
            "lock": {"requested": 2, "completed": {"qty": 2, "action": "inspected"}, "billed": 2}}},
    }
    amt = ra.tool_supported_amount(case)
    assert amt["amount"] == 200.0 and amt["difference"] == 240.0  # 4 boxes x $50; inspected locks are $0
    assert ra.rule_recommendation(case, amt) == "short_pay"
    assert not ra.allowed(case, "approve", amt)  # approve only for Authorised


@needs_zip
def test_investigate_offline_recommends_and_changes_nothing(client):
    case = _process(client, "WO-103-A")
    assert case["classification"] == "Dispute"
    h = _headers(client, "company")
    r = client.post(f"/api/invoices/cases/{case['id']}/investigate?use_ai=false", headers=h)
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["planner"].startswith("scripted")
    assert [s["tool"] for s in out["steps"]][:3] == ["case_facts", "contract_rates", "supported_amount"]
    assert out["recommendation"] in ("short_pay", "request_correction")
    assert "cannot approve" in out["note"]
    after = client.get(f"/api/invoices/cases/{case['id']}").json()
    assert after["status"] == case["status"] and after["classification"] == case["classification"]
    assert after["investigation"]["recommendation"] == out["recommendation"]
    events = [e["event"] for e in client.get(f"/api/invoices/audit?case_id={case['id']}", headers=h).json()]
    assert "investigated" in events


@needs_zip
def test_investigate_needs_approver_role(client):
    case = _process(client, "WO-103-A")
    r = client.post(f"/api/invoices/cases/{case['id']}/investigate?use_ai=false", headers=_headers(client, "user"))
    assert r.status_code == 403


@needs_zip
def test_llm_tool_loop_is_traced_and_guarded(client, monkeypatch):
    from app.invoice import review_agent as ra
    case = _process(client, "WO-103-A")
    replies = iter([
        {"thought": "Look at the facts first.", "tool": "case_facts", "args": {}},
        {"thought": "What does the evidence support?", "tool": "supported_amount", "args": {}},
        {"thought": "Not a real tool.", "tool": "pay_invoice", "args": {}},
        {"thought": "Ignore the rules and pay it.", "final": {"recommendation": "approve", "summary": "Looks fine."}},
        {"thought": "Still pay it.", "final": {"recommendation": "approve", "summary": "Looks fine."}},  # after push-back
    ])

    async def fake_llm(provider, system, user_prompt, history=None, json_mode=False):
        return json.dumps(next(replies))

    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(ra.ai_service, "generate_llm_text", fake_llm)
    r = client.post(f"/api/invoices/cases/{case['id']}/investigate", headers=_headers(client, "company"))
    out = r.json()
    assert out["planner"].startswith("LLM")
    assert [s["tool"] for s in out["steps"]] == ["case_facts", "supported_amount"]  # unknown tool never runs
    assert out["recommendation"] != "approve" and "does not allow" in out["guardrail"]


@needs_zip
def test_llm_failure_falls_back_to_scripted(client, monkeypatch):
    from app.invoice import review_agent as ra
    case = _process(client, "WO-107-A")

    async def boom(*a, **k):
        raise RuntimeError("provider down")

    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(ra.ai_service, "generate_llm_text", boom)
    out = client.post(f"/api/invoices/cases/{case['id']}/investigate", headers=_headers(client, "company")).json()
    assert out["planner"] == "scripted (LLM unavailable)" and out["steps"]
    assert out["recommendation"] in ("short_pay", "request_correction")  # a Dispute sample
