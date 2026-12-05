"""Run the independent hold-out set (artifacts/holdout/notes_cases.json, written from the FAQ only by a
second model that never saw the rules) through the pipeline and report where it disagrees.

Usage: python3 scripts/run_holdout.py [--ai]   (--ai runs the full agent graph with the configured LLM)
"""
import argparse
import asyncio
import json
import os
import sys
import time
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "code" / "src" / "backend"))
os.environ.setdefault("ENVIRONMENT", "test")

from app.invoice import synth  # noqa: E402
from app.invoice.bench import evaluate_pair  # noqa: E402


def make_pair(case: dict, seed: int) -> dict:
    s = synth.build_spec("valid", seed)
    rng = synth.random.Random(seed)
    s["wo_desc"] = synth._desc(rng, case["wo_sd"], case["wo_lk"])
    s["wo_rows"] = synth._rows(case["wo_sd"], case["wo_lk"])
    s["inv_rows"] = synth._rows(case["inv_sd"], case["inv_lk"])
    s["wo_total"] = round(sum(r[3] for r in s["wo_rows"]), 2)
    s["inv_total"] = round(sum(r[3] for r in s["inv_rows"]) + s["tax"], 2)
    plain = case["notes"].translate(str.maketrans({"\u2014": "-", "\u2013": "-", "\u2019": "'", "\u2018": "'",
                                                   "\u201c": '"', "\u201d": '"', "\u2026": "..."}))
    s["notes"], s["annotations"] = plain.encode("latin-1", "replace").decode("latin-1"), []  # PDF core font
    return {"wo_pdf": synth.draw_work_order(s), "invoice_pdf": synth.draw_invoice(s),
            "wo_name": f"{s['wo']}.pdf", "invoice_name": f"{s['wo']}_invoice.pdf"}


async def run_ai(pair: dict, i: int) -> str:
    from app.invoice import agent
    p = await agent._pipeline(f"HOLD-{i:03d}", pair["invoice_pdf"], pair["invoice_name"], pair["wo_pdf"],
                              pair["wo_name"], use_ai=True)
    c = p["case"]
    bad = [k["id"] for k in c["checks"] if k["status"] != "PASS"]
    na = c.get("notes_analysis") or {}
    return c["classification"] + f"  [{', '.join(bad)}; notes={na.get('method')} agree={na.get('agreement')} llm={na.get('llm')}]"


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--ai", action="store_true")
    ap.add_argument("--only", default="", help="comma-separated case ids")
    ap.add_argument("--sleep", type=float, default=0, help="seconds between cases (free-tier rate limits)")
    ap.add_argument("--file", default=str(ROOT / "artifacts" / "holdout" / "notes_cases.json"))
    args = ap.parse_args()
    cases = json.load(open(args.file))
    wrong, conf = [], Counter()
    for i, c in enumerate(cases):
        if args.only and c["id"] not in args.only.split(","):
            continue
        pair = make_pair(c, 9000 + i)
        got = asyncio.run(run_ai(pair, i)) if args.ai else evaluate_pair(pair, [])["classification"]
        if args.only and c["id"] not in args.only.split(","):
            continue
        if args.sleep:
            time.sleep(args.sleep)
        cls_only = got.split("  [")[0]
        conf[(c["expected"], cls_only)] += 1
        if cls_only != c["expected"]:
            wrong.append((c["id"], c["expected"], got, c["notes"], c["why"]))
    n = sum(conf.values())
    print(f"Hold-out accuracy {'(AI on)' if args.ai else '(rules only)'}: {n - len(wrong)}/{n} = {(n - len(wrong)) / n:.1%}")
    unsafe = [w for w in wrong if w[2].startswith("Authorised")]
    print(f"Wrongly Authorised: {len(unsafe)}")
    for w in wrong:
        print(f"  {w[0]}: expected {w[1]}, got {w[2]} | notes: {w[3]!r} | why: {w[4]}")


if __name__ == "__main__":
    main()
