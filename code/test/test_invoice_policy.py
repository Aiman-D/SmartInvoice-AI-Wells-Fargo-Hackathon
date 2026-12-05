"""Offline tests for the synthetic AP policy library and the review agent's clause citations (LLM mocked)."""
import json
from pathlib import Path

import pytest

from app.core.config import settings
from app.invoice import policy

ZIP = Path(settings.SAMPLES_ZIP)
needs_zip = pytest.mark.skipif(not ZIP.exists(), reason="organiser data.zip not present in this clone")


@pytest.mark.parametrize("query,expected", [
    ("can we pay part of an overcharged invoice", "AP-POL-3.1"),
    ("vendor wants to change bank account", "AP-POL-4.3"),
    ("lock was only checked, is that billable", "CTR-XYZ-2.2"),
    ("invoice charged VAT", "CTR-XYZ-3.1"),
    ("same invoice sent twice", "AP-POL-4.1"),
    ("blurry scan", "AP-POL-5.1"),
])
def test_search_finds_the_right_clause(query, expected):
    assert policy.search(query)[0]["id"] == expected


def test_search_nothing_and_mappings_point_at_real_clauses():
    assert policy.search("zebra quantum banana") == []
    for ids in list(policy.CHECK_CLAUSES.values()) + list(policy.ACTION_CLAUSES.values()):
        assert all(i in policy.BY_ID for i in ids)
    assert [c["id"] for c in policy.cite(policy.clauses_for(["contract.within_estimate"], "short_pay"))] == \
        ["AP-POL-3.3", "AP-POL-3.1", "CTR-XYZ-2.3"]


def _headers(client, role):
    return {"Authorization": f"Bearer {client.post('/api/auth/demo-switch', json={'role': role}).json()['access_token']}"}


@needs_zip
def test_review_agent_cites_policy_offline(client):
    from app.invoice import agent
    agent._ZIP_CACHE.clear()
    case = client.post("/api/invoices/samples/WO-107-A/process?use_ai=false").json()
    out = client.post(f"/api/invoices/cases/{case['id']}/investigate?use_ai=false", headers=_headers(client, "company")).json()
    assert "search_policy" in [s["tool"] for s in out["steps"]]
    ids = [c["id"] for c in out["citations"]]
    assert "AP-POL-3.3" in ids and all(c["text"] for c in out["citations"])


@needs_zip
def test_review_agent_drops_invented_clause_ids(client, monkeypatch):
    from app.invoice import agent, review_agent as ra
    agent._ZIP_CACHE.clear()
    case = client.post("/api/invoices/samples/WO-107-A/process?use_ai=false").json()
    replies = iter([
        {"thought": "Facts.", "tool": "case_facts", "args": {}},
        {"thought": "Amount.", "tool": "supported_amount", "args": {}},
        {"thought": "Policy.", "tool": "search_policy", "args": {"query": "short pay overbilling credit note"}},
        {"thought": "Done.", "final": {"recommendation": "short_pay", "summary": "Pay $320 per AP-POL-3.1.",
                                       "citations": ["AP-POL-3.1", "AP-POL-9.9"]}},
    ])

    async def fake_llm(provider, system, user_prompt, history=None, json_mode=False):
        return json.dumps(next(replies))

    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(ra.ai_service, "generate_llm_text", fake_llm)
    out = client.post(f"/api/invoices/cases/{case['id']}/investigate", headers=_headers(client, "company")).json()
    ids = [c["id"] for c in out["citations"]]
    assert "AP-POL-3.1" in ids and "AP-POL-9.9" not in ids
    assert "AP-POL-9.9" in out["citation_note"]
