"""Operations endpoints: background jobs, metrics snapshot, automation-dial insights, architecture notes."""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field

from app.core import metrics
from app.core.config import settings
from app.core.security import require_roles_if_rbac
from app.invoice import cache, insights, jobs, autopay

router = APIRouter(prefix="/ops", tags=["ops"])
root_router = APIRouter(tags=["ops"])  # mounted without /api so Prometheus can scrape /metrics


class JobIn(BaseModel):
    kind: str
    n: Optional[int] = Field(None, ge=1, le=jobs.MAX_N)
    include_scans: bool = False
    use_ai: bool = False
    workers: Optional[int] = Field(None, ge=1, le=16)
    wos: Optional[list[str]] = None


@router.post("/jobs", status_code=202)
def create_job(body: JobIn, user=Depends(require_roles_if_rbac("company", "admin"))):
    actor = (user or {}).get("email") or (user or {}).get("sub") or "system"
    params = body.model_dump(exclude_none=True)
    kind = params.pop("kind")
    try:
        return jobs.start_job(kind, params, actor)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except RuntimeError as exc:
        raise HTTPException(501, str(exc))


@router.get("/jobs")
def list_jobs():
    return jobs.list_jobs(10)


@router.get("/jobs/last")
def last_job_runs():
    """Last finished job overall and per kind, so the Scale page can show results after a reload."""
    return jobs.last_runs()


@router.get("/jobs/history")
def job_history(kind: Optional[str] = Query(None, pattern="^(samples|bench)$"),
                limit: int = Query(50, ge=1, le=500),
                _user=Depends(require_roles_if_rbac("admin"))):
    """Admin: metrics of every finished batch job, persisted across restarts."""
    return jobs.history(kind, limit)


@router.get("/jobs/{job_id}")
def get_job(job_id: str):
    job = jobs.get_job(job_id)
    if not job:
        raise HTTPException(404, "Job not found")
    return job


@router.post("/jobs/{job_id}/retry", status_code=202)
def retry_job(job_id: str, user=Depends(require_roles_if_rbac("company", "admin"))):
    actor = (user or {}).get("email") or (user or {}).get("sub") or "system"
    try:
        return jobs.retry_job(job_id, actor=actor)
    except LookupError as exc:
        raise HTTPException(404, str(exc))


@router.get("/metrics")
def metrics_snapshot():
    return metrics.snapshot()


@router.get("/insights")
def get_insights(threshold: Optional[float] = Query(None, ge=0.0, le=1.0),
                 auto_limit: Optional[float] = Query(None, ge=0)):
    live = autopay.current()
    return insights.compute(live["threshold"] if threshold is None else threshold,
                            live["auto_limit"] if auto_limit is None else auto_limit)


class PolicyIn(BaseModel):
    threshold: float
    auto_limit: float


@router.get("/policy")
def get_policy():
    """The live auto-pay policy the agent uses for new invoices."""
    return autopay.current()


@router.put("/policy")
def set_policy(body: PolicyIn, user=Depends(require_roles_if_rbac("admin"))):
    """Admin only: change the auto-pay threshold and limit. Applies to invoices processed from now on; logged."""
    actor = (user or {}).get("email") or (user or {}).get("sub") or "system"
    try:
        return autopay.save(body.threshold, body.auto_limit, actor)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.get("/architecture")
def architecture():
    return {
        "summary": "Stateless FastAPI workers over SQLite today; each control below maps to a production component.",
        "bench_available": jobs.bench_available(),
        "settings": {"workers": settings.INVOICE_WORKERS, "rate_limit_ai_per_min": settings.RATE_LIMIT_AI_PER_MIN,
                     "max_job_size": jobs.MAX_N, "confidence_threshold": autopay.threshold(),
                     "auto_pay_limit": autopay.auto_limit()},
        "controls": [
            {"name": "Content-hash document cache", "status": "implemented",
             "detail": "sha256(file) + extractor version keys parsed text/OCR in an LRU and SQLite; repeats skip OCR.",
             "production": "Redis or object store keyed by the same hash."},
            {"name": "Parallel workers", "status": "implemented",
             "detail": f"Thread pool of {settings.INVOICE_WORKERS} per job; one job runs at a time, others queue.",
             "production": "Queue (SQS/Kafka) feeding autoscaled worker pods."},
            {"name": "Progress and throughput tracking", "status": "implemented",
             "detail": "Jobs expose done/total, throughput per minute and p50/p95 latency for polling.",
             "production": "Same job API, state in a shared store."},
            {"name": "Rate limiting", "status": "implemented",
             "detail": "Per-IP fixed windows on auth, AI, vendor-reply and job endpoints; 429 with Retry-After.",
             "production": "API gateway limits plus shared counters across replicas."},
            {"name": "Metrics", "status": "implemented",
             "detail": "Prometheus text at /metrics: request counters, latency histogram, cases by route, cache hits.",
             "production": "Prometheus + Grafana alerts on error rate, queue depth, p95."},
            {"name": "Idempotent payments", "status": "implemented",
             "detail": "Idempotency-Key on SAP submission so retries never double-pay.",
             "production": "Same key honoured by the real SAP API."},
            {"name": "Database", "status": "demo",
             "detail": "SQLite with WAL and a single write lock.", "production": "PostgreSQL with connection pooling."},
        ],
    }


@root_router.get("/metrics", response_class=PlainTextResponse, include_in_schema=False)
def prometheus():
    return PlainTextResponse(metrics.render_prometheus(), media_type="text/plain; version=0.0.4")
