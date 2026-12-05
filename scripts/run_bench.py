#!/usr/bin/env python3
"""Run the UC05 hard-case bench and write artifacts/output/bench_report.json.

Usage: python3 scripts/run_bench.py [--n 400] [--seed 7] [--scans] [--workers 4] [--ai]
--ai turns on the AI vision reader for invoices the extractor is unsure about (needs a model key; writes
bench_report_ai.json).
--scans renders one pair in five as a skewed noisy scan (needs Tesseract, i.e. Docker).
"""
import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "code" / "src" / "backend"))
os.environ.setdefault("ENVIRONMENT", "test")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--n", type=int, default=400)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--scans", action="store_true")
    ap.add_argument("--workers", type=int, default=1)
    ap.add_argument("--ai", action="store_true")
    ap.add_argument("--scenarios", default=None, help="comma-separated scenario names (default: all)")
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    from app.invoice.bench import run_bench

    out = args.out or str(ROOT / "artifacts" / "output" / ("bench_report_ai.json" if args.ai else "bench_report.json"))
    res = run_bench(n=args.n, seed=args.seed, include_scans=args.scans, workers=args.workers, use_ai=args.ai,
                    scenarios=args.scenarios.split(",") if args.scenarios else None)
    m = res["metrics"]
    print(f"{'Scenario':28}{'n':>5}{'correct':>9}{'accuracy':>10}")
    for name, v in sorted(m["by_scenario"].items()):
        print(f"{name:28}{v['n']:>5}{v['correct']:>9}{v['accuracy']:>10.1%}")
    print(f"\nOverall accuracy {m['accuracy']:.1%} | route accuracy {m['route_accuracy']:.1%} | "
          f"false Authorised {m['false_authorised']} | unsafe auto-pay {m['unsafe_auto_pay']} | "
          f"injection blocked {m['injection_blocked']}")
    print(f"Throughput {m['throughput_per_min']}/min | p50 {m['p50_ms']} ms | p95 {m['p95_ms']} ms")
    print(f"Scan accuracy {m['scan_accuracy']:.1%} | manual review {m['manual_review_rate']:.1%} | "
          f"Need Review {m['need_review_rate']:.1%} | vision calls {m['vision_calls']} | fields filled {m['vision_fields_filled']}")
    wrong = [r for r in res["rows"] if not r["match"] or not r["route_match"]]
    for r in wrong[:15]:
        print(f"  MISS {r['id']}: expected {r['expected']}/{r['expected_route']} got {r['predicted']}/{r['route']} "
              f"failed={r['failed_checks']}")
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"params": {"n": args.n, "seed": args.seed, "scans": args.scans}, **res}, indent=2))
    print(f"Report written to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
