from datetime import datetime, timezone
from typing import List, Dict, Any
import uuid

from app.services.db import db_session

SEED_AUDIT = [
    (
        "AUD-1001",
        "rbac",
        "info",
        "admin@demo.dev",
        "RBAC policy initialised (customer, fraud analyst, risk & compliance admin)",
        "2026-11-27T08:00:00+00:00",
    ),
    (
        "AUD-1002",
        "guardrail",
        "warning",
        "guardrail-shield",
        "Redacted 2 PII items (card number, email) before sending an alert to the LLM",
        "2026-11-27T08:42:00+00:00",
    ),
    (
        "AUD-1003",
        "agent",
        "success",
        "company@demo.dev",
        "Analyst approved agent action: hold wires on REC-1041 and open fraud case",
        "2026-11-27T09:10:00+00:00",
    ),
]


class AuditTrail:
    """SQLite-backed audit log for Admin Console & AI Security governance."""

    def __init__(self):
        self._ensure_seeded()

    def _ensure_seeded(self) -> None:
        with db_session() as conn:
            count = conn.execute("SELECT COUNT(*) FROM audit_events").fetchone()[0]
            if count == 0:
                conn.executemany(
                    "INSERT OR IGNORE INTO audit_events (id, category, severity, actor, action, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
                    SEED_AUDIT,
                )

    def log(self, category: str, action: str, actor: str = "system", severity: str = "info") -> Dict[str, Any]:
        evt = {
            "id": f"AUD-{uuid.uuid4().hex[:6].upper()}",
            "category": category,
            "severity": severity,
            "actor": actor,
            "action": action,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        with db_session() as conn:
            conn.execute(
                "INSERT INTO audit_events (id, category, severity, actor, action, timestamp) VALUES (?, ?, ?, ?, ?, ?)",
                (evt["id"], evt["category"], evt["severity"], evt["actor"], evt["action"], evt["timestamp"]),
            )
        return evt

    def list_events(self, limit: int = 30) -> List[Dict[str, Any]]:
        self._ensure_seeded()
        with db_session() as conn:
            rows = conn.execute(
                "SELECT id, category, severity, actor, action, timestamp FROM audit_events ORDER BY timestamp DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(r) for r in rows]


audit_log = AuditTrail()
