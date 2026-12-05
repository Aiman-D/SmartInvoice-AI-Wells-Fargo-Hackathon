#!/usr/bin/env python3
"""Throughput benchmark: N synthetic invoice pairs, 1 worker vs W workers, cold vs warm document cache.

Usage: python3 scripts/benchmark.py [--n 100] [--workers 4] [--out artifacts/output/benchmark.json]
Needs app.invoice.bench / synth (hard-case bench); also times the content-hash cache on a repeated document.
"""
import argparse
import json
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "code" / "src" / "backend"))
os.environ.setdefault("ENVIRONMENT", "test")
os.environ["SQLITE_DB_PATH"] = str(Path(tempfile.mkdtemp(prefix="uc05_bench_")) / "bench.db")


def summarise(res: dict) -> dict:
    m = res["metrics"]
    return {"n": m.get("n"), "throughput_per_min": m.get("throughput_per_min"), "p50_ms": m.get("p50_ms"),
            "p95_ms": m.get("p95_ms"), "accuracy": m.get("accuracy"), "unsafe_auto_pay": m.get("unsafe_auto_pay")}


def cache_effect() -> dict:
    from app.invoice import cache, synth
    pair = synth.generate_pair("valid", 1)
    cache.clear()
    t = time.perf_counter()
    cache.cached_load_document(pair["invoice_pdf"], pair["invoice_name"])
    cold = (time.perf_counter() - t) * 1000
    t = time.perf_counter()
    for _ in range(20):
        cache.cached_load_document(pair["invoice_pdf"], pair["invoice_name"])
    warm = (time.perf_counter() - t) * 1000 / 20
    return {"cold_ms": round(cold, 2), "warm_ms": round(warm, 3), "speedup": round(cold / warm, 1) if warm else None,
            "stats": cache.stats()}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default=str(ROOT / "artifacts" / "output" / "benchmark.json"))
    args = ap.parse_args()
    try:
        from app.invoice import bench
    except ImportError:
        print("app.invoice.bench is not available yet; nothing to benchmark.")
        return 1

    single = bench.run_bench(n=args.n, seed=args.seed, workers=1)
    multi = bench.run_bench(n=args.n, seed=args.seed, workers=args.workers)
    a, b = summarise(single), summarise(multi)
    out = {"n": args.n, "workers": args.workers, "single_worker": a, "multi_worker": b,
           "speedup": round(b["throughput_per_min"] / a["throughput_per_min"], 2)
           if a.get("throughput_per_min") and b.get("throughput_per_min") else None}
    try:
        out["cache"] = cache_effect()
    except Exception as exc:  # noqa: BLE001
        out["cache"] = {"error": str(exc)[:200]}

    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(out, indent=2))
    print(json.dumps(out, indent=2))
    print(f"\nSaved {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
