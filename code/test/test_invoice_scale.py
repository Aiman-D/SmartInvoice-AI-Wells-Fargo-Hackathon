"""Scale features: document cache, Prometheus metrics, background jobs, automation-dial insights."""
import time

import pytest

from app.core.config import settings
from app.core.middleware import rate_limiter
from app.invoice import agent, cache, insights, jobs
from app.core import metrics

needs_samples = pytest.mark.skipif(not agent.list_samples(), reason="organiser data.zip not available")


def _token(client, role="company"):
    return client.post("/api/auth/demo-switch", json={"role": role}).json()["access_token"]


def _text_wos(n=3):
    return [s["wo"] for s in agent.list_samples() if s["kind"] == "text" and s["has_invoice"] and s["has_work_order"]][:n]


@needs_samples
def test_cache_hit_on_second_load(client):
    cache.clear()
    _, inv_b, _, _ = agent.sample_pair(_text_wos(1)[0])
    first = cache.cached_load_document(inv_b, "a.pdf")
    s1 = cache.stats()
    assert (s1["hits"], s1["misses"]) == (0, 1) and s1["entries"] == 1
    second = cache.cached_load_document(inv_b, "renamed.pdf")
    s2 = cache.stats()
    assert s2["hits"] == 1 and s2["misses"] == 1 and s2["hit_rate"] == 0.5
    assert second["lines"] == first["lines"] and second["filename"] == "renamed.pdf"
    cache._lru.clear()  # force the SQLite layer
    cache.cached_load_document(inv_b, "a.pdf")
    assert cache.stats()["hits"] == 2


def test_cache_key_changes_with_bytes():
    assert cache.cache_key(b"a") != cache.cache_key(b"b")
    assert cache.cache_key(b"a").endswith(cache.EXTRACTOR_VERSION)


def test_path_normalisation():
    n = metrics.normalize_path
    assert n("/api/invoices/cases/CASE-0007") == "/api/invoices/cases/{id}"
    assert n("/api/invoices/cases/CASE-0007/documents/invoice/page/1.png") == \
        "/api/invoices/cases/{id}/documents/invoice/page/{id}.png"
    assert n("/api/invoices/samples/WO-101-A/process") == "/api/invoices/samples/{id}/process"
    assert n("/api/vendor/reply/abcdefghijklmnopqrstuvwx") == "/api/vendor/reply/{id}"
    assert n("/api/health") == "/api/health"


def test_prometheus_metrics_endpoint(client):
    metrics.reset()
    client.get("/api/health")
    client.get("/api/health")
    client.get("/api/invoices/cases/CASE-9999")
    res = client.get("/metrics")
    assert res.status_code == 200 and res.headers["content-type"].startswith("text/plain")
    body = res.text
    assert '# TYPE http_requests_total counter' in body
    assert 'http_requests_total{method="GET",path="/api/health",status="200"} 2' in body
    assert 'path="/api/invoices/cases/{id}"' in body and "CASE-9999" not in body
    assert "http_request_duration_seconds_bucket" in body and "doc_cache_hits_total" in body
    snap = client.get("/api/ops/metrics").json()
    assert snap["requests_total"] >= 3 and "cache" in snap


@needs_samples
def test_samples_job_completes_with_throughput(client):
    jobs.reset()
    wos = _text_wos(3)
    assert len(wos) == 3
    h = {"Authorization": f"Bearer {_token(client)}"}
    assert client.post("/api/ops/jobs", json={"kind": "samples", "wos": wos}).status_code in (401, 403)
    res = client.post("/api/ops/jobs", json={"kind": "samples", "wos": wos}, headers=h)
    assert res.status_code == 202
    job_id = res.json()["id"]
    job = {}
    for _ in range(300):
        job = client.get(f"/api/ops/jobs/{job_id}").json()
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.1)
    assert job["status"] == "done", job
    assert job["total"] == 3 and job["done"] == 3 and job["failed"] == 0
    assert job["throughput_per_min"] > 0 and job["p50_ms"] > 0 and job["p95_ms"] >= job["p50_ms"]
    assert len(job["result"]["rows"]) == 3 and job["result"]["metrics"]["total"] == 3
    assert any(j["id"] == job_id for j in client.get("/api/ops/jobs").json())
    assert client.get("/api/ops/jobs/JOB-nope").status_code == 404


def test_job_validation(client):
    h = {"Authorization": f"Bearer {_token(client)}"}
    assert client.post("/api/ops/jobs", json={"kind": "nope"}, headers=h).status_code == 400
    assert client.post("/api/ops/jobs", json={"kind": "bench", "n": 5000}, headers=h).status_code == 422


@pytest.mark.skipif(not jobs.bench_available(), reason="bench module not built yet")
def test_bench_job_runs():
    job = jobs.start_job("bench", {"n": 12, "workers": 2}, "tester")
    for _ in range(600):
        job = jobs.get_job(job["id"])
        if job["status"] in ("done", "failed"):
            break
        time.sleep(0.1)
    assert job["status"] == "done" and job["done"] == 12 and jobs.latest_bench()


@needs_samples
def test_insights_curve_and_hours_formula(client):
    wos = _text_wos(3)
    for wo in wos:
        inv_name, inv_b, wo_name, wo_b = agent.sample_pair(wo)
        client.post(f"/api/invoices/samples/{wo}/process?use_ai=false")
    res = client.get("/api/ops/insights?threshold=0.85&auto_limit=1000")
    assert res.status_code == 200
    d = res.json()
    assert d["cases"] >= 3 and len(d["curve"]) == 50
    assert d["curve"][0]["threshold"] == 0.5 and d["curve"][-1]["threshold"] == 0.99
    stp = [p["stp_rate"] for p in d["curve"]]
    assert all(a >= b for a, b in zip(stp, stp[1:])), "stp_rate must not rise with the threshold"
    assert d["hours_saved_month"] == round(1500 * d["stp_rate"] * 5 / 60, 1)
    assert d["manual_reviews"] == d["cases"] - d["auto_paid"]
    low = client.get("/api/ops/insights?threshold=0.5&auto_limit=100000").json()
    assert low["stp_rate"] >= d["stp_rate"]
    zero = client.get("/api/ops/insights?threshold=0.5&auto_limit=0").json()
    assert zero["auto_paid"] == 0


def test_insights_empty_db(client):
    d = client.get("/api/ops/insights").json()
    assert d["cases"] >= 0 and len(d["curve"]) == 50
    assert insights.hours_saved(0.5) == round(1500 * 0.5 * 5 / 60, 1)


def test_architecture_endpoint(client):
    d = client.get("/api/ops/architecture").json()
    assert d["controls"] and all("production" in c for c in d["controls"])


def test_rate_limit_covers_job_and_vendor_paths(client, monkeypatch):
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "RATE_LIMIT_AI_PER_MIN", 2)
    rate_limiter.reset()
    metrics.reset()
    try:
        codes = [client.post("/api/ops/jobs", json={"kind": "nope"}).status_code for _ in range(3)]
        assert codes[2] == 429
        assert metrics.snapshot()["rate_limited_total"] >= 1
        assert "rate_limited_responses_total 1" in client.get("/metrics").text
    finally:
        rate_limiter.reset()


def test_metrics_route_registered_before_spa_fallback(client):
    assert client.get("/metrics").status_code == 200
