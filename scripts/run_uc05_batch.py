#!/usr/bin/env python3
"""Process the organiser sample zip offline (no server) and write the UC05 deliverables.

Usage: python3 scripts/run_uc05_batch.py [--ai] [--out artifacts/output]
Writes outcome.xlsx, payment_requests/*.json, exception_emails/*.txt and audit_log.jsonl.
"""
import argparse
import asyncio
import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "code" / "src" / "backend"))
os.environ.setdefault("ENVIRONMENT", "test")
# Fresh throw-away database so repeated runs never see each other as duplicates.
_tmp = tempfile.mkdtemp(prefix="uc05_batch_")
os.environ["SQLITE_DB_PATH"] = str(Path(_tmp) / "batch.db")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--ai", action="store_true", help="also use the configured LLM as a second reader of notes")
    ap.add_argument("--out", default=str(ROOT / "artifacts" / "output"))
    args = ap.parse_args()

    from app.invoice import agent, repository as repo
    from app.services.audit import audit_log

    result = asyncio.run(agent.run_batch(use_ai=args.ai, actor="batch-cli"))
    if not result["rows"]:
        print("No sample pairs found; check SAMPLES_ZIP / docs/Data and FAQs/data.zip")
        return 1
    out = Path(args.out)
    (out / "payment_requests").mkdir(parents=True, exist_ok=True)
    (out / "exception_emails").mkdir(parents=True, exist_ok=True)
    (out / "outcome.xlsx").write_bytes(result["xlsx"])
    for case in result["cases"]:
        wo = (case["work_order"]["fields"].get("wo_number") or {}).get("value") or case["id"]
        if case.get("payment_request"):
            (out / "payment_requests" / f"{wo}.json").write_text(json.dumps(case["payment_request"], indent=2))
        mail = case.get("exception_email")
        if mail:
            text = f"To: {mail['to']}\nCc: {', '.join(mail['cc'])}\nSubject: {mail['subject']}\n\n{mail['body']}\n"
            (out / "exception_emails" / f"{wo}.txt").write_text(text)
    with (out / "audit_log.jsonl").open("w") as f:
        for evt in reversed(audit_log.list_events(limit=1000)):
            if evt["category"] == "invoice":
                f.write(json.dumps(evt) + "\n")

    m = result["metrics"]
    print(f"Processed {m['total']} pairs. Accuracy: {m['accuracy']}  STP rate: {m['stp_rate']}  "
          f"false-positive Authorised: {m['false_positive_authorised']}")
    labels = list(m["confusion"])
    print("\nConfusion (rows = expected, columns = predicted)")
    print(f"{'':15}" + "".join(f"{p[:13]:>14}" for p in labels))
    for e in labels:
        print(f"{e:15}" + "".join(f"{m['confusion'][e][p]:>14}" for p in labels))
    print("\nMismatches:")
    for r in result["rows"]:
        if r["match"] is False:
            print(f"  {r['wo']}: predicted {r['classification']}, expected {r['expected']}")
    print(f"\nOutputs in {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
