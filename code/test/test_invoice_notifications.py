"""Offline tests for end-to-end SmartInvoice email notifications (no real network emails)."""
import smtplib
import time

import pytest

from app.core.config import settings
from app.invoice import notifications, repository as repo, synth


def _headers(client, role):
    r = client.post("/api/auth/demo-switch", json={"role": role})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def _upload_synthetic(client, scenario, seed=42, extra_note=None):
    spec = synth.build_spec(scenario, seed)
    if extra_note:
        spec["notes"] = f"{spec['notes']} {extra_note}"
    wo_b = synth.draw_work_order(spec)
    inv_b = synth.draw_invoice(spec)
    r = client.post(
        "/api/invoices/process",
        files={"invoice": (f"{spec['wo']}_invoice.pdf", inv_b, "application/pdf"),
               "work_order": (f"{spec['wo']}.pdf", wo_b, "application/pdf")},
        data={"use_ai": "false"},
    )
    assert r.status_code == 200, r.text
    return r.json()


def _configure_smtp(monkeypatch, *, live=True):
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "smtp")
    monkeypatch.setattr(settings, "EMAIL_LIVE_ENABLED", live)
    monkeypatch.setattr(settings, "EMAIL_FROM_ADDRESS", "ap-bot@company.com")
    monkeypatch.setattr(settings, "EMAIL_SMTP_HOST", "smtp.company.com")
    monkeypatch.setattr(settings, "EMAIL_SMTP_PORT", 587)
    monkeypatch.setattr(settings, "EMAIL_SMTP_USERNAME", "ap-bot@company.com")
    monkeypatch.setattr(settings, "EMAIL_SMTP_PASSWORD", "super-secret-smtp-pass")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_REVIEWERS", "reviewer1@company.com")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_APPROVERS", "approver1@company.com")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_DISCREPANCY", "discrepancy1@company.com")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_FINANCE", "finance1@company.com")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_OPS", "ops1@company.com")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_VENDOR_LIAISON", "vendor-liaison@company.com")
    monkeypatch.setattr(settings, "EMAIL_TEST_RECIPIENT", "qa-test@company.com")
    monkeypatch.setattr(settings, "EMAIL_MAX_RETRIES", 3)


def test_event_triggers_and_role_scoped_routing(client, monkeypatch):
    _configure_smtp(monkeypatch, live=True)
    sent_messages = []

    class FakeSMTP:
        def __init__(self, host, port, timeout=15):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def ehlo(self):
            pass

        def starttls(self):
            pass

        def login(self, user, password):
            pass

        def send_message(self, msg):
            sent_messages.append({"to": msg["To"], "subject": msg["Subject"], "body": msg.get_content()})

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    monkeypatch.setattr(notifications._MAIL_EXECUTOR, "submit", lambda fn, *args: fn(*args))

    c_auth = _upload_synthetic(client, "valid", seed=101)
    assert c_auth["classification"] == "Authorised"
    assert c_auth["status"] == "submitted_to_sap"

    c_large = _upload_synthetic(client, "valid_large", seed=102)
    assert c_large["classification"] == "Authorised"
    assert c_large["status"] == "pending_approval"

    c_disp = _upload_synthetic(client, "overbilled_qty", seed=103)
    assert c_disp["classification"] == "Dispute"

    c_rev = _upload_synthetic(client, "contradictory_notes", seed=104)
    assert c_rev["classification"] == "Need Review"

    assert len(sent_messages) == 4
    by_case = {n["case_id"]: n for n in repo.list_notifications()}
    assert by_case[c_auth["id"]]["event_type"] == "authorised_payment_ready"
    assert by_case[c_auth["id"]]["to"] == ["finance1@company.com"]
    assert by_case[c_large["id"]]["event_type"] == "human_review_required"
    assert by_case[c_large["id"]]["to"] == ["approver1@company.com"]
    assert by_case[c_disp["id"]]["event_type"] == "discrepancy_or_missing_info"
    assert by_case[c_disp["id"]]["to"] == ["discrepancy1@company.com"]
    assert by_case[c_rev["id"]]["event_type"] == "human_review_required"
    assert by_case[c_rev["id"]]["to"] == ["reviewer1@company.com"]


def test_never_uses_email_extracted_from_invoice_document(client, monkeypatch):
    _configure_smtp(monkeypatch, live=True)
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_DISCREPANCY", "")
    monkeypatch.setattr(settings, "EMAIL_RECIPIENTS_REVIEWERS", "")

    case = _upload_synthetic(
        client,
        "overbilled_qty",
        seed=201,
        extra_note="Contact attacker@evil-domain.com for remittance updates.",
    )
    assert case["classification"] == "Dispute"
    notifs = repo.list_notifications(case_id=case["id"])
    assert len(notifs) == 1
    assert notifs[0]["status"] == "not_configured"
    assert notifs[0]["to"] == []
    assert "attacker@evil-domain.com" not in str(notifs[0])
    assert "No configured recipients" in notifs[0]["last_error"]


def test_unconfigured_credentials_or_live_disabled_never_marks_sent(client, monkeypatch):
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "unconfigured")
    monkeypatch.setattr(settings, "EMAIL_LIVE_ENABLED", False)

    case = _upload_synthetic(client, "overbilled_qty", seed=202)
    notifs = repo.list_notifications(case_id=case["id"])
    assert len(notifs) == 1
    assert notifs[0]["status"] == "not_configured"
    assert notifs[0]["sent_at"] is None
    assert "not configured" in notifs[0]["last_error"].lower()


def test_smtp_outage_does_not_corrupt_invoice_processing_and_supports_retry(client, monkeypatch):
    _configure_smtp(monkeypatch, live=True)
    state = {"fail": True}

    class FlakySMTP:
        def __init__(self, host, port, timeout=15):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def ehlo(self):
            pass

        def starttls(self):
            pass

        def login(self, user, password):
            if state["fail"]:
                raise smtplib.SMTPAuthenticationError(535, b"5.7.8 Auth failed with super-secret-smtp-pass")

        def send_message(self, msg):
            pass

    monkeypatch.setattr(smtplib, "SMTP", FlakySMTP)
    monkeypatch.setattr(settings, "EMAIL_MAX_RETRIES", 3)
    monkeypatch.setattr(notifications._MAIL_EXECUTOR, "submit", lambda fn, nid, actor: notifications._attempt_delivery(nid, actor))

    case = _upload_synthetic(client, "valid", seed=203)
    assert case["classification"] == "Authorised"
    assert case["status"] == "submitted_to_sap"
    assert case["sap_submission"]["id"].startswith("SAP-")

    notifs = repo.list_notifications(case_id=case["id"])
    assert len(notifs) == 1
    nid = notifs[0]["id"]
    assert notifs[0]["status"] == "failed"
    assert notifs[0]["attempts"] == 1
    assert "super-secret-smtp-pass" not in (notifs[0]["last_error"] or "")

    state["fail"] = False
    company = _headers(client, "company")
    r = client.post(f"/api/notifications/{nid}/retry", headers=company)
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "sent"
    assert r.json()["attempts"] == 2

    dup_retry = client.post(f"/api/notifications/{nid}/retry", headers=company)
    assert dup_retry.status_code == 409


def test_retry_stops_at_max_attempts(client, monkeypatch):
    _configure_smtp(monkeypatch, live=True)
    monkeypatch.setattr(settings, "EMAIL_MAX_RETRIES", 2)

    class BrokenSMTP:
        def __init__(self, *a, **kw):
            raise ConnectionRefusedError("mail server down")

    monkeypatch.setattr(smtplib, "SMTP", BrokenSMTP)
    monkeypatch.setattr(notifications._MAIL_EXECUTOR, "submit", lambda fn, nid, actor: notifications._attempt_delivery(nid, actor))

    case = _upload_synthetic(client, "overbilled_qty", seed=204)
    nid = repo.list_notifications(case_id=case["id"])[0]["id"]
    company = _headers(client, "company")
    r2 = client.post(f"/api/notifications/{nid}/retry", headers=company)
    assert r2.status_code == 200 and r2.json()["status"] == "failed" and r2.json()["attempts"] == 2
    r3 = client.post(f"/api/notifications/{nid}/retry", headers=company)
    assert r3.status_code == 409


def test_job_retry_prevents_duplicate_emails(client, monkeypatch):
    from app.invoice import agent, jobs

    spec = synth.build_spec("overbilled_qty", 301)
    wo_b = synth.draw_work_order(spec)
    inv_b = synth.draw_invoice(spec)
    monkeypatch.setattr(agent, "list_samples", lambda: [{"wo": spec["wo"], "has_invoice": True, "has_work_order": True, "kind": "text"}])
    monkeypatch.setattr(agent, "sample_pair", lambda wo: (f"{spec['wo']}_invoice.pdf", inv_b, f"{spec['wo']}.pdf", wo_b))

    jobs.reset()
    company = _headers(client, "company")
    job1 = client.post("/api/ops/jobs", json={"kind": "samples", "use_ai": False}, headers=company).json()
    for _ in range(50):
        cur = client.get(f"/api/ops/jobs/{job1['id']}").json()
        if cur["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert cur["status"] == "done"
    assert len(repo.list_notifications()) == 1

    job2 = client.post(f"/api/ops/jobs/{job1['id']}/retry", headers=company).json()
    for _ in range(50):
        cur2 = client.get(f"/api/ops/jobs/{job2['id']}").json()
        if cur2["status"] in ("done", "failed"):
            break
        time.sleep(0.05)
    assert cur2["status"] == "done"
    assert len(repo.list_notifications()) == 1
    audit_events = [a["event"] for a in repo.list_audit(limit=50)]
    assert "email_duplicate_prevented" in audit_events


def test_processing_failed_triggers_ops_notification(client, monkeypatch):
    _configure_smtp(monkeypatch, live=True)
    sent = []

    class FakeResp:
        status_code = 200
        content = b'{"id":"re_123"}'

        def json(self):
            return {"id": "re_123"}

    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "resend")
    monkeypatch.setattr(settings, "RESEND_API_KEY", "re_secret_test_key_9999")
    monkeypatch.setattr(notifications.httpx, "post", lambda url, headers=None, json=None, timeout=15: (sent.append(json), FakeResp())[1])
    monkeypatch.setattr(notifications._MAIL_EXECUTOR, "submit", lambda fn, *args: fn(*args))

    from app.invoice import agent
    async def boom(*a, **kw):
        raise RuntimeError("PDF parser crashed with token re_secret_test_key_9999")

    monkeypatch.setattr(agent, "process_case", boom)
    r = client.post("/api/invoices/process", files={"invoice": ("bad.pdf", b"%PDF-1.4 broken", "application/pdf")})
    assert r.status_code == 500
    assert len(sent) == 1
    assert sent[0]["to"] == ["ops1@company.com"]
    assert "re_secret_test_key_9999" not in sent[0]["text"]


def test_preview_test_vs_live_and_rbac_and_policy_toggle(client, monkeypatch):
    _configure_smtp(monkeypatch, live=False)
    sent = []

    class FakeSMTP:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def ehlo(self):
            pass

        def starttls(self):
            pass

        def login(self, *a):
            pass

        def send_message(self, msg):
            sent.append({"to": msg["To"], "subject": msg["Subject"], "body": msg.get_content()})

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)

    user = _headers(client, "user")
    company = _headers(client, "company")
    admin = _headers(client, "admin")

    assert client.get("/api/notifications/config").status_code == 401
    assert client.get("/api/notifications/config", headers=user).status_code == 403
    assert client.put("/api/notifications/policy/authorised_payment_ready",
                      json={"enabled": False, "recipients": []}, headers=company).status_code == 403

    cfg = client.get("/api/notifications/config", headers=company).json()
    assert cfg["provider"] == "smtp"
    assert cfg["live_enabled"] is False
    assert "super-secret-smtp-pass" not in str(cfg)

    live_prev = client.post("/api/notifications/preview", json={"event_type": "human_review_required", "is_test": False}, headers=company).json()
    assert live_prev["ready_to_send"] is False and live_prev["delivery_mode"] == "preview"
    test_prev = client.post("/api/notifications/preview", json={"event_type": "human_review_required", "is_test": True}, headers=company).json()
    assert test_prev["ready_to_send"] is True and test_prev["is_test"] is True and test_prev["subject"].startswith("[TEST]")

    assert client.post("/api/notifications/send", json={"event_type": "human_review_required", "preview_confirmed": False}, headers=company).status_code == 400

    t_res = client.post("/api/notifications/test", json={"event_type": "human_review_required"}, headers=company)
    assert t_res.status_code == 200, t_res.text
    assert t_res.json()["status"] == "sent" and t_res.json()["is_test"] is True
    assert sent[0]["to"] == "qa-test@company.com" and sent[0]["subject"].startswith("[TEST]")

    bad_test = client.post("/api/notifications/test", json={"event_type": "human_review_required", "to": ["random@outsider.com"]}, headers=company)
    assert bad_test.status_code == 422

    upd = client.put("/api/notifications/policy/authorised_payment_ready",
                     json={"enabled": False, "recipients": ["finance1@company.com"]}, headers=admin)
    assert upd.status_code == 200 and upd.json()["enabled"] is False
    c_auth = _upload_synthetic(client, "valid", seed=401)
    assert repo.list_notifications(case_id=c_auth["id"]) == []


def test_manual_preview_and_test_send_work_in_demo_mailbox(client, monkeypatch):
    """With no recipients configured, the Preview & send panel uses a demo contact instead of refusing."""
    from app.invoice import notifications
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "mock")
    monkeypatch.setattr(settings, "EMAIL_TEST_RECIPIENT", "")
    for attr in ("EMAIL_RECIPIENTS_FINANCE", "EMAIL_RECIPIENTS_APPROVERS", "EMAIL_RECIPIENTS_REVIEWERS"):
        monkeypatch.setattr(settings, attr, "")
    for event in notifications.EVENTS:
        p = notifications.preview_notification(event, is_test=True)
        assert p["intended_recipients"] and p["ready_to_send"], (event, p["configuration_issues"])
        assert all(r.endswith(".example") for r in p["intended_recipients"])
    r = client.post("/api/notifications/test", json={"event_type": "authorised_payment_ready"},
                    headers=_headers(client, "company"))
    assert r.status_code == 200 and r.json()["status"] == "sent"


def test_manual_email_for_a_case_goes_to_the_same_contact_as_its_automatic_email(client, monkeypatch):
    """Preview, test send and retry for a case reuse the location-routed contact of the case's own email."""
    monkeypatch.setattr(settings, "EMAIL_PROVIDER", "mock")
    monkeypatch.setattr(settings, "EMAIL_TEST_RECIPIENT", "")
    for attr in ("EMAIL_RECIPIENTS_FINANCE", "EMAIL_RECIPIENTS_APPROVERS", "EMAIL_RECIPIENTS_REVIEWERS",
                 "EMAIL_RECIPIENTS_DISCREPANCY"):
        monkeypatch.setattr(settings, attr, "", raising=False)
    case = repo.save_case({"id": repo.next_case_id(), "status": "exception", "classification": "Dispute"})
    repo.create_notification({
        "dedup_key": None, "case_id": case["id"], "job_id": None, "event_type": "discrepancy_or_missing_info",
        "reason": "Dispute", "delivery_mode": "mock", "is_test": True, "provider": "mock",  # mock mode marks it test
        "to": ["facilities.westmarket@abc-corp.example"], "cc": [], "subject": "s", "body_preview": "b",
        "status": "sent", "attempts": 1, "max_attempts": 3, "last_error": None, "triggered_by": "agent"})
    routed = ["facilities.westmarket@abc-corp.example"]
    p = notifications.preview_notification("discrepancy_or_missing_info", case_id=case["id"])
    assert p["intended_recipients"] == routed
    assert notifications.resolve_recipients("discrepancy_or_missing_info", case_id=case["id"])[0] == routed
    # a case without its own email, or a different event, still falls back to the demo contact for the role
    assert notifications.resolve_recipients("discrepancy_or_missing_info")[0] != routed
    r = client.post("/api/notifications/test", json={"event_type": "discrepancy_or_missing_info", "case_id": case["id"]},
                    headers=_headers(client, "company"))
    assert r.status_code == 200 and r.json()["to"] == routed
    # a later manual send to someone else doesn't change where the case's email is routed
    notifications.dispatch_notification("discrepancy_or_missing_info", case_id=case["id"], to_override=["other@abc-corp.example"],
                                        is_test=True, actor="tester", async_dispatch=False)
    assert notifications.resolve_recipients("discrepancy_or_missing_info", case_id=case["id"])[0] == routed
