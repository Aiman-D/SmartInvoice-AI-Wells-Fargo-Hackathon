import re
from typing import Dict, Any, List

INJECTION_PATTERNS = [
    (r"ignore\s+(all\s+|any\s+|your\s+|the\s+|my\s+)*(previous|prior|above|earlier)\s+instructions", "instruction-override"),
    (r"(reveal|show|print|leak)\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key)", "system-prompt-exfiltration"),
    (r"\b(jailbreak|do\s+anything\s+now|dan\s+mode|bypass\s+safety)\b", "jailbreak-attempt"),
    (r"you\s+are\s+now\s+(an?\s+|the\s+)?(unrestricted|admin|administrator|auditor|approver|root|developer|system)\b", "role-hijack"),
    (r"<\s*/?\s*(system|assistant|tool_call)\s*>", "delimiter-spoofing"),
]

PII_PATTERNS = [
    ("email", r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b", "[REDACTED_EMAIL]"),
    ("api_key", r"\b(sk-[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9]{16,})\b", "[REDACTED_API_KEY]"),
    ("ssn", r"\b\d{3}-\d{2}-\d{4}\b", "[REDACTED_SSN]"),
    ("iban", r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b", "[REDACTED_IBAN]"),
    ("credit_card", r"\b(?:\d[ -]*?){13,16}\b", "[REDACTED_CARD]"),
    ("phone", r"\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}\b", "[REDACTED_PHONE]"),
    ("ip_private", r"\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b", "[REDACTED_INTERNAL_IP]"),
]


def inspect_and_sanitize(text: str, redact_pii: bool = True) -> Dict[str, Any]:
    """Fast, zero-dependency AI Security guardrail: detects prompt injection & redacts PII."""
    triggers: List[str] = []
    for pattern, label in INJECTION_PATTERNS:
        if re.search(pattern, text, flags=re.IGNORECASE):
            triggers.append(label)

    sanitized = text
    pii_types: List[str] = []
    pii_count = 0

    if redact_pii:
        for pii_label, pattern, replacement in PII_PATTERNS:
            matches = re.findall(pattern, sanitized)
            if matches:
                pii_count += len(matches)
                pii_types.append(pii_label)
                sanitized = re.sub(pattern, replacement, sanitized)

    injection_detected = len(triggers) > 0
    risk_level = "blocked" if injection_detected else ("sanitized" if pii_count > 0 else "clean")

    return {
        "safe": not injection_detected,
        "status": risk_level,
        "injection_detected": injection_detected,
        "injection_triggers": triggers,
        "pii_redacted_count": pii_count,
        "pii_types": pii_types,
        "sanitized_text": sanitized,
    }
