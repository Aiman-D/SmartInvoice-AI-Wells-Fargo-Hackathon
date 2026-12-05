import json

from app.core.mock_data import INITIAL_ITEMS
from app.services.fraud_engine import score_transaction


def test_seed_scores_match_engine():
    """Seed alerts must show the same score and priority the engine gives, or the demo contradicts itself."""
    for item in INITIAL_ITEMS:
        result = score_transaction(item["metadata"]["features"])
        assert result["score"] == item["score"], item["id"]
        assert result["priority"] == item["priority"], item["id"]


def test_engine_is_deterministic_and_explains_every_point():
    features = INITIAL_ITEMS[0]["metadata"]["features"]
    a, b = score_transaction(features), score_transaction(features)
    assert a == b
    raw = a["base_points"] + sum(r["points"] for r in a["reasons"])
    assert a["score"] == min(99, raw)
    assert all(r["code"] and r["detail"] for r in a["reasons"])


def test_typologies_and_decisions():
    ato = score_transaction(INITIAL_ITEMS[0]["metadata"]["features"])
    assert ato["typology"] == "account_takeover"
    assert ato["decision"] == "block"
    assert ato["sar_review_required"] is True

    clean = score_transaction({"amount": 40, "avg_amount_90d": 55, "txn_count_1h": 1})
    assert clean["band"] == "low" and clean["decision"] == "approve" and clean["typology"] == "none"

    card = score_transaction({"small_auths_1h": 15, "txn_count_1h": 15, "baseline_txn_per_hour": 0.5})
    assert card["typology"] == "card_testing"


def test_engine_tolerates_bad_input():
    result = score_transaction({"amount": "not-a-number", "new_device": 1, "mcc_risk": "HIGH"})
    assert 0 <= result["score"] <= 99
    assert any(r["code"] == "MCC_HIGH" for r in result["reasons"])


def test_fraud_api_score_and_explain(client):
    res = client.post("/api/fraud/score", json={"features": {"amount": 9000, "avg_amount_90d": 300, "new_device": True}})
    assert res.status_code == 200
    assert {r["code"] for r in res.json()["reasons"]} >= {"AMT_SPIKE", "NEW_DEVICE"}

    exp = client.get("/api/fraud/explain/REC-1041")
    assert exp.status_code == 200
    assert exp.json()["score"] == exp.json()["stored_score"] == 99

    assert client.get("/api/fraud/explain/REC-NOPE").status_code == 404
    assert "amount" in client.get("/api/fraud/features").json()["defaults"]


def test_agent_investigation_scores_alerts_and_flags_sar(client):
    with client.stream(
        "POST", "/api/agents/run",
        json={"goal": "Investigate the highest-risk open fraud alert", "domain": "Fraud", "force_mock": True},
    ) as s:
        events = [json.loads(ln.replace("data:", "", 1).strip()) for ln in s.iter_lines() if ln.startswith("data:")]
    complete = [e for e in events if e["type"] == "complete"][-1]
    top = complete["tool_data"]["critical_records"][0]
    assert top["id"] == "REC-1041" and top["engine_score"] == 99
    assert "SAR" in complete["verification_note"]
    assert complete["pending_action"]["tool"] == "escalate_record"


def test_guardrail_redacts_banking_pii(client):
    res = client.post("/api/ai/guardrail-check", json={"text": "SSN 123-45-6789 IBAN GB82WEST12345698765432", "redact_pii": True})
    body = res.json()
    assert "[REDACTED_SSN]" in body["sanitized_text"]
    assert "[REDACTED_IBAN]" in body["sanitized_text"]
