"""SQLite persistence for UC05 cases, stored documents, the mock mailbox and mock SAP requests."""
from __future__ import annotations

import hashlib
import json
import re
import secrets
from datetime import datetime, timezone
from typing import Optional

from app.services.db import db_session

from . import reference

SCHEMA = """
CREATE TABLE IF NOT EXISTS invoice_cases (
    id TEXT PRIMARY KEY, wo_number TEXT, invoice_number TEXT, status TEXT, classification TEXT,
    route TEXT, confidence REAL, amount REAL, data_json TEXT NOT NULL, created_at TEXT, updated_at TEXT,
    vendor_id TEXT, vendor_name TEXT, source TEXT);
CREATE TABLE IF NOT EXISTS case_documents (
    case_id TEXT, doc TEXT, filename TEXT, data BLOB, PRIMARY KEY (case_id, doc));
CREATE TABLE IF NOT EXISTS mailbox (
    id TEXT PRIMARY KEY, case_id TEXT, to_addr TEXT, cc TEXT, bcc TEXT, subject TEXT, body TEXT, sent_at TEXT);
CREATE TABLE IF NOT EXISTS sap_requests (
    id TEXT PRIMARY KEY, case_id TEXT, payload_json TEXT, status TEXT, submitted_at TEXT, idempotency_key TEXT);
CREATE TABLE IF NOT EXISTS case_audit (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, ts TEXT, actor TEXT, event TEXT, detail_json TEXT,
    prev_hash TEXT, hash TEXT);
CREATE TABLE IF NOT EXISTS file_hashes (
    sha256 TEXT, case_id TEXT, doc TEXT, PRIMARY KEY (sha256, case_id, doc));
CREATE TABLE IF NOT EXISTS vendor_tokens (
    token_hash TEXT PRIMARY KEY, case_id TEXT, created_at TEXT, expires_at TEXT, used_at TEXT);
CREATE TABLE IF NOT EXISTS email_notifications (
    id TEXT PRIMARY KEY, dedup_key TEXT, case_id TEXT, job_id TEXT, event_type TEXT NOT NULL,
    reason TEXT NOT NULL, delivery_mode TEXT NOT NULL, is_test INTEGER NOT NULL DEFAULT 0,
    provider TEXT NOT NULL, to_addrs TEXT NOT NULL, cc_addrs TEXT NOT NULL, subject TEXT NOT NULL,
    body_preview TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3, last_error TEXT, provider_message_id TEXT,
    triggered_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, sent_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS idx_email_notifications_active_dedup
    ON email_notifications(dedup_key) WHERE dedup_key IS NOT NULL AND status IN ('pending', 'sent');
CREATE TABLE IF NOT EXISTS notification_policy (
    event_type TEXT PRIMARY KEY, enabled INTEGER NOT NULL, recipients_json TEXT NOT NULL,
    updated_at TEXT NOT NULL, updated_by TEXT);
CREATE TABLE IF NOT EXISTS approver_lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, actor TEXT, case_id TEXT, vendor_id TEXT,
    signature TEXT NOT NULL, from_cls TEXT, to_cls TEXT, direction TEXT NOT NULL, note TEXT,
    active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS learning_settings (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT);
CREATE TABLE IF NOT EXISTS job_runs (
    id TEXT PRIMARY KEY, root_job_id TEXT, kind TEXT NOT NULL, status TEXT NOT NULL, actor TEXT,
    created_at TEXT, started_at TEXT, finished_at TEXT, duration_s REAL, total INTEGER, done INTEGER,
    failed INTEGER, workers INTEGER, throughput_per_min REAL, p50_ms REAL, p95_ms REAL, accuracy REAL,
    stp_rate REAL, error TEXT, params_json TEXT, input_tokens INTEGER, output_tokens INTEGER,
    llm_calls INTEGER, tokens_json TEXT);
"""


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _conn():
    cm = db_session()
    conn = cm.__enter__()
    conn.executescript(SCHEMA)
    try:  # databases created before idempotency keys existed
        conn.execute("ALTER TABLE sap_requests ADD COLUMN idempotency_key TEXT")
    except Exception:  # noqa: BLE001 - column already there
        pass
    try:  # databases created before mailbox BCC existed
        conn.execute("ALTER TABLE mailbox ADD COLUMN bcc TEXT")
    except Exception:  # noqa: BLE001 - column already there
        pass
    for col in ("vendor_id", "vendor_name", "source"):  # databases created before vendor spending existed
        try:
            conn.execute(f"ALTER TABLE invoice_cases ADD COLUMN {col} TEXT")  # noqa: S608 - fixed names
        except Exception:  # noqa: BLE001 - column already there
            pass
    for col, typ in (("input_tokens", "INTEGER"), ("output_tokens", "INTEGER"), ("llm_calls", "INTEGER"),
                     ("tokens_json", "TEXT")):  # job_runs created before token tracking
        try:
            conn.execute(f"ALTER TABLE job_runs ADD COLUMN {col} {typ}")  # noqa: S608 - fixed names
        except Exception:  # noqa: BLE001 - column already there
            pass
    conn.execute("CREATE INDEX IF NOT EXISTS idx_invoice_cases_vendor ON invoice_cases(vendor_id)")
    return cm, conn


class _Session:
    """db_session plus our tables (CREATE IF NOT EXISTS is cheap)."""
    def __enter__(self):
        self.cm, self.conn = _conn()
        return self.conn

    def __exit__(self, *exc):
        return self.cm.__exit__(*exc)


def session() -> _Session:
    return _Session()


def _serialise(c, name: str) -> None:
    """SQLite sessions already hold a process-wide lock. On Postgres several replicas may write at once, so
    take a transaction-scoped advisory lock for the read-then-write sections (case ids, audit chain)."""
    if hasattr(c, "advisory_lock"):
        c.advisory_lock(name)


def next_case_id() -> str:
    """Reserve the next id by inserting a placeholder row inside the (globally locked) session, so
    parallel workers can never receive the same id. save_case later replaces the placeholder."""
    with session() as c:
        _serialise(c, "smartinvoice.case_id")
        row = c.execute("SELECT MAX(n) FROM (SELECT MAX(CAST(SUBSTR(id, 6) AS INTEGER)) AS n FROM invoice_cases "
                        "UNION ALL SELECT MAX(CAST(SUBSTR(case_id, 6) AS INTEGER)) FROM case_audit "
                        "WHERE case_id LIKE 'CASE-%')").fetchone()
        cid = f"CASE-{(row[0] or 0) + 1:04d}"  # never reuse an id the audit log has seen (after a clear)
        stamp = now()
        c.execute("INSERT INTO invoice_cases (id, status, data_json, created_at, updated_at) VALUES (?,?,?,?,?)",
                  (cid, "reserved", "{}", stamp, stamp))
    return cid


def _val(case: dict, name: str):
    f = (case.get("invoice") or {}).get("fields", {}).get(name)
    return f.get("value") if isinstance(f, dict) else None


def case_vendor(case: dict) -> tuple[Optional[str], Optional[str]]:
    """(vendor id, display name) for a case: the id from the invoice or work order, the name from the
    invoice, else the supplier master, else the work order. Either may be None."""
    inv = (case.get("invoice") or {}).get("fields") or {}
    wo = (case.get("work_order") or {}).get("fields") or {}

    def v(fields: dict, key: str):
        f = fields.get(key)
        f = f.get("value") if isinstance(f, dict) else f
        return str(f).strip() if f not in (None, "") else None

    vid = v(inv, "vendor_id") or v(wo, "vendor_id")
    vid = vid.upper() if vid else None
    name = v(inv, "vendor_name") or (reference.get_supplier(vid) or {}).get("name") or v(wo, "vendor_name")
    return vid, name


def _amount(case: dict) -> Optional[float]:
    total = _val(case, "total")
    return float(total) if isinstance(total, (int, float)) else None


def save_case(case: dict) -> dict:
    case["updated_at"] = now()
    case.setdefault("created_at", case["updated_at"])
    wo = ((case.get("work_order") or {}).get("fields", {}).get("wo_number") or {}).get("value") \
        or _val(case, "wo_reference")
    vendor_id, vendor_name = case_vendor(case)
    with session() as c:
        c.execute(
            "INSERT OR REPLACE INTO invoice_cases (id, wo_number, invoice_number, status, classification, route,"
            " confidence, amount, data_json, created_at, updated_at, vendor_id, vendor_name, source)"
            " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (case["id"], wo, _val(case, "invoice_number"), case["status"], case["classification"],
             (case.get("decision") or {}).get("route"), case.get("confidence"), _amount(case),
             json.dumps(case), case["created_at"], case["updated_at"], vendor_id, vendor_name,
             case.get("source") or "pipeline"))
    return case


def get_case(case_id: str) -> Optional[dict]:
    with session() as c:
        row = c.execute("SELECT data_json FROM invoice_cases WHERE id=? AND status != 'reserved'", (case_id,)).fetchone()
    return json.loads(row[0]) if row else None


def list_cases(status: Optional[str] = None) -> list[dict]:
    sql, args = "SELECT data_json FROM invoice_cases WHERE status != 'reserved'", ()
    if status:
        sql, args = sql + " AND status=?", (status,)
    with session() as c:
        rows = c.execute(sql + " ORDER BY id DESC", args).fetchall()
    return [json.loads(r[0]) for r in rows]


def spend_rows() -> list[dict]:
    """Stored per-case spending columns: vendor, billed amount, status and source. Rows saved before these
    columns existed are filled in from their stored case once."""
    cols = "id, vendor_id, vendor_name, amount, status, source, created_at"
    with session() as c:
        stale = c.execute("SELECT id, data_json FROM invoice_cases WHERE status != 'reserved' AND source IS NULL"
                          ).fetchall()
        for cid, data in stale:
            case = json.loads(data)
            vid, name = case_vendor(case)
            c.execute("UPDATE invoice_cases SET vendor_id=?, vendor_name=?, amount=?, source=? WHERE id=?",
                      (vid, name, _amount(case), case.get("source") or "pipeline", cid))
        rows = c.execute(f"SELECT {cols} FROM invoice_cases WHERE status != 'reserved' ORDER BY id"  # noqa: S608
                         ).fetchall()
    return [{"id": r[0], "vendor_id": r[1], "vendor_name": r[2], "amount": r[3], "status": r[4],
             "source": r[5], "created_at": r[6]} for r in rows]


def history_rows() -> list[dict]:
    """Light rows used by the duplicate checks."""
    with session() as c:
        rows = c.execute("SELECT id, wo_number, invoice_number, amount, status, updated_at FROM invoice_cases"
                            " WHERE status != 'reserved'").fetchall()
    return [{"id": r[0], "wo_number": r[1], "invoice_number": r[2], "amount": r[3] or 0.0,
             "status": r[4], "paid_on": r[5]} for r in rows]


def save_document(case_id: str, doc: str, filename: str, data: bytes) -> None:
    with session() as c:
        c.execute("INSERT OR REPLACE INTO case_documents (case_id, doc, filename, data) VALUES (?,?,?,?)",
                  (case_id, doc, filename, data))


def get_document(case_id: str, doc: str) -> Optional[tuple[str, bytes]]:
    with session() as c:
        row = c.execute("SELECT filename, data FROM case_documents WHERE case_id=? AND doc=?",
                        (case_id, doc)).fetchone()
    return (row[0], bytes(row[1])) if row else None


def add_email(case_id: Optional[str], to: str, cc: list, subject: str, body: str,
              bcc: Optional[list] = None) -> dict:
    bcc_list = list(bcc or [])
    with session() as c:
        n = c.execute("SELECT COUNT(*) FROM mailbox").fetchone()[0] + 1
        mail = {"id": f"MAIL-{n:04d}", "to": to, "cc": cc, "bcc": bcc_list, "subject": subject, "body": body,
                "sent_at": now(), "case_id": case_id}
        c.execute("INSERT INTO mailbox (id, case_id, to_addr, cc, bcc, subject, body, sent_at) VALUES (?,?,?,?,?,?,?,?)",
                  (mail["id"], case_id, to, json.dumps(cc), json.dumps(bcc_list), subject, body, mail["sent_at"]))
    return mail


def list_emails() -> list[dict]:
    with session() as c:
        rows = c.execute("SELECT id, case_id, to_addr, cc, bcc, subject, body, sent_at FROM mailbox ORDER BY id DESC").fetchall()
    return [{"id": r[0], "case_id": r[1], "to": r[2], "cc": json.loads(r[3] or "[]"),
             "bcc": json.loads(r[4] or "[]"), "subject": r[5], "body": r[6], "sent_at": r[7]} for r in rows]


def add_sap_request(case_id: Optional[str], payload: dict, idempotency_key: Optional[str] = None) -> dict:
    """Mock SAP intake. A repeated Idempotency-Key returns the original id with DUPLICATE_IGNORED and
    never creates a second record."""
    key = idempotency_key or (payload or {}).get("idempotencyKey")
    with session() as c:
        if key:
            old = c.execute("SELECT id, submitted_at FROM sap_requests WHERE idempotency_key=?", (key,)).fetchone()
            if old:
                return {"id": old[0], "status": "DUPLICATE_IGNORED", "submitted_at": old[1], "idempotency_key": key}
        n = c.execute("SELECT COUNT(*) FROM sap_requests").fetchone()[0] + 1
        rec = {"id": f"SAP-{200000 + n}", "status": "RECEIVED", "submitted_at": now()}
        c.execute("INSERT INTO sap_requests (id, case_id, payload_json, status, submitted_at, idempotency_key)"
                  " VALUES (?,?,?,?,?,?)",
                  (rec["id"], case_id, json.dumps(payload), rec["status"], rec["submitted_at"], key))
    return rec


def list_sap_requests() -> list[dict]:
    with session() as c:
        rows = c.execute("SELECT id, case_id, payload_json, status, submitted_at, idempotency_key FROM sap_requests ORDER BY id DESC").fetchall()
    return [{"id": r[0], "case_id": r[1], "payload": json.loads(r[2]), "status": r[3],
             "submitted_at": r[4], "idempotency_key": r[5]} for r in rows]


# ------------------------------------------------------------------ file-hash duplicate detection
def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def register_file_hash(sha: str, case_id: str, doc: str = "invoice") -> None:
    with session() as c:
        c.execute("INSERT OR IGNORE INTO file_hashes (sha256, case_id, doc) VALUES (?,?,?)", (sha, case_id, doc))


def clear_cases() -> int:
    """Delete every case and its documents, emails, SAP requests, hashes and vendor links. The hash-chained
    audit log is kept (it records the clear), and new case ids continue after the last audited one."""
    with session() as c:
        n = c.execute("SELECT COUNT(*) FROM invoice_cases WHERE status != 'reserved'").fetchone()[0]
        for table in ("invoice_cases", "case_documents", "mailbox", "sap_requests", "file_hashes",
                      "vendor_tokens", "email_notifications", "approver_lessons"):
            c.execute(f"DELETE FROM {table}")  # noqa: S608 - fixed table names
    return n


def find_hash_duplicates(sha: str, exclude_case: Optional[str] = None) -> list[str]:
    """Other non-rejected cases whose invoice file has exactly these bytes."""
    with session() as c:
        rows = c.execute(
            "SELECT h.case_id FROM file_hashes h JOIN invoice_cases i ON i.id = h.case_id "
            "WHERE h.sha256=? AND h.doc='invoice' AND i.status != 'rejected' AND h.case_id != ? ORDER BY h.case_id",
            (sha, exclude_case or "")).fetchall()
    return [r[0] for r in rows]


# ------------------------------------------------------------------ tamper-evident audit ledger
GENESIS = "0" * 64
_PHONE = re.compile(r"(?:\+?\d{1,2}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}")


def _redact(value):
    if isinstance(value, str):
        return _PHONE.sub("[phone redacted]", value)
    if isinstance(value, dict):
        return {k: _redact(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_redact(v) for v in value]
    return value


def _entry_hash(prev_hash: str, case_id, ts, actor, event, detail_json: str) -> str:
    canonical = json.dumps([case_id, ts, actor, event, json.loads(detail_json)], sort_keys=True,
                           separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256((prev_hash + canonical).encode("utf-8")).hexdigest()


def audit_append(case_id: Optional[str], actor: str, event: str, detail: Optional[dict] = None) -> dict:
    """Append one row; its hash covers the previous row's hash, so any later edit breaks the chain."""
    detail_json = json.dumps(_redact(detail or {}), sort_keys=True, default=str)
    ts = now()
    with session() as c:  # one writer at a time (global lock on SQLite, advisory lock on Postgres)
        _serialise(c, "smartinvoice.audit_chain")
        last = c.execute("SELECT hash FROM case_audit ORDER BY seq DESC LIMIT 1").fetchone()
        prev = last[0] if last else GENESIS
        h = _entry_hash(prev, case_id, ts, actor, event, detail_json)
        cur = c.execute("INSERT INTO case_audit (case_id, ts, actor, event, detail_json, prev_hash, hash)"
                        " VALUES (?,?,?,?,?,?,?)", (case_id, ts, actor, event, detail_json, prev, h))
        seq = cur.lastrowid
    return {"seq": seq, "hash": h}


def _audit_row(r) -> dict:
    return {"seq": r[0], "case_id": r[1], "ts": r[2], "actor": r[3], "event": r[4],
            "detail": json.loads(r[5] or "{}"), "prev_hash": r[6], "hash": r[7]}


def list_audit(case_id: Optional[str] = None, limit: int = 100, offset: int = 0) -> list[dict]:
    sql, args = "SELECT seq, case_id, ts, actor, event, detail_json, prev_hash, hash FROM case_audit", []
    if case_id:
        sql, args = sql + " WHERE case_id=?", [case_id]
    with session() as c:
        rows = c.execute(sql + " ORDER BY seq DESC LIMIT ? OFFSET ?",
                         args + [max(1, min(int(limit), 5000)), max(0, int(offset))]).fetchall()
    return [_audit_row(r) for r in rows]


def count_audit(case_id: Optional[str] = None) -> int:
    sql, args = "SELECT COUNT(*) FROM case_audit", []
    if case_id:
        sql, args = sql + " WHERE case_id=?", [case_id]
    with session() as c:
        return int(c.execute(sql, args).fetchone()[0])


def verify_audit() -> dict:
    """Walk the whole chain; broken_at is the first seq whose link or hash does not recompute."""
    with session() as c:
        rows = c.execute("SELECT seq, case_id, ts, actor, event, detail_json, prev_hash, hash FROM case_audit"
                         " ORDER BY seq").fetchall()
    prev, broken = GENESIS, None
    for r in rows:
        try:
            ok = r[6] == prev and r[7] == _entry_hash(prev, r[1], r[2], r[3], r[4], r[5])
        except Exception:  # noqa: BLE001 - unparseable detail counts as tampering
            ok = False
        if not ok:
            broken = r[0]
            break
        prev = r[7]
    return {"ok": broken is None, "entries": len(rows), "broken_at": broken, "head_hash": prev}


# ------------------------------------------------------------------ vendor reply tokens (stored hashed)
def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_vendor_token(case_id: str, days: int = 7) -> tuple[str, str]:
    """Returns (plain token, expires_at). Only the hash is stored."""
    from datetime import timedelta
    token = secrets.token_urlsafe(18)  # 24 URL-safe characters
    created = datetime.now(timezone.utc)
    expires = (created + timedelta(days=days)).isoformat(timespec="seconds")
    with session() as c:
        c.execute("INSERT INTO vendor_tokens VALUES (?,?,?,?,NULL)",
                  (_token_hash(token), case_id, created.isoformat(timespec="seconds"), expires))
    return token, expires


def get_vendor_token(token: str) -> Optional[dict]:
    with session() as c:
        r = c.execute("SELECT case_id, created_at, expires_at, used_at FROM vendor_tokens WHERE token_hash=?",
                      (_token_hash(token or ""),)).fetchone()
    if not r:
        return None
    expired = r[2] < now()  # ISO strings in the same format compare in time order
    return {"case_id": r[0], "created_at": r[1], "expires_at": r[2], "used_at": r[3], "expired": expired}


def use_vendor_token(token: str) -> bool:
    """Atomically mark the token used; False if it was already used."""
    with session() as c:
        cur = c.execute("UPDATE vendor_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL",
                        (now(), _token_hash(token)))
        return cur.rowcount == 1


# ------------------------------------------------------------------ email notifications & policy
def _notif_row(r) -> dict:
    return {
        "id": r[0], "dedup_key": r[1], "case_id": r[2], "job_id": r[3], "event_type": r[4],
        "reason": r[5], "delivery_mode": r[6], "is_test": bool(r[7]), "provider": r[8],
        "to": json.loads(r[9] or "[]"), "cc": json.loads(r[10] or "[]"),
        "subject": r[11], "body_preview": r[12], "status": r[13], "attempts": r[14],
        "max_attempts": r[15], "last_error": r[16], "provider_message_id": r[17],
        "triggered_by": r[18], "created_at": r[19], "updated_at": r[20], "sent_at": r[21],
    }


_NOTIF_COLS = (
    "id, dedup_key, case_id, job_id, event_type, reason, delivery_mode, is_test, provider, "
    "to_addrs, cc_addrs, subject, body_preview, status, attempts, max_attempts, last_error, "
    "provider_message_id, triggered_by, created_at, updated_at, sent_at"
)


def create_notification(rec: dict) -> dict:
    stamp = now()
    with session() as c:
        row = c.execute("SELECT MAX(CAST(SUBSTR(id, 5) AS INTEGER)) FROM email_notifications").fetchone()
        nid = rec.get("id") or f"NTF-{(row[0] or 0) + 1:04d}"
        c.execute(
            f"INSERT INTO email_notifications ({_NOTIF_COLS}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                nid, rec.get("dedup_key"), rec.get("case_id"), rec.get("job_id"), rec["event_type"],
                rec["reason"], rec["delivery_mode"], int(bool(rec.get("is_test"))), rec["provider"],
                json.dumps(rec.get("to") or []), json.dumps(rec.get("cc") or []),
                rec["subject"], rec["body_preview"], rec["status"], int(rec.get("attempts") or 0),
                int(rec.get("max_attempts") or 3), rec.get("last_error"), rec.get("provider_message_id"),
                rec.get("triggered_by"), rec.get("created_at") or stamp, rec.get("updated_at") or stamp,
                rec.get("sent_at"),
            ),
        )
        saved = c.execute(f"SELECT {_NOTIF_COLS} FROM email_notifications WHERE id=?", (nid,)).fetchone()
    return _notif_row(saved)


def update_notification(notification_id: str, **fields) -> Optional[dict]:
    if not fields:
        return get_notification(notification_id)
    col_map = {"to": ("to_addrs", json.dumps), "cc": ("cc_addrs", json.dumps), "is_test": ("is_test", int)}
    sets, vals = ["updated_at=?"], [now()]
    for k, v in fields.items():
        if k in col_map:
            col, fn = col_map[k]
            sets.append(f"{col}=?")
            vals.append(fn(v))
        else:
            sets.append(f"{k}=?")
            vals.append(v)
    vals.append(notification_id)
    with session() as c:
        c.execute(f"UPDATE email_notifications SET {', '.join(sets)} WHERE id=?", vals)
        row = c.execute(f"SELECT {_NOTIF_COLS} FROM email_notifications WHERE id=?", (notification_id,)).fetchone()
    return _notif_row(row) if row else None


def get_notification(notification_id: str) -> Optional[dict]:
    with session() as c:
        row = c.execute(f"SELECT {_NOTIF_COLS} FROM email_notifications WHERE id=?", (notification_id,)).fetchone()
    return _notif_row(row) if row else None


def get_active_notification_by_dedup(dedup_key: str) -> Optional[dict]:
    if not dedup_key:
        return None
    with session() as c:
        row = c.execute(
            f"SELECT {_NOTIF_COLS} FROM email_notifications "
            "WHERE dedup_key=? AND status IN ('pending', 'sent') ORDER BY created_at DESC LIMIT 1",
            (dedup_key,),
        ).fetchone()
    return _notif_row(row) if row else None


def list_notifications(case_id: Optional[str] = None, status: Optional[str] = None, limit: int = 100) -> list[dict]:
    clauses, args = [], []
    if case_id:
        clauses.append("case_id=?")
        args.append(case_id)
    if status:
        clauses.append("status=?")
        args.append(status)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with session() as c:
        rows = c.execute(
            f"SELECT {_NOTIF_COLS} FROM email_notifications {where} ORDER BY created_at DESC, id DESC LIMIT ?",
            args + [max(1, min(int(limit), 1000))],
        ).fetchall()
    return [_notif_row(r) for r in rows]


def get_policy_overrides() -> dict[str, dict]:
    with session() as c:
        rows = c.execute("SELECT event_type, enabled, recipients_json, updated_at, updated_by FROM notification_policy").fetchall()
    return {
        r[0]: {"enabled": bool(r[1]), "recipients": json.loads(r[2] or "[]"), "updated_at": r[3], "updated_by": r[4]}
        for r in rows
    }


def save_policy_override(event_type: str, enabled: bool, recipients: list[str], actor: str) -> dict:
    stamp = now()
    with session() as c:
        c.execute(
            "INSERT OR REPLACE INTO notification_policy (event_type, enabled, recipients_json, updated_at, updated_by) "
            "VALUES (?,?,?,?,?)",
            (event_type, int(bool(enabled)), json.dumps(recipients), stamp, actor),
        )
    return {"event_type": event_type, "enabled": bool(enabled), "recipients": recipients,
            "updated_at": stamp, "updated_by": actor}


# ------------------------------------------------------------------ approver learning
_LESSON_COLS = ("id", "created_at", "actor", "case_id", "vendor_id", "signature", "from_cls", "to_cls",
                "direction", "note", "active")


def add_lesson(rec: dict) -> dict:
    stamp = now()
    with session() as c:
        cur = c.execute(
            "INSERT INTO approver_lessons (created_at, actor, case_id, vendor_id, signature, from_cls, to_cls, "
            "direction, note) VALUES (?,?,?,?,?,?,?,?,?)",
            (stamp, rec.get("actor"), rec.get("case_id"), rec.get("vendor_id"), rec["signature"],
             rec.get("from_cls"), rec.get("to_cls"), rec["direction"], rec.get("note")))
        lesson_id = cur.lastrowid
    return {**rec, "id": lesson_id, "created_at": stamp, "active": True}


def list_lessons(active_only: bool = True) -> list[dict]:
    q = "SELECT " + ", ".join(_LESSON_COLS) + " FROM approver_lessons"
    with session() as c:
        rows = c.execute(q + (" WHERE active = 1" if active_only else "") + " ORDER BY id DESC").fetchall()
    return [{**dict(zip(_LESSON_COLS, r)), "active": bool(r[-1])} for r in rows]


def retire_lesson(lesson_id: int) -> bool:
    with session() as c:
        return c.execute("UPDATE approver_lessons SET active = 0 WHERE id = ? AND active = 1", (lesson_id,)).rowcount > 0


def get_setting(key: str, default: str) -> str:
    with session() as c:
        row = c.execute("SELECT value FROM learning_settings WHERE key = ?", (key,)).fetchone()
    return row[0] if row else default


def save_setting(key: str, value: str, actor: str) -> None:
    with session() as c:
        c.execute("INSERT OR REPLACE INTO learning_settings (key, value, updated_at, updated_by) VALUES (?,?,?,?)",
                  (key, value, now(), actor))


# ------------------------------------------------------------------ batch job metrics history
_JOB_RUN_COLS = ("id", "root_job_id", "kind", "status", "actor", "created_at", "started_at", "finished_at",
                 "duration_s", "total", "done", "failed", "workers", "throughput_per_min", "p50_ms", "p95_ms",
                 "accuracy", "stp_rate", "error", "params_json", "input_tokens", "output_tokens", "llm_calls",
                 "tokens_json")


def save_job_run(rec: dict) -> None:
    """Keep a summary of a finished batch job so its metrics outlive the in-memory job list."""
    row = {k: rec.get(k) for k in _JOB_RUN_COLS}
    row["params_json"] = json.dumps(rec.get("params") or {})
    row["tokens_json"] = json.dumps(rec.get("tokens_by_model") or [])
    with session() as c:
        c.execute("INSERT OR REPLACE INTO job_runs (" + ", ".join(_JOB_RUN_COLS) + ") VALUES ("
                  + ",".join("?" * len(_JOB_RUN_COLS)) + ")", tuple(row[k] for k in _JOB_RUN_COLS))


def list_job_runs(kind: Optional[str] = None, limit: int = 50) -> list[dict]:
    """Finished batch jobs, newest first."""
    q = "SELECT " + ", ".join(_JOB_RUN_COLS) + " FROM job_runs"
    args: list = []
    if kind:
        q += " WHERE kind = ?"
        args.append(kind)
    q += " ORDER BY finished_at DESC, id DESC LIMIT ?"
    args.append(max(1, min(int(limit), 500)))
    with session() as c:
        rows = c.execute(q, args).fetchall()
    out = []
    for r in rows:
        d = dict(zip(_JOB_RUN_COLS, r))
        d["params"] = json.loads(d.pop("params_json") or "{}")
        d["tokens_by_model"] = json.loads(d.pop("tokens_json") or "[]")
        out.append(d)
    return out
