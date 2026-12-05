"""Offline tests for invoice learning metrics and approver-sent vendor drafts."""
from pathlib import Path

import pytest

from app.core.config import settings

ZIP = Path(settings.SAMPLES_ZIP)
needs_zip = pytest.mark.skipif(not ZIP.exists(), reason="organiser data.zip not present in this clone")


def _headers(client, role):
    response = client.post("/api/auth/demo-switch", json={"role": role})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_invoice_learning_dashboard_is_zero_safe(client):
    learning = client.get("/api/invoices/dashboard").json()["learning"]
    assert learning == {
        "decided": 0, "agreed": 0, "agreement_rate": 0.0, "overrides": [],
        "most_overruled_checks": [], "recommendations": {"followed": 0, "total": 0},
        "drafts": {"sent": 0, "edited": 0},
    }


@needs_zip
def test_invoice_learning_decisions_and_vendor_drafts(client):
    user = _headers(client, "user")
    company = _headers(client, "company")
    first = client.post("/api/invoices/samples/WO-103-A/process?use_ai=false", headers=user).json()
    second = client.post("/api/invoices/samples/WO-118-A/process?use_ai=false", headers=user).json()
    assert first["status"] == "exception" and second["status"] == "exception"

    url = f"/api/invoices/cases/{first['id']}"
    decision_url = f"{url}/decision"
    override = client.post(decision_url, headers=company, json={
        "action": "override", "classification": "Authorised", "note": "Reviewed supporting evidence",
    })
    assert override.status_code == 200, override.text
    assert client.post(decision_url, headers=company, json={"action": "approve", "note": "Second check"}).status_code == 403

    approved = client.post(f"/api/invoices/cases/{second['id']}/decision", headers=company,
                           json={"action": "approve", "note": "Verified invoice"})
    assert approved.status_code == 200, approved.text

    learning = client.get("/api/invoices/dashboard").json()["learning"]
    assert learning["decided"] == 2
    assert learning["agreed"] == 1
    assert learning["agreement_rate"] == 0.5
    assert len(learning["overrides"]) == 1
    assert learning["overrides"][0]["case_id"] == first["id"]
    assert learning["overrides"][0]["actor"] == "company@demo.dev"
    assert learning["overrides"][0]["note"] == "Reviewed supporting evidence"
    assert learning["overrides"][0]["failed_checks"]

    draft_url = f"{url}/send-draft"
    assert client.post(draft_url, headers=company, json={"subject": "Draft", "body": "Body"}).status_code == 409
    assert client.post(draft_url, headers=user, json={"subject": "Draft", "body": "Body"}).status_code == 403
    investigation = client.post(f"{url}/investigate?use_ai=false", headers=company)
    assert investigation.status_code == 200, investigation.text
    original_body = investigation.json()["vendor_message"]
    sent = client.post(draft_url, headers=company, json={"subject": "Vendor review", "body": original_body})
    assert sent.status_code == 200, sent.text
    result = sent.json()
    assert result["mail_id"].startswith("MAIL-") and result["edited"] is False
    assert result["sent_by"] == "company@demo.dev"

    mailbox = client.get("/api/mock/mailbox").json()
    email = next(message for message in mailbox if message["id"] == result["mail_id"])
    assert email["case_id"] == first["id"] and email["body"] == original_body and email["cc"] == []
    assert email["to"] == result["to"] == "billing@xyz-corp.example"  # the vendor, not an internal team

    audit = client.get(f"/api/invoices/audit?case_id={first['id']}", headers=company).json()
    event = next(row for row in audit if row["event"] == "draft_sent")
    assert event["actor"] == "company@demo.dev"
    assert event["detail"]["approver"] == "company@demo.dev"
    assert event["detail"]["mail_id"] == result["mail_id"]
    assert client.get("/api/invoices/audit/verify", headers=company).json()["ok"] is True

    changed = client.post(draft_url, headers=company, json={
        "subject": "Vendor review revised", "body": original_body + "\nAdditional approver note.",
    })
    assert changed.status_code == 200 and changed.json()["edited"] is True
    learning = client.get("/api/invoices/dashboard").json()["learning"]
    assert learning["drafts"] == {"sent": 2, "edited": 1}
