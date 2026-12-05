"""Cloud database: Postgres behind the same connection API the app uses for SQLite.

The app's SQL is written for SQLite. Rather than rewrite ~80 statements, this module gives Postgres a
connection object with the sqlite3 methods the code calls (execute, executescript, fetchone, fetchall,
rowcount, lastrowid, commit) and translates the few SQLite-only forms:

- ``?`` placeholders become ``%s``
- ``INSERT OR REPLACE`` becomes ``INSERT ... ON CONFLICT (primary key) DO UPDATE``
- ``INSERT OR IGNORE`` becomes ``INSERT ... ON CONFLICT DO NOTHING``
- ``INTEGER PRIMARY KEY AUTOINCREMENT`` becomes ``BIGSERIAL``; ``lastrowid`` uses ``RETURNING``
- ``BLOB`` becomes ``BYTEA``, ``INTEGER`` becomes ``BIGINT``, ``REAL`` becomes ``DOUBLE PRECISION``
- ``ALTER TABLE ... ADD COLUMN`` gets ``IF NOT EXISTS``; ``PRAGMA table_info`` reads information_schema

Primary keys are learned from the CREATE TABLE statements as the app runs them, so a new table needs no
change here. Parameters are sent as text and Postgres casts them to the column type, which matches SQLite's
loose typing.

Scale and security: connections come from a pool (no global lock, so several app replicas can share one
database), each session runs with a statement timeout, remote hosts get TLS unless the URL says otherwise,
and the URL (with its password) is never logged.
"""
from __future__ import annotations

import logging
import re
import threading
import time
from decimal import Decimal
from typing import Any, Iterable, Optional
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

logger = logging.getLogger(__name__)

_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", "postgres", "db", "host.docker.internal"}
_PK: dict[str, list[str]] = {}       # table -> primary key columns, learned from CREATE TABLE
_SERIAL: dict[str, str] = {}         # table -> autoincrement column
_DONE_DDL: set[tuple[str, str]] = set()  # (schema, statement) already applied in this process
_pool = None
_pool_lock = threading.Lock()


# ------------------------------------------------------------------ connection URL
def secure_url(url: str) -> str:
    """Accept postgres:// or postgresql://, and require TLS for any host that is not local."""
    parts = urlsplit(url.replace("postgres://", "postgresql://", 1))
    query = dict(parse_qsl(parts.query))
    if (parts.hostname or "") not in _LOCAL_HOSTS:
        query.setdefault("sslmode", "require")
    return urlunsplit(parts._replace(query=urlencode(query)))


def redacted(url: str) -> str:
    parts = urlsplit(url)
    host = parts.hostname or ""
    return f"{parts.scheme}://{parts.username or ''}:***@{host}{':' + str(parts.port) if parts.port else ''}{parts.path}"


# ------------------------------------------------------------------ SQL translation
_CREATE = re.compile(r"CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(\w+)\s*\((.*)\)\s*;?\s*$", re.I | re.S)
_INSERT = re.compile(r"^\s*INSERT\s+OR\s+(REPLACE|IGNORE)\s+INTO\s+(\w+)\s*\(([^)]*)\)", re.I | re.S)
_PLAIN_INSERT = re.compile(r"^\s*INSERT\s+INTO\s+(\w+)", re.I)
_PRAGMA_INFO = re.compile(r"^\s*PRAGMA\s+table_info\((\w+)\)\s*;?\s*$", re.I)


def _learn_keys(table: str, body: str) -> None:
    """Record the primary key and any autoincrement column of a CREATE TABLE body."""
    m = re.search(r"PRIMARY\s+KEY\s*\(([^)]*)\)", body, re.I)
    if m:
        _PK[table] = [c.strip() for c in m.group(1).split(",")]
    for col in re.split(r",\s*(?![^()]*\))", body):
        c = col.strip()
        if re.search(r"\bPRIMARY\s+KEY\b", c, re.I) and not c.upper().startswith("PRIMARY"):
            name = c.split()[0]
            _PK[table] = [name]
            if re.search(r"AUTOINCREMENT", c, re.I):
                _SERIAL[table] = name


def ddl(sql: str) -> str:
    m = _CREATE.match(sql.strip())
    if m:
        _learn_keys(m.group(1).lower(), m.group(2))
    s = re.sub(r"\bINTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT\b", "BIGSERIAL PRIMARY KEY", sql, flags=re.I)
    s = re.sub(r"\bBLOB\b", "BYTEA", s, flags=re.I)
    s = re.sub(r"\bINTEGER\b", "BIGINT", s, flags=re.I)
    s = re.sub(r"\bREAL\b", "DOUBLE PRECISION", s, flags=re.I)
    s = re.sub(r"\bADD\s+COLUMN\s+(?!IF\s+NOT\s+EXISTS)", "ADD COLUMN IF NOT EXISTS ", s, flags=re.I)
    return s


def translate(sql: str, has_params: bool) -> tuple[str, Optional[str]]:
    """SQLite statement -> (Postgres statement, column whose new value RETURNING gives for lastrowid)."""
    returning = None
    m = _INSERT.match(sql)
    if m:
        mode, table, cols = m.group(1).upper(), m.group(2).lower(), [c.strip() for c in m.group(3).split(",")]
        sql = sql[:m.start()] + f"INSERT INTO {m.group(2)} ({m.group(3)})" + sql[m.end():]
        sql = sql.rstrip().rstrip(";")
        keys = _PK.get(table)
        if mode == "IGNORE" or not keys:
            sql += " ON CONFLICT DO NOTHING"
        else:
            rest = [c for c in cols if c not in keys]
            sql += f" ON CONFLICT ({', '.join(keys)}) DO " + (
                "UPDATE SET " + ", ".join(f"{c} = EXCLUDED.{c}" for c in rest) if rest else "NOTHING")
    else:
        p = _PLAIN_INSERT.match(sql)
        if p and p.group(1).lower() in _SERIAL and "RETURNING" not in sql.upper():
            returning = _SERIAL[p.group(1).lower()]
            sql = sql.rstrip().rstrip(";") + f" RETURNING {returning}"
    if has_params:
        sql = sql.replace("%", "%%").replace("?", "%s")
    return sql, returning


def _param(v: Any) -> Any:
    """Send scalars as text (Postgres casts to the column type, like SQLite's loose typing); bytes stay bytes."""
    if v is None or isinstance(v, (bytes, bytearray, memoryview, str)):
        return v
    if isinstance(v, bool):
        return "1" if v else "0"
    return str(v)


# ------------------------------------------------------------------ sqlite3-shaped wrappers
class Row(tuple):
    """A row readable by index or by column name, like sqlite3.Row."""
    _names: tuple = ()

    def __new__(cls, values: Iterable, names: tuple):
        r = super().__new__(cls, tuple(_plain(v) for v in values))
        r._names = names
        return r

    def __getitem__(self, key):
        if isinstance(key, str):
            return tuple.__getitem__(self, self._names.index(key))
        return tuple.__getitem__(self, key)

    def keys(self):
        return list(self._names)


def _plain(v: Any) -> Any:
    if isinstance(v, Decimal):  # SUM() over BIGINT returns NUMERIC
        return int(v) if v == v.to_integral_value() else float(v)
    if isinstance(v, memoryview):
        return v.tobytes()
    return v


class Cursor:
    def __init__(self, cur, lastrowid: Optional[int] = None, rows: Optional[list] = None):
        self._cur, self.lastrowid, self._rows = cur, lastrowid, rows

    @property
    def rowcount(self) -> int:
        return self._cur.rowcount if self._cur is not None else -1

    def _wrap(self, r):
        names = tuple(d.name for d in self._cur.description) if self._cur is not None and self._cur.description else ()
        return Row(r, names) if r is not None else None

    def fetchone(self):
        if self._rows is not None:
            return self._rows.pop(0) if self._rows else None
        return self._wrap(self._cur.fetchone()) if self._cur is not None and self._cur.description else None

    def fetchall(self):
        if self._rows is not None:
            out, self._rows = self._rows, []
            return out
        return [self._wrap(r) for r in self._cur.fetchall()] if self._cur is not None and self._cur.description else []

    def __iter__(self):
        return iter(self.fetchall())


class Connection:
    """The subset of sqlite3.Connection the app uses, over one pooled psycopg connection."""

    def __init__(self, conn, schema: str, observe=None):
        self._c, self._schema, self._observe = conn, schema, observe

    def execute(self, sql: str, params: Optional[Iterable] = None) -> Cursor:
        info = _PRAGMA_INFO.match(sql)
        if info:
            cur = self._c.execute(
                "SELECT ordinal_position - 1, column_name FROM information_schema.columns "
                "WHERE table_schema = %s AND table_name = %s ORDER BY ordinal_position",
                (self._schema, info.group(1).lower()))
            return Cursor(None, rows=[Row(r, ("cid", "name")) for r in cur.fetchall()])
        if re.match(r"^\s*PRAGMA\b", sql, re.I):
            return Cursor(None, rows=[])
        if re.match(r"^\s*(CREATE|ALTER)\b", sql, re.I):
            return self._ddl(sql)
        pg_sql, returning = translate(sql, params is not None)
        args = tuple(_param(v) for v in params) if params is not None else None
        start = time.perf_counter()
        ok = False
        try:
            cur = self._c.execute(pg_sql, args)
            ok = True
        finally:
            if self._observe:
                self._observe(pg_sql, time.perf_counter() - start, ok)
        if returning:
            row = cur.fetchone()
            return Cursor(cur, lastrowid=row[0] if row else None, rows=[])
        return Cursor(cur)

    def advisory_lock(self, name: str) -> None:
        """Serialise a read-then-write across every app replica until this transaction ends."""
        self._c.execute("SELECT pg_advisory_xact_lock(hashtext(%s))", (name,))

    def executemany(self, sql: str, seq: Iterable[Iterable]) -> Cursor:
        cur = Cursor(None, rows=[])
        for params in seq:
            cur = self.execute(sql, params)
        return cur

    def _ddl(self, sql: str) -> Cursor:
        stmt = ddl(sql)
        key = (self._schema, stmt)
        if key not in _DONE_DDL:
            # CREATE TABLE IF NOT EXISTS is not safe when replicas start at once; one setup at a time.
            self.advisory_lock(f"smartinvoice.ddl.{self._schema}")
            self._c.execute(stmt)
            _DONE_DDL.add(key)
        return Cursor(None, rows=[])

    def executescript(self, script: str) -> None:
        for stmt in (s.strip() for s in script.split(";")):
            if stmt:
                self.execute(stmt)

    def commit(self) -> None:
        self._c.commit()

    def rollback(self) -> None:
        self._c.rollback()

    def close(self) -> None:  # the pool owns the connection
        pass


# ------------------------------------------------------------------ pool
def pool(url: str, min_size: int, max_size: int, timeout_ms: int):
    global _pool
    if _pool is None:
        with _pool_lock:
            if _pool is None:
                from psycopg_pool import ConnectionPool
                _pool = ConnectionPool(
                    secure_url(url), min_size=min_size, max_size=max_size, open=True, timeout=10,
                    kwargs={"options": f"-c statement_timeout={int(timeout_ms)}", "application_name": "smartinvoice"})
                logger.info("Postgres pool ready (%s, %d-%d connections)", redacted(url), min_size, max_size)
    return _pool


def pool_stats() -> dict:
    if _pool is None:
        return {}
    s = _pool.get_stats()
    return {"size": s.get("pool_size", 0), "available": s.get("pool_available", 0),
            "waiting": s.get("requests_waiting", 0)}


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None
