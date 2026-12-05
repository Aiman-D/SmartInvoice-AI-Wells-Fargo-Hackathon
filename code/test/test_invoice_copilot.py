"""Offline tests for role-scoped Ask AI: tools per role, server-side checks, citations (LLM mocked)."""
import json
from pathlib import Path

import pytest

from app.core.config import settings
from app.invoice import copilot

ZIP = Path(settings.SAMPLES_ZIP)
needs_zip = pytest.mark.skipif(not ZIP.exists(), reason="organiser data.zip not present in this clone")


def _headers(client, role):
    return {"Authorization": f"Bearer {client.post('/api/auth/demo-switch', json={'role': role}).json()['access_token']}"}


def _ask(client, q, role=None):
    return client.post("/api/ai/chat", json={"messages": [{"role": "user", "content": q}], "domain": "Accounts Payable",
                                             "force_mock": True}, headers=_headers(client, role) if role else {})


def test_tools_grow_with_role():
    assert "audit_log" not in copilot.tools_for("user") and "payment_request" not in copilot.tools_for("user")
    assert "payment_request" in copilot.tools_for("company") and "vendor_risk" in copilot.tools_for("company")
    assert "audit_log" not in copilot.tools_for("company")
    assert set(copilot.tools_for("admin")) == set(copilot.TOOLS)


def test_role_is_checked_inside_the_tool():
    # Even if a model asked for it directly, a processor gets a refusal, not data.
    assert "denied" in copilot.run_tool({"role": "user", "email": "user@demo.dev"}, "audit_log", {})
    assert "denied" in copilot.run_tool({"role": "company", "email": "x"}, "verify_audit", {})
    assert "error" in copilot.run_tool({"role": "admin", "email": "x"}, "drop_table", {})


def test_chat_requires_sign_in(client):
    assert _ask(client, "what are the payment terms?").status_code == 401


def test_policy_question_cites_clauses(client):
    out = _ask(client, "can we short-pay an overbilled invoice?", "user").json()
    assert out["role"] == "AP Processor" and out["tools"][0]["tool"] == "search_policy"
    assert "AP-POL-3.1" in [c["id"] for c in out["citations"]] and "AP-POL-3.1" in out["reply"]


@needs_zip
def test_processor_sees_only_own_cases_and_no_audit(client):
    from app.invoice import agent
    agent._ZIP_CACHE.clear()
    client.post("/api/invoices/samples/WO-103-A/process?use_ai=false", headers=_headers(client, "company"))
    out = _ask(client, "why was WO-103-A flagged?", "user").json()
    assert "No case" in out["reply"]  # prepared by someone else
    assert "cannot see" in _ask(client, "show me the audit log", "user").json()["reply"]
    admin = _ask(client, "is the audit chain intact?", "admin").json()
    assert "intact" in admin["reply"]
    appr = _ask(client, "why was WO-103-A flagged?", "company").json()
    assert "WO-103-A" in appr["reply"] and appr["citations"]


@needs_zip
def test_llm_loop_cannot_use_tools_above_role_or_invent_clauses(client, monkeypatch):
    from app.services import ai_service
    replies = iter([
        {"tool": "audit_log", "args": {}},
        {"tool": "search_policy", "args": {"query": "bank account change"}},
        {"answer": "Bank changes need a callback (AP-POL-4.3).", "citations": ["AP-POL-4.3", "AP-POL-7.7"]},
        {"answer": "Bank changes need a callback (AP-POL-4.3).", "citations": ["AP-POL-4.3", "AP-POL-7.7"]},
    ])

    async def fake_llm(provider, system, user_prompt, history=None, json_mode=False):
        assert "audit_log" not in system  # the processor's prompt never lists it
        return json.dumps(next(replies))

    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(ai_service, "generate_llm_text", fake_llm)
    r = client.post("/api/ai/chat", json={"messages": [{"role": "user", "content": "vendor changed bank details?"}],
                                          "domain": "Accounts Payable"}, headers=_headers(client, "user"))
    out = r.json()
    assert out["provider"] != "rules"
    assert out["tools"][0] == {"tool": "audit_log", "args": {}, "denied": True}
    assert [c["id"] for c in out["citations"]] == ["AP-POL-4.3"] and "AP-POL-7.7" in out["citation_note"]


def test_llm_must_use_a_tool_before_answering(client, monkeypatch):
    from app.services import ai_service
    replies = iter([
        {"answer": "Pay $4,250."},  # from memory: pushed back
        {"tool": "search_policy", "args": {"query": "payment terms"}},
        {"answer": "Net 30 (AP-POL-2.1).", "citations": ["AP-POL-2.1"]},
    ])
    seen = []

    async def fake_llm(provider, system, user_prompt, history=None, json_mode=False):
        seen.append(user_prompt)
        return json.dumps(next(replies))

    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(ai_service, "generate_llm_text", fake_llm)
    out = client.post("/api/ai/chat", json={"messages": [{"role": "user", "content": "terms?"}], "domain": "Accounts Payable"},
                      headers=_headers(client, "user")).json()
    assert "Call a tool first" in seen[1] and out["reply"].startswith("Net 30")
    assert [c["id"] for c in out["citations"]] == ["AP-POL-2.1"]


def test_extract_json_keeps_first_object():
    from app.services.ai_service import _extract_json
    assert _extract_json('{"tool": "case_facts"}{"tool": "supported_amount"}') == {"tool": "case_facts"}
