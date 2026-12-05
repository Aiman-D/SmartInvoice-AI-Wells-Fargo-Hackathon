"""Configurable end-to-end email notifications for SmartInvoice AI.

Supports SMTP, Resend HTTP API, and offline Mock mode (used in automated tests).
Secrets remain strictly in environment variables. Recipients are resolved ONLY from
configured policy/env allowlists (never extracted from invoice documents).
"""
from __future__ import annotations

import hashlib
import os
import re
import smtplib
import time
from concurrent.futures import ThreadPoolExecutor
from email.message import EmailMessage
from typing import Any, Optional

import httpx

from app.core.config import settings
from app.services import db
from app.services.audit import audit_log
from app.services.guardrails import PII_PATTERNS

from . import repository as repo

_EMAIL_RE = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")
_SYNTHETIC_DOMAINS = (".example", ".invalid", ".test", ".localhost")
_MAIL_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="email-worker")

EVENTS: dict[str, dict[str, Any]] = {
    "human_review_required": {
        "label": "Human review required",
        "description": "Invoice is classified as Need Review or Authorised awaiting human approval.",
        "toggle_attr": "EMAIL_NOTIFY_HUMAN_REVIEW",
        "recipient_attrs": ["EMAIL_RECIPIENTS_REVIEWERS", "EMAIL_RECIPIENTS_APPROVERS"],
    },
    "discrepancy_or_missing_info": {
        "label": "Discrepancy / missing info",
        "description": "Invoice is classified as Dispute or Work not done and needs resolution.",
        "toggle_attr": "EMAIL_NOTIFY_DISCREPANCY",
        "recipient_attrs": ["EMAIL_RECIPIENTS_DISCREPANCY"],
    },
    "authorised_payment_ready": {
        "label": "Authorised payment ready",
        "description": "Invoice is Authorised and its SAP payment request is ready.",
        "toggle_attr": "EMAIL_NOTIFY_AUTHORISED_PAYMENT",
        "recipient_attrs": ["EMAIL_RECIPIENTS_FINANCE"],
    },
    "processing_failed": {
        "label": "Processing failed",
        "description": "Invoice processing or a batch job failed and needs investigation.",
        "toggle_attr": "EMAIL_NOTIFY_PROCESSING_FAILED",
        "recipient_attrs": ["EMAIL_RECIPIENTS_OPS"],
    },
    "review_agent_draft": {
        "label": "Review agent draft",
        "description": "Approver sends a Review Agent draft to a configured vendor-liaison contact.",
        "toggle_attr": "EMAIL_NOTIFY_REVIEW_DRAFT",
        "recipient_attrs": ["EMAIL_RECIPIENTS_VENDOR_LIAISON", "EMAIL_RECIPIENTS_DISCREPANCY"],
    },
}


class NotificationError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def _has_crlf(value: str) -> bool:
    return "\r" in value or "\n" in value or "\x00" in value


def is_valid_email(addr: str) -> bool:
    s = (addr or "").strip()
    return bool(s) and not _has_crlf(s) and len(s) <= 254 and bool(_EMAIL_RE.match(s))


def _is_synthetic_email(addr: str) -> bool:
    low = (addr or "").strip().lower()
    return any(low.endswith(d) for d in _SYNTHETIC_DOMAINS)


def parse_recipients(raw: Any, strict: bool = False) -> list[str]:
    if raw is None:
        return []
    items = raw if isinstance(raw, list) else re.split(r"[,;]+", str(raw))
    out: list[str] = []
    for item in items:
        addr = str(item or "").strip()
        if not addr:
            continue
        if not is_valid_email(addr):
            if strict:
                raise NotificationError(422, f"Invalid email address: {addr!r}")
            continue
        if addr not in out:
            out.append(addr)
    return out


def sanitize_text(text: str, keep_urls: bool = True) -> str:
    """Redact PII/secrets from notification previews and error messages without mangling URLs."""
    s = str(text or "")
    for _label, pattern, replacement in PII_PATTERNS:
        s = re.sub(pattern, replacement, s)
    for secret in (settings.EMAIL_SMTP_PASSWORD, settings.RESEND_API_KEY, settings.JWT_SECRET):
        if secret and len(secret) >= 4 and secret in s:
            s = s.replace(secret, "[REDACTED_SECRET]")
    return s


def sanitize_error(exc: Exception) -> str:
    msg = sanitize_text(str(exc)).replace("\r", " ").replace("\n", " ").strip()
    return f"{type(exc).__name__}: {msg}"[:280] if msg else type(exc).__name__


def effective_provider() -> str:
    if settings.MOCK_MODE:
        return "mock"
    raw = (settings.EMAIL_PROVIDER or "mock").strip().lower()
    if raw in ("smtp", "resend", "mock"):
        return raw
    return "unconfigured"


def _is_test_runtime() -> bool:
    return bool(os.environ.get("PYTEST_CURRENT_TEST")) or settings.ENVIRONMENT.lower() == "test"


def get_policy() -> list[dict[str, Any]]:
    overrides = repo.get_policy_overrides()
    rows: list[dict[str, Any]] = []
    for event_type, meta in EVENTS.items():
        env_enabled = bool(getattr(settings, meta["toggle_attr"], True))
        env_recipients: list[str] = []
        for attr in meta["recipient_attrs"]:
            for addr in parse_recipients(getattr(settings, attr, "")):
                if addr not in env_recipients:
                    env_recipients.append(addr)
        ov = overrides.get(event_type)
        enabled = ov["enabled"] if ov is not None else env_enabled
        recipients = ov["recipients"] if (ov is not None and ov["recipients"]) else env_recipients
        rows.append({
            "event_type": event_type,
            "label": meta["label"],
            "description": meta["description"],
            "enabled": enabled,
            "recipients": recipients,
            "source": "policy_override" if ov is not None else "env",
            "updated_at": ov["updated_at"] if ov else None,
            "updated_by": ov["updated_by"] if ov else None,
        })
    return rows


def policy_for_event(event_type: str) -> dict[str, Any]:
    for row in get_policy():
        if row["event_type"] == event_type:
            return row
    raise NotificationError(400, f"Unknown notification event_type: {event_type}")


def update_policy(event_type: str, enabled: bool, recipients: list[str], actor: str) -> dict[str, Any]:
    if event_type not in EVENTS:
        raise NotificationError(400, f"Unknown notification event_type: {event_type}")
    cleaned = parse_recipients(recipients, strict=True)
    repo.save_policy_override(event_type, enabled, cleaned, actor)
    repo.audit_append(None, actor, "notification_policy_updated",
                      {"event_type": event_type, "enabled": bool(enabled), "recipient_count": len(cleaned)})
    audit_log.log("invoice", f"Notification policy updated for {event_type} by {actor}", actor)
    return policy_for_event(event_type)


def configured_test_recipients() -> list[str]:
    out = parse_recipients(settings.EMAIL_TEST_RECIPIENT)
    for row in get_policy():
        for addr in row["recipients"]:
            if addr not in out:
                out.append(addr)
    return out


# Demo mailbox only: who gets each event when nothing is configured (synthetic .example contacts).
_MOCK_DEFAULT_ROLE = {
    "human_review_required": "Facilities Manager",
    "discrepancy_or_missing_info": "Facilities Coordinator",
    "authorised_payment_ready": "AP Processor",
    "processing_failed": "AP Processor",
    "review_agent_draft": "AP Processor",
}


def _mock_default_recipients(event_type: str) -> list[str]:
    from .reference import contacts_for
    found = contacts_for(_MOCK_DEFAULT_ROLE.get(event_type, "AP Processor")) or contacts_for("AP Processor")
    return [found[0]["email"]] if found else []


def _case_recipients(case_id: Optional[str], event_type: str) -> list[str]:
    """Who this case's own automatic email for the event went to (routed by location), if it sent one."""
    if not case_id:
        return []
    sent = [n for n in repo.list_notifications(case_id=case_id, limit=50)  # newest first
            if n["event_type"] == event_type and n.get("to")]
    return list(sent[-1]["to"]) if sent else []  # the oldest one is the case's own automatic email


def resolve_recipients(event_type: str, fallback_mock: Optional[list[str]] = None,
                       preferred_attr: Optional[str] = None, case_id: Optional[str] = None) -> tuple[list[str], str]:
    """Return (recipients, source) using configured policy/env recipients only in live mode.
    In mock/test mode only, falls back to synthetic .example contacts if none are configured: first the
    contact this case's own email went to, so a manual preview or resend matches the automatic one."""
    pol = policy_for_event(event_type)
    if pol["source"] == "env" and preferred_attr:
        pref = parse_recipients(getattr(settings, preferred_attr, ""))
        if pref:
            return pref, "configured"
    if pol["recipients"]:
        return list(pol["recipients"]), "configured"
    if effective_provider() == "mock":
        valid_mock = [a for a in parse_recipients(fallback_mock or _case_recipients(case_id, event_type)
                                                  or _mock_default_recipients(event_type)) if a]
        if valid_mock:
            return valid_mock, "mock_synthetic"
    return [], "missing"


def check_readiness(recipients: list[str], is_test: bool, preview_confirmed: bool = True) -> tuple[bool, list[str]]:
    provider = effective_provider()
    issues: list[str] = []
    if provider == "mock":
        if not recipients:
            issues.append("No recipients resolved for notification.")
        return (len(issues) == 0), issues

    if provider == "unconfigured":
        issues.append("Email provider is not configured (set EMAIL_PROVIDER=smtp or resend in .env).")
    elif provider == "smtp":
        if not settings.EMAIL_SMTP_HOST.strip():
            issues.append("EMAIL_SMTP_HOST is not configured.")
        if not is_valid_email(settings.EMAIL_FROM_ADDRESS):
            issues.append("EMAIL_FROM_ADDRESS is missing or invalid.")
        if settings.EMAIL_SMTP_USERNAME.strip() and not settings.EMAIL_SMTP_PASSWORD:
            issues.append("EMAIL_SMTP_PASSWORD is missing for SMTP authentication.")
    elif provider == "resend":
        if not settings.RESEND_API_KEY.strip():
            issues.append("RESEND_API_KEY is not configured.")
        if not is_valid_email(settings.EMAIL_FROM_ADDRESS):
            issues.append("EMAIL_FROM_ADDRESS is missing or invalid.")

    if not recipients:
        issues.append("No configured recipients for this notification event.")
    elif any(_is_synthetic_email(r) for r in recipients):
        issues.append("Synthetic .example addresses cannot be used with a live email provider; configure real recipients.")

    if not is_test:
        if not settings.EMAIL_LIVE_ENABLED:
            issues.append("Live email sending is disabled (set EMAIL_LIVE_ENABLED=true after previewing).")
        if not preview_confirmed:
            issues.append("Preview confirmation is required before live sending.")

    return (len(issues) == 0), issues


def get_public_config() -> dict[str, Any]:
    provider = effective_provider()
    creds_ok, cred_issues = _provider_credential_status(provider)
    return {
        "provider": provider,
        "live_enabled": bool(settings.EMAIL_LIVE_ENABLED),
        "credentials_configured": creds_ok,
        "configuration_issues": cred_issues,
        "from_address": settings.EMAIL_FROM_ADDRESS if is_valid_email(settings.EMAIL_FROM_ADDRESS) else "",
        "from_name": settings.EMAIL_FROM_NAME,
        "smtp_host": settings.EMAIL_SMTP_HOST if provider == "smtp" else "",
        "smtp_port": settings.EMAIL_SMTP_PORT if provider == "smtp" else None,
        "smtp_use_tls": bool(settings.EMAIL_SMTP_USE_TLS) if provider == "smtp" else None,
        "max_retries": int(settings.EMAIL_MAX_RETRIES),
        "test_recipient": settings.EMAIL_TEST_RECIPIENT.strip(),
        "allowed_test_recipients": configured_test_recipients(),
        "policy": get_policy(),
    }


def _provider_credential_status(provider: str) -> tuple[bool, list[str]]:
    if provider == "mock":
        return True, []
    issues: list[str] = []
    if provider == "unconfigured":
        issues.append("EMAIL_PROVIDER is unconfigured.")
    elif provider == "smtp":
        if not settings.EMAIL_SMTP_HOST.strip():
            issues.append("EMAIL_SMTP_HOST is missing.")
        if not is_valid_email(settings.EMAIL_FROM_ADDRESS):
            issues.append("EMAIL_FROM_ADDRESS is missing or invalid.")
        if settings.EMAIL_SMTP_USERNAME.strip() and not settings.EMAIL_SMTP_PASSWORD:
            issues.append("EMAIL_SMTP_PASSWORD is missing.")
    elif provider == "resend":
        if not settings.RESEND_API_KEY.strip():
            issues.append("RESEND_API_KEY is missing.")
        if not is_valid_email(settings.EMAIL_FROM_ADDRESS):
            issues.append("EMAIL_FROM_ADDRESS is missing or invalid.")
    return (len(issues) == 0), issues


def _case_summary_fields(case: Optional[dict]) -> dict[str, Any]:
    if not case:
        return {"case_id": None, "invoice_number": "n/a", "wo_number": "n/a", "total": "n/a",
                "classification": "n/a", "status": "n/a", "rationale": ""}
    inv_f = (case.get("invoice") or {}).get("fields") or {}
    wo_f = (case.get("work_order") or {}).get("fields") or {}
    inv_no = (inv_f.get("invoice_number") or {}).get("value") or "(unreadable)"
    wo_no = (wo_f.get("wo_number") or {}).get("value") or (inv_f.get("wo_reference") or {}).get("value") or "(unknown)"
    total_val = (inv_f.get("total") or {}).get("value")
    total_str = f"${float(total_val):,.2f}" if isinstance(total_val, (int, float)) else str(total_val or "n/a")
    return {
        "case_id": case.get("id"),
        "invoice_number": str(inv_no),
        "wo_number": str(wo_no),
        "total": total_str,
        "classification": case.get("classification") or "n/a",
        "status": case.get("status") or "n/a",
        "rationale": sanitize_text(str(case.get("rationale") or "")),
    }


def build_event_message(event_type: str, case: Optional[dict] = None, extra: Optional[dict] = None,
                        custom_subject: Optional[str] = None, custom_body: Optional[str] = None,
                        is_test: bool = False) -> dict[str, str]:
    info = _case_summary_fields(case)
    extra = extra or {}
    cid = info["case_id"] or extra.get("job_id") or "SYSTEM"

    if event_type == "human_review_required":
        if info["classification"] == "Authorised":
            reason = f"Authorised invoice ({info['total']}) requires human approval before SAP submission."
            reasons = (case or {}).get("decision", {}).get("reasons") or [reason]
            subject = f"[{cid}] Approval required: invoice {info['invoice_number']} ({info['total']})"
            body = (
                f"Case {cid} is Authorised ({info['total']}) but cannot be paid straight through.\n\n"
                "Reasons:\n- " + "\n- ".join(sanitize_text(r) for r in reasons) +
                "\n\nA payment request is drafted and waits for your approval in the SmartInvoice review queue. "
                "Nothing has been sent to SAP."
            )
        else:
            reason = f"Classification is Need Review: {info['rationale'][:180] or 'ambiguous or unreadable evidence.'}"
            subject = f"[{cid}] Invoice {info['invoice_number']} / {info['wo_number']}: Need Review - action required"
            body = _exception_body(case, info, extra.get("reply_url"))
    elif event_type == "discrepancy_or_missing_info":
        reason = f"Classification is {info['classification']}: {info['rationale'][:180] or 'discrepancy or missing work evidence.'}"
        subject = f"[{cid}] Invoice {info['invoice_number']} / {info['wo_number']}: {info['classification']} - action required"
        body = _exception_body(case, info, extra.get("reply_url"))
    elif event_type == "authorised_payment_ready":
        pr = (case or {}).get("payment_request") or {}
        pr_id = pr.get("paymentRequestId") or "PR-pending"
        sap_id = ((case or {}).get("sap_submission") or {}).get("id") or "pending"
        reason = f"Invoice classified Authorised and payment request {pr_id} ({info['total']}) is ready."
        subject = f"[{cid}] Payment request {pr_id} ready: invoice {info['invoice_number']} ({info['total']})"
        body = (
            f"Case: {cid}\n"
            f"Invoice: {info['invoice_number']} ({info['total']})\n"
            f"Work order: {info['wo_number']}\n"
            f"Classification: Authorised\n"
            f"Payment Request ID: {pr_id}\n"
            f"SAP Reference: {sap_id}\n\n"
            f"Rationale: {info['rationale']}\n\n"
            "This notification contains high-level payment readiness metadata only."
        )
    elif event_type == "processing_failed":
        err = sanitize_text(str(extra.get("error_summary") or "Processing failed with an unexpected error."))[:240]
        job_id = extra.get("job_id")
        ref_label = job_id or cid
        reason = f"Processing failure on {ref_label}: {err}"
        subject = f"[{ref_label}] Processing failed - investigation required"
        body = (
            f"Target: {ref_label}\n"
            f"Source: {extra.get('source') or 'invoice_pipeline'}\n"
            f"Failure summary: {err}\n\n"
            "Please inspect the application audit log and retry after resolving the issue."
        )
    elif event_type == "review_agent_draft":
        reason = f"Approver initiated vendor communication for {cid} ({info['classification']})."
        subject = custom_subject or f"Invoice {cid}: review follow-up"
        body = custom_body or ((case or {}).get("investigation") or {}).get("vendor_message") or "Please review this invoice."
    else:
        raise NotificationError(400, f"Unsupported event_type: {event_type}")

    if custom_subject and event_type != "review_agent_draft":
        subject = custom_subject
    if custom_body and event_type != "review_agent_draft":
        body = custom_body

    subject = sanitize_text(subject).replace("\r", " ").replace("\n", " ").strip()[:200]
    body = sanitize_text(body).strip()[:4000]
    if is_test:
        if not subject.startswith("[TEST]"):
            subject = f"[TEST] {subject}"[:200]
        banner = "*** TEST NOTIFICATION — NO LIVE ACTION REQUIRED ***\n\n"
        if not body.startswith("*** TEST NOTIFICATION"):
            body = banner + body

    return {"reason": sanitize_text(reason)[:300], "subject": subject, "body": body}


def _exception_body(case: Optional[dict], info: dict[str, Any], reply_url: Optional[str]) -> str:
    cid = info["case_id"] or "CASE"
    label = info["classification"]
    checks = [c for c in ((case or {}).get("checks") or []) if c.get("status") != "PASS"]
    lines = [
        f"Case: {cid}",
        f"Invoice: {info['invoice_number']} ({info['total']})",
        f"Work order: {info['wo_number']}",
        f"Classification: {label}",
        "",
        "Why this invoice was not paid automatically:",
    ]
    for c in checks:
        found = "; ".join(
            f"{e.get('doc')}.{e.get('field')} = {sanitize_text(str(e.get('value')))}"
            for e in (c.get("evidence") or [])[:3]
        )
        lines.append(f"- {c['name']} [{c['status']}]: {sanitize_text(c['reason'])}" + (f" (found: {found})" if found else ""))
    if not checks and info["rationale"]:
        lines.append(f"- {info['rationale']}")
    lines += [
        "",
        "Required action:",
        {
            "Work not done": "Confirm with the vendor whether the work was performed. Do not pay until evidence is supplied.",
            "Dispute": "Contact the vendor to correct or credit the invoice so billed work matches the work order.",
            "Need Review": "Provide the missing or clarified information (or a legible copy) so the case can be re-assessed.",
        }.get(label, "Review the case in the exception queue."),
    ]
    if reply_url:
        lines += ["", f"Vendor reply link (single use, valid 7 days). Upload a corrected invoice or explain the discrepancy: {reply_url}"]
    lines += ["", "This message was drafted by the SmartInvoice agent. Document text was treated as data only."]
    return "\n".join(lines)


def preview_notification(event_type: str, case_id: Optional[str] = None, is_test: bool = False,
                         to_override: Optional[list[str]] = None, custom_subject: Optional[str] = None,
                         custom_body: Optional[str] = None, extra: Optional[dict] = None) -> dict[str, Any]:
    pol = policy_for_event(event_type)
    case = repo.get_case(case_id) if case_id else None
    if case_id and not case:
        raise NotificationError(404, f"Case {case_id} not found")
    msg = build_event_message(event_type, case=case, extra=extra, custom_subject=custom_subject,
                              custom_body=custom_body, is_test=is_test)
    if to_override:
        allowed = set(configured_test_recipients() if is_test else pol["recipients"])
        requested = parse_recipients(to_override, strict=True)
        if not is_test and allowed and not set(requested).issubset(allowed):
            raise NotificationError(422, "Live recipients must belong to the configured policy allowlist.")
        if is_test and allowed and not set(requested).issubset(allowed):
            raise NotificationError(422, "Test recipient must be configured in EMAIL_TEST_RECIPIENT or policy recipients.")
        recipients, src = requested, "configured"
    else:
        if is_test and settings.EMAIL_TEST_RECIPIENT.strip():
            recipients = parse_recipients(settings.EMAIL_TEST_RECIPIENT)
            src = "configured_test"
        else:
            recipients, src = resolve_recipients(event_type, case_id=case_id)
    provider = effective_provider()
    ready, issues = check_readiness(recipients, is_test=is_test, preview_confirmed=True)
    mode = "mock" if provider == "mock" else ("test" if is_test else ("live" if ready else "preview"))
    return {
        "event_type": event_type,
        "event_label": pol["label"],
        "policy_enabled": pol["enabled"],
        "reason": msg["reason"],
        "intended_recipients": recipients,
        "recipient_source": src,
        "cc": [],
        "subject": msg["subject"],
        "body": msg["body"],
        "is_test": is_test,
        "delivery_mode": mode,
        "provider": provider,
        "ready_to_send": bool(pol["enabled"] and ready),
        "configuration_issues": ([] if pol["enabled"] else ["Notification event is disabled by policy."]) + issues,
    }


def _deliver_smtp(to_addrs: list[str], cc_addrs: list[str], subject: str, body: str) -> str:
    if _is_test_runtime() and smtplib.SMTP.__module__ == "smtplib" and not os.environ.get("ALLOW_REAL_EMAIL_IN_TESTS"):
        raise RuntimeError("Live SMTP socket blocked during automated tests.")
    msg = EmailMessage()
    from_hdr = f"{settings.EMAIL_FROM_NAME} <{settings.EMAIL_FROM_ADDRESS}>" if settings.EMAIL_FROM_NAME else settings.EMAIL_FROM_ADDRESS
    msg["From"] = from_hdr
    msg["To"] = ", ".join(to_addrs)
    if cc_addrs:
        msg["Cc"] = ", ".join(cc_addrs)
    msg["Subject"] = subject
    msg.set_content(body)

    timeout = max(2, int(settings.EMAIL_TIMEOUT_SECONDS))
    if settings.EMAIL_SMTP_USE_SSL:
        with smtplib.SMTP_SSL(settings.EMAIL_SMTP_HOST, int(settings.EMAIL_SMTP_PORT), timeout=timeout) as srv:
            if settings.EMAIL_SMTP_USERNAME:
                srv.login(settings.EMAIL_SMTP_USERNAME, settings.EMAIL_SMTP_PASSWORD)
            srv.send_message(msg)
    else:
        with smtplib.SMTP(settings.EMAIL_SMTP_HOST, int(settings.EMAIL_SMTP_PORT), timeout=timeout) as srv:
            srv.ehlo()
            if settings.EMAIL_SMTP_USE_TLS:
                srv.starttls()
                srv.ehlo()
            if settings.EMAIL_SMTP_USERNAME:
                srv.login(settings.EMAIL_SMTP_USERNAME, settings.EMAIL_SMTP_PASSWORD)
            srv.send_message(msg)
    return f"smtp-{int(time.time())}"


def _deliver_resend(to_addrs: list[str], cc_addrs: list[str], subject: str, body: str) -> str:
    if _is_test_runtime() and httpx.post.__module__.startswith("httpx") and not os.environ.get("ALLOW_REAL_EMAIL_IN_TESTS"):
        raise RuntimeError("Live Resend HTTP request blocked during automated tests.")
    from_hdr = f"{settings.EMAIL_FROM_NAME} <{settings.EMAIL_FROM_ADDRESS}>" if settings.EMAIL_FROM_NAME else settings.EMAIL_FROM_ADDRESS
    payload: dict[str, Any] = {"from": from_hdr, "to": to_addrs, "subject": subject, "text": body}
    if cc_addrs:
        payload["cc"] = cc_addrs
    resp = httpx.post(
        "https://api.resend.com/emails",
        headers={"Authorization": f"Bearer {settings.RESEND_API_KEY}", "Content-Type": "application/json"},
        json=payload,
        timeout=max(2, int(settings.EMAIL_TIMEOUT_SECONDS)),
    )
    if resp.status_code >= 400:
        raise RuntimeError(f"Resend HTTP {resp.status_code}")
    data = resp.json() if resp.content else {}
    return str(data.get("id") or f"resend-{int(time.time())}")


def _deliver_via_provider(provider: str, to_addrs: list[str], cc_addrs: list[str], subject: str, body: str) -> str:
    if provider == "smtp":
        return _deliver_smtp(to_addrs, cc_addrs, subject, body)
    if provider == "resend":
        return _deliver_resend(to_addrs, cc_addrs, subject, body)
    raise RuntimeError(f"Unsupported provider: {provider}")


def _attempt_delivery(notification_id: str, actor: str, is_retry: bool = False) -> dict[str, Any]:
    row = repo.get_notification(notification_id)
    if not row:
        raise NotificationError(404, f"Notification {notification_id} not found")
    attempts = int(row.get("attempts") or 0) + 1
    try:
        msg_id = _deliver_via_provider(row["provider"], row["to"], row["cc"], row["subject"], row["body_preview"])
        mail = repo.add_email(
            row.get("case_id"), ", ".join(row["to"]), row["cc"], row["subject"], row["body_preview"]
        )
        updated = repo.update_notification(
            notification_id, status="sent", attempts=attempts, last_error=None,
            provider_message_id=msg_id or mail["id"], sent_at=mail["sent_at"],
        )
        repo.audit_append(row.get("case_id"), actor, "email_sent", {
            "notification_id": notification_id, "event_type": row["event_type"],
            "to": row["to"], "mode": row["delivery_mode"], "is_test": row["is_test"],
            "provider": row["provider"], "attempts": attempts, "retry": is_retry,
        })
        audit_log.log("invoice", f"Notification {notification_id} sent ({row['event_type']})", actor, "info")
        return updated
    except Exception as exc:  # noqa: BLE001
        err = sanitize_error(exc)
        updated = repo.update_notification(notification_id, status="failed", attempts=attempts, last_error=err)
        repo.audit_append(row.get("case_id"), actor, "email_failed", {
            "notification_id": notification_id, "event_type": row["event_type"],
            "to": row["to"], "mode": row["delivery_mode"], "provider": row["provider"],
            "attempts": attempts, "error": err,
        })
        audit_log.log("invoice", f"Notification {notification_id} failed ({row['event_type']}): {err}", actor, "warning")
        return updated


def _background_deliver_with_retries(notification_id: str, actor: str, retry_delay: float = 0.5) -> None:
    row = repo.get_notification(notification_id)
    if not row:
        return
    max_attempts = max(1, int(row.get("max_attempts") or settings.EMAIL_MAX_RETRIES))
    for attempt in range(1, max_attempts + 1):
        res = _attempt_delivery(notification_id, actor, is_retry=(attempt > 1))
        if res["status"] == "sent":
            return
        if attempt < max_attempts and retry_delay > 0:
            time.sleep(retry_delay * attempt)


def make_dedup_key(*parts: Any) -> str:
    raw = "|".join(str(p or "") for p in parts)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:32]


def dispatch_notification(
    event_type: str,
    *,
    case: Optional[dict] = None,
    case_id: Optional[str] = None,
    job_id: Optional[str] = None,
    extra: Optional[dict] = None,
    to_override: Optional[list[str]] = None,
    cc_override: Optional[list[str]] = None,
    fallback_mock_to: Optional[list[str]] = None,
    fallback_mock_cc: Optional[list[str]] = None,
    preferred_attr: Optional[str] = None,
    custom_subject: Optional[str] = None,
    custom_body: Optional[str] = None,
    is_test: bool = False,
    preview_confirmed: bool = True,
    dedup_key: Optional[str] = None,
    actor: str = "agent",
    async_dispatch: bool = True,
    sync_mock_mailbox: bool = True,
) -> dict[str, Any]:
    pol = policy_for_event(event_type)
    cid = case_id or (case or {}).get("id")
    if not pol["enabled"] and not is_test:
        return {"id": None, "case_id": cid, "job_id": job_id, "event_type": event_type,
                "status": "skipped_policy", "deduplicated": False, "to": [], "cc": [],
                "reason": f"Disabled by notification policy ({event_type}).", "is_test": False,
                "delivery_mode": "preview", "provider": effective_provider()}

    if dedup_key:
        existing = repo.get_active_notification_by_dedup(dedup_key)
        if existing:
            repo.audit_append(cid, actor, "email_duplicate_prevented", {
                "existing_notification_id": existing["id"], "event_type": event_type, "dedup_key": dedup_key[:12],
            })
            return {**existing, "deduplicated": True}

    if to_override is not None:
        to_addrs = parse_recipients(to_override, strict=True)
    else:
        to_addrs, _ = resolve_recipients(event_type, fallback_mock=fallback_mock_to, preferred_attr=preferred_attr,
                                         case_id=cid)

    provider = effective_provider()
    cc_addrs = parse_recipients(cc_override) if cc_override is not None else (
        parse_recipients(fallback_mock_cc) if provider == "mock" and not pol["recipients"] else []
    )
    msg = build_event_message(event_type, case=case, extra=extra, custom_subject=custom_subject,
                              custom_body=custom_body, is_test=is_test)
    if _has_crlf(msg["subject"]):
        raise NotificationError(422, "Invalid newline characters in email subject.")

    ready, issues = check_readiness(to_addrs, is_test=is_test, preview_confirmed=preview_confirmed)
    mode = "mock" if provider == "mock" else ("test" if is_test else ("live" if ready else "preview"))
    max_attempts = max(1, int(settings.EMAIL_MAX_RETRIES))

    if not ready:
        err = "; ".join(issues)
        rec = repo.create_notification({
            "dedup_key": None,
            "case_id": cid, "job_id": job_id, "event_type": event_type, "reason": msg["reason"],
            "delivery_mode": mode, "is_test": is_test, "provider": provider,
            "to": to_addrs, "cc": cc_addrs, "subject": msg["subject"], "body_preview": msg["body"],
            "status": "not_configured", "attempts": 0, "max_attempts": max_attempts,
            "last_error": err, "triggered_by": actor,
        })
        repo.audit_append(cid, actor, "email_not_configured", {
            "notification_id": rec["id"], "event_type": event_type, "reason": err, "provider": provider,
        })
        return {**rec, "deduplicated": False}

    if provider == "mock":
        mail = None
        if sync_mock_mailbox:
            mail = repo.add_email(cid, to_addrs[0], cc_addrs, msg["subject"], msg["body"])
        try:
            rec = repo.create_notification({
                "dedup_key": dedup_key, "case_id": cid, "job_id": job_id, "event_type": event_type,
                "reason": msg["reason"], "delivery_mode": "mock", "is_test": True, "provider": "mock",
                "to": to_addrs, "cc": cc_addrs, "subject": msg["subject"], "body_preview": msg["body"],
                "status": "sent", "attempts": 1, "max_attempts": max_attempts,
                "provider_message_id": mail["id"] if mail else None,
                "triggered_by": actor, "sent_at": mail["sent_at"] if mail else repo.now(),
            })
        except db.IntegrityError:
            existing = repo.get_active_notification_by_dedup(dedup_key) if dedup_key else None
            if existing:
                return {**existing, "deduplicated": True}
            raise
        repo.audit_append(cid, actor, "email_sent", {
            "notification_id": rec["id"], "mail_id": rec["provider_message_id"],
            "to": to_addrs[0], "kind": event_type, "subject": msg["subject"], "mode": "mock", "is_test": True,
        })
        return {**rec, "deduplicated": False}

    try:
        rec = repo.create_notification({
            "dedup_key": dedup_key, "case_id": cid, "job_id": job_id, "event_type": event_type,
            "reason": msg["reason"], "delivery_mode": "test" if is_test else "live", "is_test": is_test,
            "provider": provider, "to": to_addrs, "cc": cc_addrs, "subject": msg["subject"],
            "body_preview": msg["body"], "status": "pending", "attempts": 0,
            "max_attempts": max_attempts, "triggered_by": actor,
        })
    except db.IntegrityError:
        existing = repo.get_active_notification_by_dedup(dedup_key) if dedup_key else None
        if existing:
            return {**existing, "deduplicated": True}
        raise

    if async_dispatch:
        _MAIL_EXECUTOR.submit(_background_deliver_with_retries, rec["id"], actor)
        return {**rec, "deduplicated": False}
    return {**_attempt_delivery(rec["id"], actor), "deduplicated": False}


def retry_notification(notification_id: str, actor: str, preview_confirmed: bool = True) -> dict[str, Any]:
    row = repo.get_notification(notification_id)
    if not row:
        raise NotificationError(404, f"Notification {notification_id} not found")
    if row["status"] in ("sent", "pending"):
        raise NotificationError(409, "Duplicate send prevented: notification was already sent or is pending.")
    if int(row.get("attempts") or 0) >= int(row.get("max_attempts") or settings.EMAIL_MAX_RETRIES):
        raise NotificationError(409, f"Maximum retry attempts ({row.get('max_attempts')}) reached.")

    to_addrs = row["to"]
    if not to_addrs:
        to_addrs, _ = resolve_recipients(row["event_type"], case_id=row.get("case_id"))
        if to_addrs:
            row = repo.update_notification(notification_id, to=to_addrs) or row

    provider = effective_provider()
    ready, issues = check_readiness(to_addrs, is_test=bool(row["is_test"]), preview_confirmed=preview_confirmed)
    if not ready:
        err = "; ".join(issues)
        repo.update_notification(notification_id, status="not_configured", provider=provider, last_error=err)
        raise NotificationError(422, err)

    if provider == "mock":
        mail = repo.add_email(row.get("case_id"), to_addrs[0], row["cc"], row["subject"], row["body_preview"])
        updated = repo.update_notification(
            notification_id, status="sent", provider="mock", delivery_mode="mock", is_test=True,
            attempts=int(row.get("attempts") or 0) + 1, last_error=None,
            provider_message_id=mail["id"], sent_at=mail["sent_at"],
        )
        repo.audit_append(row.get("case_id"), actor, "email_retried", {
            "notification_id": notification_id, "status": "sent", "mode": "mock",
        })
        return updated

    repo.update_notification(notification_id, provider=provider,
                             delivery_mode="test" if row["is_test"] else "live", status="pending")
    return _attempt_delivery(notification_id, actor, is_retry=True)


def notify_processing_failed(target_id: str, error_summary: str, actor: str = "system",
                             case_id: Optional[str] = None, job_id: Optional[str] = None,
                             source: str = "invoice_pipeline", dedup_key: Optional[str] = None) -> dict[str, Any]:
    return dispatch_notification(
        "processing_failed",
        case_id=case_id,
        job_id=job_id,
        extra={"job_id": job_id or target_id, "error_summary": error_summary, "source": source},
        fallback_mock_to=["ap.processing@abc-corp.example"] if effective_provider() == "mock" else None,
        dedup_key=dedup_key,
        actor=actor,
        async_dispatch=(effective_provider() != "mock"),
        sync_mock_mailbox=True,
    )
