"""Content-hash cache for the expensive step (PDF text / OCR) of the invoice pipeline.

Key = sha256(file bytes) + EXTRACTOR_VERSION. The same bytes always give the same document, so a re-uploaded
or re-processed file skips OCR entirely. Two layers: a small in-process LRU and the SQLite table `doc_cache`
(survives restarts and is shared by workers). Bump EXTRACTOR_VERSION whenever documents.py changes extraction.
"""
from __future__ import annotations

import copy
import hashlib
import json
import threading
from collections import OrderedDict
from typing import Optional

from app.services.db import db_session

from .documents import load_document

EXTRACTOR_VERSION = "docs-v1"
LRU_SIZE = 128

_SCHEMA = """CREATE TABLE IF NOT EXISTS doc_cache (
    key TEXT PRIMARY KEY, version TEXT, doc_json TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);"""

_lock = threading.Lock()
_lru: "OrderedDict[str, dict]" = OrderedDict()
_stats = {"hits": 0, "misses": 0}


def cache_key(data: bytes) -> str:
    return f"{hashlib.sha256(data).hexdigest()}:{EXTRACTOR_VERSION}"


def _db_get(key: str) -> Optional[dict]:
    try:
        with db_session() as c:
            c.execute(_SCHEMA)
            row = c.execute("SELECT doc_json FROM doc_cache WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else None
    except Exception:  # noqa: BLE001 - a cache problem must never break processing
        return None


def _db_put(key: str, doc: dict) -> None:
    try:
        with db_session() as c:
            c.execute(_SCHEMA)
            c.execute("INSERT OR REPLACE INTO doc_cache (key, version, doc_json) VALUES (?,?,?)",
                      (key, EXTRACTOR_VERSION, json.dumps(doc)))
    except Exception:  # noqa: BLE001
        pass


def cached_load_document(data: bytes, filename: str) -> dict:
    """Same signature and result as documents.load_document, but identical bytes are only read once."""
    key = cache_key(data)
    with _lock:
        doc = _lru.get(key)
        if doc is not None:
            _lru.move_to_end(key)
    if doc is None:
        doc = _db_get(key)
    if doc is not None:
        with _lock:
            _stats["hits"] += 1
            _lru[key] = doc
            _lru.move_to_end(key)
            while len(_lru) > LRU_SIZE:
                _lru.popitem(last=False)
        out = copy.deepcopy(doc)
        out["filename"] = filename
        return out
    with _lock:
        _stats["misses"] += 1
    doc = load_document(data, filename)
    _db_put(key, doc)
    with _lock:
        _lru[key] = copy.deepcopy(doc)
        while len(_lru) > LRU_SIZE:
            _lru.popitem(last=False)
    return doc


def stats() -> dict:
    try:
        with db_session() as c:
            c.execute(_SCHEMA)
            entries = c.execute("SELECT COUNT(*) FROM doc_cache").fetchone()[0]
    except Exception:  # noqa: BLE001
        entries = len(_lru)
    with _lock:
        hits, misses = _stats["hits"], _stats["misses"]
    total = hits + misses
    return {"hits": hits, "misses": misses, "entries": entries, "hit_rate": round(hits / total, 3) if total else 0.0}


def clear(reset_stats: bool = True) -> None:
    with _lock:
        _lru.clear()
        if reset_stats:
            _stats.update(hits=0, misses=0)
    try:
        with db_session() as c:
            c.execute(_SCHEMA)
            c.execute("DELETE FROM doc_cache")
    except Exception:  # noqa: BLE001
        pass
