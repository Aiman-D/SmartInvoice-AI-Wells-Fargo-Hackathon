import sqlite3
from contextlib import contextmanager
from pathlib import Path
from threading import RLock
from typing import Iterator

from app.core.config import settings

DB_LOCK = RLock()

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS items (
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

CREATE TABLE IF NOT EXISTS users (
    email TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    org TEXT NOT NULL,
    status TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    requested_role TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS rag_docs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    source TEXT NOT NULL,
    content TEXT NOT NULL,
    chunks_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_actions (
    action_id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    data TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_events (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    severity TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    timestamp TEXT NOT NULL
);
"""


def get_db_path() -> str:
    return settings.SQLITE_DB_PATH


def backend() -> str:
    """'postgres' when DATABASE_URL is set (cloud), otherwise 'sqlite' (local, offline tests, Docker)."""
    return "postgres" if settings.DATABASE_URL.strip() else "sqlite"


def _integrity_errors() -> tuple:
    errs: tuple = (sqlite3.IntegrityError,)
    try:
        import psycopg
        errs += (psycopg.errors.IntegrityError,)
    except ImportError:
        pass
    return errs


# Catch this instead of sqlite3.IntegrityError so the code works on both backends.
IntegrityError = _integrity_errors()


@contextmanager
def _pg_session():
    from psycopg import sql as pgsql

    from app.core import metrics
    from app.services import pg
    pool = pg.pool(settings.DATABASE_URL, settings.DB_POOL_MIN, settings.DB_POOL_MAX, settings.DB_STATEMENT_TIMEOUT_MS)
    schema = settings.DATABASE_SCHEMA or "public"
    with pool.connection() as raw:
        raw.execute(pgsql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(pgsql.Identifier(schema)))
        raw.execute(pgsql.SQL("SET search_path TO {}").format(pgsql.Identifier(schema)))
        conn = pg.Connection(raw, schema, observe=metrics.observe_db)
        conn.executescript(SCHEMA_SQL)
        _ensure_user_columns(conn)
        yield conn  # the pool commits on success and rolls back on an exception


def _ensure_user_columns(conn) -> None:
    cols = {row[1] for row in conn.execute("PRAGMA table_info(users)").fetchall()}
    if "requested_role" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN requested_role TEXT NOT NULL DEFAULT ''")


def init_db() -> None:
    if backend() == "postgres":
        with _pg_session():
            return
    db_path = get_db_path()
    if db_path != ":memory:":
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    with DB_LOCK:
        conn = sqlite3.connect(db_path, check_same_thread=False)
        try:
            if db_path != ":memory:":
                conn.execute("PRAGMA journal_mode=WAL;")
            conn.executescript(SCHEMA_SQL)
            _ensure_user_columns(conn)
            conn.commit()
        finally:
            conn.close()


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    if backend() == "postgres":
        with _pg_session() as conn:
            yield conn
        return
    db_path = get_db_path()
    if db_path != ":memory:":
        Path(db_path).parent.mkdir(parents=True, exist_ok=True)
    with DB_LOCK:
        conn = sqlite3.connect(db_path, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        try:
            conn.executescript(SCHEMA_SQL)
            _ensure_user_columns(conn)
            yield conn
            conn.commit()
        finally:
            conn.close()


if backend() == "sqlite":  # Postgres is set up lazily on first use, so import never needs the network
    init_db()
