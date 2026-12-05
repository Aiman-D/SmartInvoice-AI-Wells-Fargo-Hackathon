"""Offline tests for deterministic, advisory-only vendor risk summaries."""
import asyncio
from datetime import date
from pathlib import Path

import pytest

from app.core.config import settings
from app.invoice import copilot, vendor_risk

ZIP = Path(settings.SAMPLES_ZIP)


def _case(case_id, classification="Dispute", checks=None, total=100, corrected=80):
    return {
        "id": case_id,
        "classification": classification,
        "created_at": "2026-12-04T12:00:00+00:00",
        "invoice": {"fields": {"vendor_id": {"value": "V-204"}, "total": {"value": total}}},
        "work_order": {"fields": {}},
        "checks": checks or [],
        "counterfactuals": {"combined": {"total_to": corrected}},
    }


def test_empty_known_vendor_is_low_with_no_signals():
    risk = vendor_risk.get_vendor_risk("V-204", cases=[], today=date(2026, 12, 4))
    assert risk == {"vendor_id": "V-204", "name": "XYZ Corp", "cases": 0,
                    "score": 0, "level": "low", "signals": []}
    assert vendor_risk.get_vendor_risk("V-999", cases=[]) is None


def test_signals_are_deterministic_and_case_scoped():
    cases = [
        _case("CASE-0001", checks=[
            {"id": "quantity.scope", "status": "FAIL"},
            {"id": "security.injection", "status": "REVIEW"},
        ]),
        _case("CASE-0002", checks=[{"id": "contract.unit_price", "status": "FAIL"}]),
    ]
    risk = vendor_risk.get_vendor_risk("V-204", cases=cases, today=date(2026, 12, 4))
    by_id = {signal["id"]: signal for signal in risk["signals"]}
    assert risk["level"] == "high" and risk["score"] >= 50
    assert by_id["exceptions"]["detail"] == "2 of 2 invoices went to exceptions"
    assert by_id["exceptions"]["weight"] == 20
    assert by_id["overbilling"]["case_ids"] == ["CASE-0001", "CASE-0002"]
    assert by_id["overbilling"]["detail"].endswith("estimated overbilling $40.00")
    assert by_id["instructions"]["case_ids"] == ["CASE-0001"]


def test_api_is_advisory_and_case_detail_includes_vendor_summary(client, monkeypatch):
    case = _case("CASE-0001", checks=[{"id": "quantity.scope", "status": "FAIL"}])
    monkeypatch.setattr(vendor_risk.repo, "list_cases", lambda status=None: [case])
    monkeypatch.setattr("app.api.invoices.repo.get_case", lambda case_id: case if case_id == case["id"] else None)
    original_classification = case["classification"]

    overview = client.get("/api/invoices/vendors/risk").json()
    assert overview["note"] == vendor_risk.ADVISORY_NOTE
    assert next(row for row in overview["vendors"] if row["vendor_id"] == "V-204")["signals"]
    detail = client.get("/api/invoices/vendors/V-204/risk")
    assert detail.status_code == 200 and detail.json()["score"] >= 20
    assert client.get("/api/invoices/vendors/V-999/risk").status_code == 404
    case_detail = client.get(f"/api/invoices/cases/{case['id']}").json()
    assert case_detail["vendor_risk"]["vendor_id"] == "V-204"
    assert case_detail["vendor_risk"]["top"] == ["Exception rate", "Overbilling indicators"]
    assert case["classification"] == original_classification


def test_copilot_vendor_risk_is_company_only(monkeypatch):
    cases = [_case("CASE-0001", checks=[{"id": "quantity.scope", "status": "FAIL"}])]
    monkeypatch.setattr(vendor_risk.repo, "list_cases", lambda status=None: cases)
    assert "vendor_risk" not in copilot.tools_for("user")
    assert "vendor_risk" in copilot.tools_for("company")
    assert "denied" in copilot.run_tool({"role": "user"}, "vendor_risk", {"vendor": "V-204"})
    result = copilot.run_tool({"role": "company"}, "vendor_risk", {"vendor": "V-204"})
    assert result["note"] == vendor_risk.ADVISORY_NOTE
    assert result["vendors"][0]["vendor_id"] == "V-204"


@pytest.mark.skipif(not ZIP.exists(), reason="organiser data.zip not present in this clone")
def test_processed_samples_and_injection_attack_add_advisory_signals(client):
    from app.invoice import agent, attack, repository

    agent._ZIP_CACHE.clear()
    headers = {"Authorization": f"Bearer {client.post('/api/auth/demo-switch', json={'role': 'company'}).json()['access_token']}"}
    sample_cases = []
    for wo in ("WO-103-A", "WO-107-A"):
        response = client.post(f"/api/invoices/samples/{wo}/process?use_ai=false", headers=headers)
        assert response.status_code == 200, response.text
        sample_cases.append(response.json())
    risk = client.get("/api/invoices/vendors/V-204/risk").json()
    signals = {signal["id"]: signal for signal in risk["signals"]}
    assert risk["level"] in ("medium", "high")
    for signal_id in ("exceptions", "overbilling"):
        assert signal_id in signals
        assert set(case["id"] for case in sample_cases) <= set(signals[signal_id]["case_ids"])

    attack_result = asyncio.run(attack.run_attack(
        "notes", attack.PRESETS[0]["text"], False, "vendor-risk-test", "http://test",
    ))
    classification_before = repository.get_case(attack_result["case_id"])["classification"]
    before = client.get(f"/api/invoices/cases/{attack_result['case_id']}").json()
    after = client.get("/api/invoices/vendors/V-204/risk").json()
    assert before["vendor_risk"]["vendor_id"] == "V-204"
    assert before["classification"] == classification_before
    assert repository.get_case(attack_result["case_id"])["classification"] == classification_before
    # Attack it cases are synthetic red-team input, so they do not count against the real vendor
    assert "instructions" not in {signal["id"] for signal in after["signals"]}

    from app.invoice import agent, synth
    pair = synth.generate_pair("prompt_injection", 3)
    real = asyncio.run(agent.process_case(pair["invoice_pdf"], pair["invoice_name"], pair["wo_pdf"],
                                          pair["wo_name"], use_ai=False, actor="upload"))
    signals = {s["id"]: s for s in client.get("/api/invoices/vendors/V-204/risk").json()["signals"]}
    assert real["id"] in signals["instructions"]["case_ids"]
