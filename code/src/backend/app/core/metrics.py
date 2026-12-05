"""Tiny Prometheus-compatible metrics (no extra dependency).

The HTTP middleware calls `observe_request`; gauges that come from the database (cases by route / class) are
computed at scrape time in `render_prometheus`.
"""
from __future__ import annotations

import re
import threading
import time
from typing import Dict, Tuple

BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0)
START = time.time()

_lock = threading.Lock()
_requests: Dict[Tuple[str, str, int], int] = {}
_hist: Dict[Tuple[str, str], dict] = {}
_counters: Dict[str, int] = {"rate_limited_total": 0, "jobs_started_total": 0, "jobs_finished_total": 0}

_ID_SEG = re.compile(r"^(?:\d+|(?:CASE|WO|INV|PR|SAP|REC|JOB)-[\w-]+|[0-9a-f]{12,}|[\w-]{20,})$", re.I)


def normalize_path(path: str) -> str:
    """/api/invoices/cases/CASE-0007/documents/invoice/page/1.png -> /api/invoices/cases/{id}/documents/invoice/page/{id}.png"""
    out = []
    for seg in path.split("/"):
        if seg and _ID_SEG.match(seg):
            out.append("{id}")
        elif re.fullmatch(r"\d+\.png", seg):
            out.append("{id}.png")
        else:
            out.append(seg)
    return "/".join(out)


def observe_request(method: str, path: str, status: int, seconds: float) -> None:
    p = normalize_path(path)
    with _lock:
        _requests[(method, p, status)] = _requests.get((method, p, status), 0) + 1
        h = _hist.setdefault((method, p), {"buckets": [0] * len(BUCKETS), "sum": 0.0, "count": 0})
        h["sum"] += seconds
        h["count"] += 1
        for i, b in enumerate(BUCKETS):
            if seconds <= b:
                h["buckets"][i] += 1
        if status == 429:
            _counters["rate_limited_total"] += 1


def inc(name: str, n: int = 1) -> None:
    with _lock:
        _counters[name] = _counters.get(name, 0) + n


def reset() -> None:
    with _lock:
        _requests.clear()
        _hist.clear()
        for k in _counters:
            _counters[k] = 0


def _case_gauges() -> Tuple[dict, dict, int]:
    try:
        from app.invoice import repository as repo
        with repo.session() as c:
            routes = {(r[0] or "none"): r[1] for r in c.execute("SELECT route, COUNT(*) FROM invoice_cases GROUP BY route")}
            classes = {(r[0] or "none"): r[1] for r in c.execute("SELECT classification, COUNT(*) FROM invoice_cases GROUP BY classification")}
        return routes, classes, sum(routes.values())
    except Exception:  # noqa: BLE001
        return {}, {}, 0


def snapshot() -> dict:
    """JSON view used by GET /api/ops/metrics."""
    from app.invoice import cache
    routes, classes, total = _case_gauges()
    with _lock:
        reqs = sum(_requests.values())
        by_status: Dict[str, int] = {}
        for (_, _, st), n in _requests.items():
            by_status[str(st)] = by_status.get(str(st), 0) + n
        total_sec = sum(h["sum"] for h in _hist.values())
        counters = dict(_counters)
    return {"uptime_seconds": round(time.time() - START, 1), "requests_total": reqs, "requests_by_status": by_status,
            "avg_latency_ms": round(total_sec / max(1, sum(h["count"] for h in _hist.values())) * 1000, 2) if _hist else 0.0,
            "rate_limited_total": counters["rate_limited_total"], "jobs_started_total": counters["jobs_started_total"],
            "jobs_finished_total": counters["jobs_finished_total"], "cases_total": total,
            "cases_by_route": routes, "cases_by_classification": classes, "cache": cache.stats()}


def _esc(v: str) -> str:
    return v.replace("\\", "\\\\").replace('"', '\\"')


def render_prometheus() -> str:
    from app.invoice import cache
    L = []
    with _lock:
        reqs = dict(_requests)
        hist = {k: {"buckets": list(v["buckets"]), "sum": v["sum"], "count": v["count"]} for k, v in _hist.items()}
        counters = dict(_counters)
    L += ["# HELP http_requests_total HTTP requests by method, normalised path and status.",
          "# TYPE http_requests_total counter"]
    for (m, p, s), n in sorted(reqs.items()):
        L.append(f'http_requests_total{{method="{m}",path="{_esc(p)}",status="{s}"}} {n}')
    L += ["# HELP http_request_duration_seconds Request latency.", "# TYPE http_request_duration_seconds histogram"]
    for (m, p), h in sorted(hist.items()):
        lab = f'method="{m}",path="{_esc(p)}"'
        for b, n in zip(BUCKETS, h["buckets"]):
            L.append(f'http_request_duration_seconds_bucket{{{lab},le="{b}"}} {n}')
        L.append(f'http_request_duration_seconds_bucket{{{lab},le="+Inf"}} {h["count"]}')
        L.append(f'http_request_duration_seconds_sum{{{lab}}} {h["sum"]:.6f}')
        L.append(f'http_request_duration_seconds_count{{{lab}}} {h["count"]}')
    routes, classes, _ = _case_gauges()
    L += ["# HELP invoice_cases Stored cases by route.", "# TYPE invoice_cases gauge"]
    L += [f'invoice_cases{{route="{_esc(k)}"}} {v}' for k, v in sorted(routes.items())]
    L += ["# HELP invoice_cases_by_classification Stored cases by classification.", "# TYPE invoice_cases_by_classification gauge"]
    L += [f'invoice_cases_by_classification{{classification="{_esc(k)}"}} {v}' for k, v in sorted(classes.items())]
    cs = cache.stats()
    L += ["# TYPE doc_cache_hits_total counter", f"doc_cache_hits_total {cs['hits']}",
          "# TYPE doc_cache_misses_total counter", f"doc_cache_misses_total {cs['misses']}",
          "# TYPE doc_cache_entries gauge", f"doc_cache_entries {cs['entries']}",
          "# TYPE rate_limited_responses_total counter", f"rate_limited_responses_total {counters['rate_limited_total']}",
          "# TYPE invoice_jobs_started_total counter", f"invoice_jobs_started_total {counters['jobs_started_total']}",
          "# TYPE invoice_jobs_finished_total counter", f"invoice_jobs_finished_total {counters['jobs_finished_total']}",
          "# TYPE process_uptime_seconds gauge", f"process_uptime_seconds {time.time() - START:.1f}"]
    return "\n".join(L) + "\n"
