"""schema.sql documents every table the app creates; this fails if a new table is added without it."""
import re
import sqlite3
from pathlib import Path

SCHEMA_SQL = Path(__file__).resolve().parents[1] / "src/backend/schema.sql"


def test_schema_sql_lists_every_table(client):
    from app.core.config import settings
    from app.invoice import cache, repository
    repository.list_cases()  # creates the invoice tables
    with sqlite3.connect(settings.SQLITE_DB_PATH) as c:
        c.executescript(cache._SCHEMA)
        live = {r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")}
    documented = set(re.findall(r"^CREATE TABLE (\w+)", SCHEMA_SQL.read_text(), flags=re.M))
    assert live == documented, f"update schema.sql: missing {live - documented}, extra {documented - live}"
