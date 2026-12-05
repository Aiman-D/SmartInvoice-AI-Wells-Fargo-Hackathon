"""Postgres adapter: SQL translation, URL security and row shape. Offline (no database needed).

The whole suite also runs on a real Postgres with TEST_DATABASE_URL=postgresql://... (see README)."""
from app.services import db, pg


def test_ddl_learns_keys_and_maps_types():
    out = pg.ddl("CREATE TABLE IF NOT EXISTS t_log (seq INTEGER PRIMARY KEY AUTOINCREMENT, data BLOB, n INTEGER, x REAL)")
    assert "BIGSERIAL PRIMARY KEY" in out and "BYTEA" in out and "n BIGINT" in out and "DOUBLE PRECISION" in out
    assert pg._SERIAL["t_log"] == "seq" and pg._PK["t_log"] == ["seq"]
    pg.ddl("CREATE TABLE IF NOT EXISTS t_docs (case_id TEXT, doc TEXT, body TEXT, PRIMARY KEY (case_id, doc))")
    assert pg._PK["t_docs"] == ["case_id", "doc"]
    assert "ADD COLUMN IF NOT EXISTS bcc" in pg.ddl("ALTER TABLE mailbox ADD COLUMN bcc TEXT")


def test_insert_or_replace_becomes_upsert():
    pg.ddl("CREATE TABLE IF NOT EXISTS t_kv (key TEXT PRIMARY KEY, value TEXT, at TEXT)")
    sql, ret = pg.translate("INSERT OR REPLACE INTO t_kv (key, value, at) VALUES (?,?,?)", True)
    assert sql == ("INSERT INTO t_kv (key, value, at) VALUES (%s,%s,%s) ON CONFLICT (key) DO UPDATE SET "
                   "value = EXCLUDED.value, at = EXCLUDED.at") and ret is None
    sql, _ = pg.translate("INSERT OR IGNORE INTO t_kv (key, value) VALUES (?, ?)", True)
    assert sql.endswith("ON CONFLICT DO NOTHING")


def test_serial_insert_returns_id_and_percent_is_escaped():
    pg.ddl("CREATE TABLE IF NOT EXISTS t_seq (id INTEGER PRIMARY KEY AUTOINCREMENT, note TEXT)")
    sql, ret = pg.translate("INSERT INTO t_seq (note) VALUES (?)", True)
    assert sql.endswith("RETURNING id") and ret == "id"
    sql, _ = pg.translate("SELECT * FROM t_seq WHERE note LIKE '%x%' AND id = ?", True)
    assert "'%%x%%'" in sql and sql.endswith("id = %s")
    assert pg.translate("SELECT 1", False)[0] == "SELECT 1"


def test_urls_get_tls_and_are_redacted():
    remote = pg.secure_url("postgres://app:s3cret@db.example.cloud:5432/smartinvoice")
    assert remote.startswith("postgresql://") and "sslmode=require" in remote
    assert "sslmode" not in pg.secure_url("postgresql://app:pw@localhost:5432/x")
    assert "sslmode=verify-full" in pg.secure_url("postgresql://a:b@db.example.cloud/x?sslmode=verify-full")
    shown = pg.redacted("postgresql://app:s3cret@db.example.cloud:5432/smartinvoice")
    assert "s3cret" not in shown and "db.example.cloud" in shown


def test_rows_and_params_behave_like_sqlite():
    from decimal import Decimal
    r = pg.Row((1, "a", Decimal("12"), Decimal("1.5"), memoryview(b"x")), ("id", "name", "n", "f", "blob"))
    assert r[0] == 1 and r["name"] == "a" and dict(r)["n"] == 12 and r["f"] == 1.5 and r["blob"] == b"x"
    assert [pg._param(v) for v in (True, False, 3, 2.5, None, b"z", "s")] == ["1", "0", "3", "2.5", None, b"z", "s"]


def test_default_backend_is_sqlite(monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "DATABASE_URL", "")
    assert db.backend() == "sqlite"
    monkeypatch.setattr(settings, "DATABASE_URL", "postgresql://u:p@localhost/x")
    assert db.backend() == "postgres"


import os  # noqa: E402

import pytest  # noqa: E402


@pytest.mark.skipif(not os.environ.get("TEST_DATABASE_URL"), reason="needs TEST_DATABASE_URL (Postgres)")
def test_parallel_writers_get_unique_ids_and_one_audit_chain(client):
    """Several replicas share one Postgres: case ids and the audit hash chain must not fork."""
    from concurrent.futures import ThreadPoolExecutor

    from app.invoice import repository as repo

    def work(i):
        cid = repo.next_case_id()
        repo.audit_append(cid, f"worker-{i}", "parallel_probe", {"i": i})
        return cid

    with ThreadPoolExecutor(max_workers=8) as pool:
        ids = list(pool.map(work, range(16)))
    assert len(set(ids)) == 16
    assert repo.verify_audit()["ok"] is True


def test_readiness_reports_the_database(client, monkeypatch):
    r = client.get("/api/health/ready")
    assert r.status_code == 200 and r.json()["ready"] is True
    assert r.json()["database"] == ("postgres" if os.environ.get("TEST_DATABASE_URL") else "sqlite")
    from app.services import db

    def broken():
        raise RuntimeError("database down")
    monkeypatch.setattr(db, "db_session", broken)
    down = client.get("/api/health/ready")
    assert down.status_code == 503 and down.json()["error"] == "RuntimeError"
