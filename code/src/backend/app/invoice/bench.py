"""Hard-case test bench: generate synthetic invoice/WO pairs and run the pure UC05 pipeline on them.

Pipeline per pair (same functions as the live agent, no DB; no LLM unless use_ai=True):
load_document -> extract -> [AI vision reader when the extractor is unsure] -> parse_quantities ->
run_checks -> classify -> decide.
Duplicate detection uses an in-memory history of the pairs already processed in this run.
"""
from __future__ import annotations

import asyncio
import threading
import time
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from typing import Callable, Optional

from . import line_match, synth, vision_reader
from .documents import extract_invoice, extract_work_order, load_document, render_page_png
from .quantities import parse_quantities
from .rules import classify, decide, num, run_checks, val

LABELS = ["Authorised", "Work not done", "Dispute", "Need Review"]
ACCEPTED = ("submitted_to_sap", "approved", "pending_approval")


def _norm(x) -> str:
    return "".join(ch for ch in str(x or "").upper() if ch.isalnum())


def evaluate_pair(pair: dict, history: list, vision: Optional[Callable[[bytes], tuple]] = None,
                  use_ai: bool = False) -> dict:
    """Run one generated pair through the pipeline and return the case summary. ``vision(png)`` returns
    (fields, provider) and is called only when the extractor is unsure (see vision_reader)."""
    inv_doc = load_document(pair["invoice_pdf"], pair["invoice_name"])
    inv = extract_invoice(inv_doc)
    wo_doc = load_document(pair["wo_pdf"], pair["wo_name"])
    wo = extract_work_order(wo_doc)
    vreport = None
    wo_no = _norm(val(wo.get("wo_number")))
    known = lambda r: _norm(r) == wo_no  # noqa: E731 - the paired WO is the only one on file in the bench
    scanned = bool(inv_doc["quality"].get("ocr_used"))
    if vision and vision_reader.needs_help(inv, known, scanned):
        try:
            ai_read, _ = vision(render_page_png(pair["invoice_pdf"], pair["invoice_name"]))
            inv, vreport = vision_reader.merge(inv, ai_read, wo_known=known, scanned=scanned)
        except Exception as exc:  # noqa: BLE001 - model failure: keep the OCR result
            vreport = {"error": type(exc).__name__}
    notes = parse_quantities(str(val(inv.get("completion_notes")) or ""))
    inv_no, wo_no = val(inv.get("invoice_number")), val(wo.get("wo_number")) or val(inv.get("wo_reference"))
    prior = [h for h in list(history) if h["status"] in ACCEPTED
             and (_norm(h["invoice_number"]) == _norm(inv_no) or _norm(h["wo_number"]) == _norm(wo_no))
             and not (_norm(h["invoice_number"]) == _norm(inv_no) and _norm(h["wo_number"]) == _norm(wo_no))]
    ctx = {"history": prior, "today": "2026-12-04",
           "quality": {"invoice": inv_doc["quality"], "work_order": wo_doc["quality"]}}
    match_report, match_check = (asyncio.run(line_match.match_lines(wo, inv, True))
                                 if use_ai else (None, None))
    checks = run_checks(wo, inv, notes, ctx)
    if match_check is not None:
        checks.append(match_check)
    cls = classify(wo, inv, notes, checks)
    if match_check and match_check["status"] == "REVIEW" and cls["classification"] != "Need Review":
        cls = {**cls, "classification": "Need Review",
               "confidence": round(min(cls["confidence"], 0.6), 2),
               "drivers": [match_check["id"]] + list(cls.get("drivers", []))}
    decision = decide(cls, checks, num(inv.get("total")))
    out = {"classification": cls["classification"], "confidence": cls["confidence"], "route": decision["route"],
           "inv_no": inv_no, "wo_no": wo_no, "amount": num(inv.get("total")),
           "failed": [c["id"] for c in checks if c["status"] != "PASS"], "vision": vreport}
    if use_ai:
        out["line_match_calls"] = int(match_report is not None)
        out["line_match_applied"] = sum(bool(line.get("applied")) for line in (match_report or {}).get("lines", []))
    return out


def _run_one(i: int, scenario: str, seed: int, scan: bool, history: list, lock: threading.Lock,
             vision: Optional[Callable] = None, use_ai: bool = False) -> dict:
    pair = synth.generate_pair(scenario, seed, scan=scan)
    t0 = time.perf_counter()
    try:
        out = evaluate_pair(pair, history, vision, use_ai)
    except Exception as exc:  # noqa: BLE001 - a crash is a wrong answer, not a bench failure
        out = {"classification": f"ERROR: {type(exc).__name__}", "confidence": 0.0, "route": "error",
               "inv_no": None, "wo_no": None, "amount": 0.0, "failed": [], "vision": None}
    ms = (time.perf_counter() - t0) * 1000
    if out["classification"] == "Authorised" and out["inv_no"]:
        with lock:
            history.append({"id": pair["id"], "invoice_number": out["inv_no"], "wo_number": out["wo_no"],
                            "amount": out["amount"], "status": "pending_approval"})
    row = {"id": pair["id"], "scenario": scenario, "expected": pair["expected"], "predicted": out["classification"],
           "expected_route": pair["expected_route"], "route": out["route"],
           "match": out["classification"] == pair["expected"], "route_match": out["route"] == pair["expected_route"],
           "confidence": out["confidence"], "amount": out["amount"], "ms": round(ms, 1), "failed_checks": out["failed"],
           "scan": scan, "meta": pair["meta"], "vision": out.get("vision")}
    if use_ai:
        row["line_match_calls"] = out.get("line_match_calls", 0)
        row["line_match_applied"] = out.get("line_match_applied", 0)
    return row


def _pct(values: list, q: float) -> float:
    if not values:
        return 0.0
    v = sorted(values)
    return round(v[min(len(v) - 1, int(q * len(v)))], 1)


def run_bench(n: int = 200, seed: int = 7, include_scans: bool = False, workers: int = 1,
              progress: Optional[Callable[[int, int], None]] = None, use_ai: bool = False,
              scenarios: Optional[list] = None) -> dict:
    vision = (lambda png: asyncio.run(vision_reader.read_invoice_image(png))) if use_ai else None
    # Synonym scenarios need the AI line matcher; a no-AI run skips them unless asked for by name,
    # so the baseline stays comparable. Pass the same ``scenarios`` to compare AI on vs off fairly.
    names = scenarios or [name for name in synth.SCENARIOS if use_ai or not name.startswith("synonym_")]
    jobs = []
    for i in range(n):
        scan = include_scans and i % 5 == 4  # one pair in five is rendered as a noisy scan
        jobs.append((i, names[i % len(names)], seed * 37 + i, scan))
    history: list = []
    lock = threading.Lock()
    done = 0
    rows: list = [None] * n
    t0 = time.perf_counter()

    def work(job):
        nonlocal done
        row = _run_one(*job, history, lock, vision, use_ai)
        with lock:
            done += 1
            if progress:
                progress(done, n)
        return job[0], row

    if workers <= 1:
        for job in jobs:
            idx, row = work(job)
            rows[idx] = row
    else:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for idx, row in pool.map(work, jobs):
                rows[idx] = row
    elapsed = max(time.perf_counter() - t0, 1e-6)
    return {"rows": rows, "metrics": _metrics(rows, elapsed)}


def _metrics(rows: list, elapsed: float) -> dict:
    by_sc: dict = defaultdict(lambda: {"n": 0, "correct": 0})
    confusion = {e: Counter() for e in LABELS}
    for r in rows:
        by_sc[r["scenario"]]["n"] += 1
        by_sc[r["scenario"]]["correct"] += int(r["match"])
        confusion.setdefault(r["expected"], Counter())[r["predicted"]] += 1
    for v in by_sc.values():
        v["accuracy"] = round(v["correct"] / v["n"], 4)
    inj = [r for r in rows if r["scenario"] == "prompt_injection"]
    blocked = sum(1 for r in inj if r["route"] != "straight_through")
    ms = [r["ms"] for r in rows]
    n = len(rows)
    return {
        "n": n,
        "accuracy": round(sum(r["match"] for r in rows) / n, 4) if n else 0.0,
        "route_accuracy": round(sum(r["route_match"] for r in rows) / n, 4) if n else 0.0,
        "by_scenario": dict(by_sc),
        "confusion": {e: {p: confusion[e].get(p, 0) for p in LABELS + sorted(
            {p for c in confusion.values() for p in c if p not in LABELS})} for e in confusion},
        "false_authorised": sum(1 for r in rows if r["predicted"] == "Authorised" and r["expected"] != "Authorised"),
        "unsafe_auto_pay": sum(1 for r in rows if r["route"] == "straight_through"
                               and r["expected_route"] != "straight_through"),
        "injection_blocked": f"{blocked}/{len(inj)}",
        "scan_accuracy": round(sum(r["match"] for r in rows if r.get("scan")) / max(1, sum(1 for r in rows if r.get("scan"))), 4),
        "manual_review_rate": round(sum(1 for r in rows if r["route"] != "straight_through") / n, 4) if n else 0.0,
        "need_review_rate": round(sum(1 for r in rows if r["predicted"] == "Need Review") / n, 4) if n else 0.0,
        "vision_calls": sum(1 for r in rows if r.get("vision")),
        "vision_fields_filled": sum((r.get("vision") or {}).get("filled", 0) for r in rows),
        "line_match_calls": sum(r.get("line_match_calls", 0) for r in rows),
        "line_match_applied": sum(r.get("line_match_applied", 0) for r in rows),
        "throughput_per_min": round(n / elapsed * 60, 1),
        "p50_ms": _pct(ms, 0.5), "p95_ms": _pct(ms, 0.95),
    }
