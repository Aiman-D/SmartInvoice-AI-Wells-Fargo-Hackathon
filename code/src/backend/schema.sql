-- SmartInvoice AI database schema
-- Generated from a fresh database; the source of truth is the CREATE TABLE statements in the code.
-- The app creates these tables itself on startup (CREATE TABLE IF NOT EXISTS), so you never run this by hand.
-- Local: SQLite. Cloud: the same tables in Postgres when DATABASE_URL is set (app/services/pg.py translates).
-- BetterAuth's own tables (user, session, account, verification) are created by the auth service, not listed here.

-- ====================================================================================================
-- Invoice cases and documents (app/invoice/repository.py)
-- ====================================================================================================

-- One row per processed invoice + work order pair. The full case (fields, checks, trace, decision) is in data_json; the other columns are copies for filtering and sorting.
CREATE TABLE invoice_cases (
    id TEXT PRIMARY KEY, wo_number TEXT, invoice_number TEXT, status TEXT, classification TEXT,
    route TEXT, confidence REAL, amount REAL, data_json TEXT NOT NULL, created_at TEXT, updated_at TEXT,
    vendor_id TEXT, vendor_name TEXT, source TEXT);
CREATE INDEX idx_invoice_cases_vendor ON invoice_cases(vendor_id);

-- The uploaded PDF or scan bytes for each case (invoice and work_order).
CREATE TABLE case_documents (
    case_id TEXT, doc TEXT, filename TEXT, data BLOB, PRIMARY KEY (case_id, doc));

-- sha256 of every uploaded file, used to block the same file being paid twice.
CREATE TABLE file_hashes (
    sha256 TEXT, case_id TEXT, doc TEXT, PRIMARY KEY (sha256, case_id, doc));

-- ====================================================================================================
-- Audit and controls (app/invoice/repository.py)
-- ====================================================================================================

-- Append-only audit log. Each row's hash covers the previous row's hash, so editing any row breaks the chain (/api/invoices/audit/verify).
CREATE TABLE case_audit (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, case_id TEXT, ts TEXT, actor TEXT, event TEXT, detail_json TEXT,
    prev_hash TEXT, hash TEXT);

-- Single-use vendor reply links. Only the token's hash is stored; expires after 7 days.
CREATE TABLE vendor_tokens (
    token_hash TEXT PRIMARY KEY, case_id TEXT, created_at TEXT, expires_at TEXT, used_at TEXT);

-- Lessons learned from approver decisions, shown as precedent on similar invoices.
CREATE TABLE approver_lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, actor TEXT, case_id TEXT, vendor_id TEXT,
    signature TEXT NOT NULL, from_cls TEXT, to_cls TEXT, direction TEXT NOT NULL, note TEXT,
    active INTEGER NOT NULL DEFAULT 1);

-- Small key/value settings: approver learning on/off and scope, and the auto-pay threshold and limit set on the Automation dial.
CREATE TABLE learning_settings (
    key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT);

-- ====================================================================================================
-- Mock integrations and email (app/invoice/repository.py)
-- ====================================================================================================

-- Payment requests sent to the mock SAP API, with the idempotency key that stops double submission.
CREATE TABLE sap_requests (
    id TEXT PRIMARY KEY, case_id TEXT, payload_json TEXT, status TEXT, submitted_at TEXT, idempotency_key TEXT);

-- The demo mailbox: every email the mock provider 'sent'.
CREATE TABLE mailbox (
    id TEXT PRIMARY KEY, case_id TEXT, to_addr TEXT, cc TEXT, bcc TEXT, subject TEXT, body TEXT, sent_at TEXT);

-- Notification ledger: who was emailed, about what, delivery status and retries. The unique index stops the same notification going out twice.
CREATE TABLE email_notifications (
    id TEXT PRIMARY KEY, dedup_key TEXT, case_id TEXT, job_id TEXT, event_type TEXT NOT NULL,
    reason TEXT NOT NULL, delivery_mode TEXT NOT NULL, is_test INTEGER NOT NULL DEFAULT 0,
    provider TEXT NOT NULL, to_addrs TEXT NOT NULL, cc_addrs TEXT NOT NULL, subject TEXT NOT NULL,
    body_preview TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3, last_error TEXT, provider_message_id TEXT,
    triggered_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, sent_at TEXT);
CREATE UNIQUE INDEX idx_email_notifications_active_dedup
    ON email_notifications(dedup_key) WHERE dedup_key IS NOT NULL AND status IN ('pending', 'sent');

-- Per-event email settings an admin can change (on/off and extra recipients).
CREATE TABLE notification_policy (
    event_type TEXT PRIMARY KEY, enabled INTEGER NOT NULL, recipients_json TEXT NOT NULL,
    updated_at TEXT NOT NULL, updated_by TEXT);

-- ====================================================================================================
-- Scale (app/invoice/cache.py, app/invoice/jobs.py)
-- ====================================================================================================

-- Parsed text/OCR keyed by file hash and extractor version, so the same file is never read twice.
CREATE TABLE doc_cache (
    key TEXT PRIMARY KEY, version TEXT, doc_json TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);

-- History of batch and bench jobs: progress, accuracy, straight-through rate and AI token use.
CREATE TABLE job_runs (
    id TEXT PRIMARY KEY, root_job_id TEXT, kind TEXT NOT NULL, status TEXT NOT NULL, actor TEXT,
    created_at TEXT, started_at TEXT, finished_at TEXT, duration_s REAL, total INTEGER, done INTEGER,
    failed INTEGER, workers INTEGER, throughput_per_min REAL, p50_ms REAL, p95_ms REAL, accuracy REAL,
    stp_rate REAL, error TEXT, params_json TEXT, input_tokens INTEGER, output_tokens INTEGER,
    llm_calls INTEGER, tokens_json TEXT);

-- ====================================================================================================
-- Platform (app/services/db.py)
-- ====================================================================================================

-- App users and their role (user, company, admin). Passwords are stored only as hashes.
CREATE TABLE users (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    org TEXT NOT NULL,
    status TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    requested_role TEXT NOT NULL DEFAULT ''
);

-- Platform-level security events (logins, role changes).
CREATE TABLE audit_events (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    severity TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    timestamp TEXT NOT NULL
);

-- Documents loaded for Ask AI retrieval.
CREATE TABLE rag_docs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    content TEXT NOT NULL,
    chunks_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- Actions proposed by the generic agent service, waiting for approval.
CREATE TABLE agent_actions (
    action_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL
);

-- Generic items table from the starter kit.
CREATE TABLE items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    priority TEXT NOT NULL,
    status TEXT NOT NULL,
    score INTEGER NOT NULL,
    owner TEXT NOT NULL,
    submitted_by TEXT NOT NULL,
    organization TEXT NOT NULL,
    summary TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    metadata_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
