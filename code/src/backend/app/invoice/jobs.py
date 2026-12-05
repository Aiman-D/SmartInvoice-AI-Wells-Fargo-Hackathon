"""Background jobs: process the sample invoices or run the synthetic hard-case bench without blocking the API.

One job runs at a time (the rest wait as "queued"); inside a job a thread pool of INVOICE_WORKERS does the
per-invoice work. Job state lives in memory behind a lock and is polled by the UI.
"""
from __future__ import annotations

import asyncio
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Optional

from app.core import metrics
from app.core.config import settings

MAX_N = 2000
KEEP = 50

_lock = threading.Lock()
_jobs: dict[str, dict] = {}
_order: list[str] = []
_runner = ThreadPoolExecutor(max_workers=1, thread_name_prefix="job-runner")  # one job at a time
_latest_bench: dict[str, Any] = {"result": None}


def _now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def _pct(vals: list[float], p: float) -> Optional[float]:
    if not vals:
        return None
    s = sorted(vals)
    return round(s[min(len(s) - 1, int(round(p * (len(s) - 1))))], 1)


def _update(job: dict, **kw) -> None:
    with _lock:
        job.update(kw)


def _public(job: dict) -> dict:
    with _lock:
        out = {k: v for k, v in job.items() if not k.startswith("_")}
        out["result"] = job.get("result")
    return out


def latest_bench() -> Optional[dict]:
    return _latest_bench["result"]


def _bench_module():
    try:
        from app.invoice import bench  # built by another module; optional
        return bench
    except ImportError:
        return None


def bench_available() -> bool:
    return _bench_module() is not None


def start_job(kind: str, params: Optional[dict] = None, actor: str = "system",
              root_job_id: Optional[str] = None) -> dict:
    params = dict(params or {})
    if kind not in ("samples", "bench"):
        raise ValueError("kind must be 'samples' or 'bench'")
    if kind == "bench":
        if not bench_available():
            raise RuntimeError("bench module is not available in this build")
        params["n"] = max(1, min(int(params.get("n") or 200), MAX_N))
    jid = "JOB-" + uuid.uuid4().hex[:8]
    job = {"id": jid, "root_job_id": root_job_id or jid, "kind": kind, "status": "queued",
           "actor": actor, "params": params,
           "total": params.get("n", 0) if kind == "bench" else 0, "done": 0, "failed": 0,
           "created_at": _now(), "started_at": None, "finished_at": None, "throughput_per_min": 0.0,
           "p50_ms": None, "p95_ms": None, "input_tokens": 0, "output_tokens": 0, "llm_calls": 0,
           "result": None, "error": None}
    with _lock:
        _jobs[job["id"]] = job
        _order.append(job["id"])
        while len(_order) > KEEP:
            old = _order.pop(0)
            if _jobs.get(old, {}).get("status") in ("done", "failed"):
                _jobs.pop(old, None)
    metrics.inc("jobs_started_total")
    _runner.submit(_run, job)
    return _public(job)


def get_job(job_id: str) -> Optional[dict]:
    with _lock:
        job = _jobs.get(job_id)
    return _public(job) if job else None


def list_jobs(limit: int = 10) -> list[dict]:
    with _lock:
        ids = list(reversed(_order))[:limit]
        jobs = [_jobs[i] for i in ids if i in _jobs]
    return [_public(j) for j in jobs]


def retry_job(job_id: str, actor: str = "system") -> dict:
    """Retry a job while preserving root_job_id so already-sent notifications are not duplicated."""
    with _lock:
        orig = _jobs.get(job_id)
    if not orig:
        raise LookupError(f"Job {job_id} not found")
    return start_job(orig["kind"], dict(orig.get("params") or {}), actor=actor,
                     root_job_id=orig.get("root_job_id") or orig["id"])


def history(kind: Optional[str] = None, limit: int = 50) -> dict:
    """Finished jobs (newest first) plus a roll-up of their metrics."""
    from app.invoice import repository as repo
    runs = repo.list_job_runs(kind, limit)

    def avg(key: str) -> Optional[float]:
        vals = [r[key] for r in runs if isinstance(r.get(key), (int, float))]
        return round(sum(vals) / len(vals), 3) if vals else None

    ok = sum(1 for r in runs if r["status"] == "done" and not r.get("failed"))
    summary = {"runs": len(runs), "succeeded": ok, "success_rate": round(ok / len(runs), 3) if runs else None,
               "items_processed": sum(r.get("done") or 0 for r in runs),
               "items_failed": sum(r.get("failed") or 0 for r in runs),
               "avg_throughput_per_min": avg("throughput_per_min"), "avg_p50_ms": avg("p50_ms"),
               "avg_p95_ms": avg("p95_ms"), "avg_accuracy": avg("accuracy"),
               "input_tokens": sum(r.get("input_tokens") or 0 for r in runs),
               "output_tokens": sum(r.get("output_tokens") or 0 for r in runs)}
    return {"runs": runs, "summary": summary}


def last_runs() -> dict:
    """The most recently finished job overall and per kind, from the saved history (survives restarts)."""
    from app.invoice import repository as repo
    runs = repo.list_job_runs(None, 100)
    pub = lambda r: {k: v for k, v in r.items() if k != "actor"} if r else None  # noqa: E731
    by_kind = {kind: pub(next((r for r in runs if r["kind"] == kind), None)) for kind in ("samples", "bench")}
    return {"last": pub(runs[0]) if runs else None, "by_kind": by_kind}


def reset() -> None:
    """Forget finished jobs (tests)."""
    with _lock:
        for i in [i for i, j in _jobs.items() if j["status"] in ("done", "failed")]:
            _jobs.pop(i, None)
            if i in _order:
                _order.remove(i)
        _latest_bench["result"] = None


def _run(job: dict) -> None:
    _update(job, status="running", started_at=_now())
    t0 = time.perf_counter()
    try:
        result = _run_samples(job) if job["kind"] == "samples" else _run_bench(job)
        _update(job, status="done", result=result)
        if job.get("failed"):
            from app.invoice import notifications
            notifications.notify_processing_failed(
                job["id"], f"{job['failed']} item(s) failed in {job['kind']} job {job['id']}.",
                actor=job.get("actor") or "system", job_id=job["id"], source="batch_job",
                dedup_key=notifications.make_dedup_key(job["id"], "processing_failed"),
            )
    except Exception as exc:  # noqa: BLE001
        from app.invoice import notifications
        err = notifications.sanitize_error(exc)
        _update(job, status="failed", error=err)
        notifications.notify_processing_failed(
            job["id"], err, actor=job.get("actor") or "system", job_id=job["id"], source="batch_job",
            dedup_key=notifications.make_dedup_key(job["id"], "processing_failed"),
        )
    finally:
        elapsed = max(time.perf_counter() - t0, 1e-6)
        with _lock:
            if job["kind"] == "samples":
                job["throughput_per_min"] = round(job["done"] / elapsed * 60, 1)
            job["finished_at"] = _now()
            job["duration_s"] = round(elapsed, 2)
        metrics.inc("jobs_finished_total")
        _record_history(job)


def _record_history(job: dict) -> None:
    """Persist the job's headline metrics for the admin history view. Never fails the job."""
    try:
        from app.invoice import repository as repo
        with _lock:
            rec = {k: v for k, v in job.items() if not k.startswith("_") and k != "result"}
            result = job.get("result") or {}
        m = result.get("metrics") or {}
        rec.update(workers=result.get("workers"), accuracy=m.get("accuracy"), stp_rate=m.get("stp_rate"),
                   tokens_by_model=result.get("tokens_by_model") or [])
        repo.save_job_run(rec)
    except Exception:  # noqa: BLE001 - history is best-effort
        pass


def _run_samples(job: dict) -> dict:
    from app.invoice import agent  # imported late so the API module graph stays light
    params = job["params"]
    wos = params.get("wos")
    pairs = [s["wo"] for s in agent.list_samples()
             if s["has_invoice"] and s["has_work_order"] and (not wos or s["wo"] in wos)]
    use_ai = bool(params.get("use_ai", False))
    _update(job, total=len(pairs))
    expected = agent._expected()
    rows: list[dict] = []
    times: list[float] = []
    by_model: dict[str, dict] = {}

    def one(wo: str) -> None:
        t = time.perf_counter()
        try:
            inv_name, inv_b, wo_name, wo_b = agent.sample_pair(wo)
            scope = f"job:{job.get('root_job_id') or job['id']}:{wo}"
            case = asyncio.run(agent.process_case(inv_b, inv_name, wo_b, wo_name, use_ai=use_ai,
                                                  actor=job["actor"], dedup_scope=scope, job_id=job["id"]))
            exp = (expected.get(wo) or {}).get("expected")
            cost = case.get("cost") or {}
            row = {"wo": wo, "classification": case["classification"], "expected": exp,
                   "match": case["classification"] == exp if exp else None, "route": case["decision"]["route"],
                   "confidence": case["confidence"], "case_id": case["id"],
                   "input_tokens": int(cost.get("input_tokens") or 0),
                   "output_tokens": int(cost.get("output_tokens") or 0)}
            with _lock:
                rows.append(row)
                job["input_tokens"] += row["input_tokens"]
                job["output_tokens"] += row["output_tokens"]
                job["llm_calls"] += int(cost.get("llm_calls") or 0)
                for m in cost.get("by_model") or []:
                    key = f"{m.get('provider', '')}/{m.get('model', '')}"
                    agg = by_model.setdefault(key, {"provider": m.get("provider"), "model": m.get("model"),
                                                    "calls": 0, "input_tokens": 0, "output_tokens": 0})
                    for k in ("calls", "input_tokens", "output_tokens"):
                        agg[k] += int(m.get(k) or 0)
        except Exception as exc:  # noqa: BLE001
            from app.invoice import notifications
            notifications.notify_processing_failed(
                wo, f"{wo}: {notifications.sanitize_error(exc)}", actor=job.get("actor") or "system",
                job_id=job["id"], source="batch_job_item",
                dedup_key=notifications.make_dedup_key(job.get("root_job_id") or job["id"], wo, "processing_failed"),
            )
            with _lock:
                job["failed"] += 1
        finally:
            ms = (time.perf_counter() - t) * 1000
            with _lock:
                times.append(ms)
                job["done"] += 1
                job["p50_ms"], job["p95_ms"] = _pct(times, 0.5), _pct(times, 0.95)
                el = max(time.perf_counter() - t0, 1e-6)
                job["throughput_per_min"] = round(job["done"] / el * 60, 1)

    t0 = time.perf_counter()
    # Samples spend most of their time waiting on OCR and model calls, so they run in parallel. Case ids are
    # reserved atomically (repository.next_case_id) and every id allocation runs inside the locked DB session.
    workers = max(1, min(int(params.get("workers") or settings.INVOICE_WORKERS), settings.INVOICE_WORKERS))
    with ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(one, pairs))
    rows.sort(key=lambda r: r["wo"])
    return {"rows": rows, "metrics": agent.compute_metrics(rows), "workers": workers,
            "tokens_by_model": sorted(by_model.values(), key=lambda m: -(m["input_tokens"] + m["output_tokens"]))}


def _run_bench(job: dict) -> dict:
    bench = _bench_module()
    p = job["params"]

    def progress(done: int, total: int) -> None:
        _update(job, done=done, total=total)

    workers = max(1, min(int(p.get("workers") or settings.INVOICE_WORKERS), 16))
    result = bench.run_bench(n=p["n"], seed=int(p.get("seed") or 7), include_scans=bool(p.get("include_scans", False)),
                             workers=workers, progress=progress)
    m = result.get("metrics", {})
    _update(job, done=len(result.get("rows", [])), total=len(result.get("rows", [])),
            throughput_per_min=m.get("throughput_per_min", 0.0), p50_ms=m.get("p50_ms"), p95_ms=m.get("p95_ms"),
            failed=sum(1 for r in result.get("rows", []) if r.get("predicted") is None))
    summary = {"metrics": m, "rows": result.get("rows", []), "workers": workers}
    _latest_bench["result"] = summary
    return summary
