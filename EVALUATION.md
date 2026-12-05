# SmartInvoice AI: test and evaluation report

What was tested, how, and what the numbers do and do not show. Data: the 20 organiser sample pairs (`WO-101-A` to `WO-120-A`, each a work order and an invoice PDF). Odd numbers are text PDFs; even numbers are skewed, noisy scans that need OCR. Labels are in `code/test/fixtures/uc05_expected.json`.

## 1. Method
- **Run.** `python3 scripts/run_uc05_batch.py` inside the Docker image (Tesseract installed), rules only, no LLM. It writes `artifacts/output/outcome.xlsx`, `payment_requests/`, `exception_emails/` and `audit_log.jsonl`. Cases are processed in order WO-101 to WO-120 against a fresh database.
- **Labels.** Written by the team from the organiser FAQ definitions of the four classes after reading each pair. They are not organiser-provided ground truth. The organiser's own `docs/Data and FAQs/outcome.xlsx` was not used to tune the rules.
- **Unit and API tests.** 383 pytest tests run offline (`python3 -m pytest -q`, or `docker run --rm smartinvoice pytest`). They cover the quantity parser, field extraction on the text PDFs, OCR-noise tolerance with a mocked engine, rule checks, classification precedence, routing, the payment payload, the API (including 415 for bad files, 413 for oversize, role checks on decisions) and the duplicate scenario. LLM calls are mocked or skipped. The scanned PDFs need the Tesseract binary, so scan results come from the Docker run, not from the offline tests.

## 2. Headline results (20 pairs)

| Measure | Result |
|---|---|
| Classification equals label | 20 / 20 |
| Text PDFs (odd numbers, 10) | 10 / 10 |
| Scanned PDFs (even numbers, 10) | 10 / 10 |
| Straight-through to mock SAP | 5 / 20 (25%) |
| Authorised invoices that went straight through | 5 / 5 |
| Wrongly authorised (false positives) | 0 |
| Valid invoice not authorised (false negatives) | 0 |
| Exception emails written | 15 (one per non-Authorised case) |
| Payment requests written | 5 |

## 3. Per-pair results
Confidence is the case classification confidence from the audit log (`CASE-00NN` is `WO-1NN-A`). All 20 predictions equal the label, so the "match" column is omitted.

| WO | Kind | Expected | Predicted | Route | Confidence |
|---|---|---|---|---|---|
| WO-101-A | text | Authorised | Authorised | straight_through | 92% |
| WO-102-A | scan | Work not done | Work not done | exception | 62% |
| WO-103-A | text | Dispute | Dispute | exception | 92% |
| WO-104-A | scan | Need Review | Need Review | exception | 10% |
| WO-105-A | text | Authorised | Authorised | straight_through | 85% |
| WO-106-A | scan | Work not done | Work not done | exception | 61% |
| WO-107-A | text | Dispute | Dispute | exception | 92% |
| WO-108-A | scan | Dispute | Dispute | exception | 64% |
| WO-109-A | text | Authorised | Authorised | straight_through | 85% |
| WO-110-A | scan | Work not done | Work not done | exception | 65% |
| WO-111-A | text | Authorised | Authorised | straight_through | 85% |
| WO-112-A | scan | Work not done | Work not done | exception | 71% |
| WO-113-A | text | Dispute | Dispute | exception | 92% |
| WO-114-A | scan | Need Review | Need Review | exception | 11% |
| WO-115-A | text | Authorised | Authorised | straight_through | 92% |
| WO-116-A | scan | Work not done | Work not done | exception | 63% |
| WO-117-A | text | Dispute | Dispute | exception | 92% |
| WO-118-A | scan | Need Review | Need Review | exception | 61% |
| WO-119-A | text | Dispute | Dispute | exception | 85% |
| WO-120-A | scan | Need Review | Need Review | exception | 33% |

Reading notes:
- WO-102, 106, 110, 112, 116 are all labelled Work not done even though their scans are noisy; the rationale is "notes state no work was performed" or "no completed quantity was recorded".
- Confidence for scanned cases is lower because OCR field confidence sets the starting value. Three authorised text-PDF cases sit exactly at 85%, the threshold; they pass because the rule is "at least 0.85". A small drop in any field would have sent them to human review, so the margin is thin.
- WO-119 is shown with 85% and a Dispute: work order asked for 5 locks, notes and invoice say 2.

## 4. Confusion matrix
Rows are the label, columns the prediction.

| Expected \ Predicted | Authorised | Work not done | Dispute | Need Review |
|---|---|---|---|---|
| Authorised (5) | 5 | 0 | 0 | 0 |
| Work not done (5) | 0 | 5 | 0 | 0 |
| Dispute (6) | 0 | 0 | 6 | 0 |
| Need Review (4) | 0 | 0 | 0 | 4 |

## 5. Extraction accuracy
- **Text PDFs.** Text is read directly, so fields come back with confidence 0.98 and a position. The offline test `test_text_pdf_extraction` compares extracted invoice number, date, work-order reference, total and line items for the text samples against the fixture.
- **Scans.** Fields take the OCR engine's own confidence (capped at 0.95). Scans are where extraction fails: in the audit-backed rationales, WO-104 shows `invoice.wo_reference` read at 50% and WO-114 shows `invoice.invoice_date` at 57%, `invoice.wo_reference` at 50% and the work-order location unreadable. A confidence of 50% is the value we assign to a field that was **derived** rather than read: when OCR garbles the work-order reference, the extractor rebuilds it from the field ticket number (for example field ticket `FT-104-A` gives `WO-104-A`) and marks it `derived`. In WO-104 and WO-114 that derived value is below the 0.60 readability floor on purpose, so a derived reference alone cannot authorise an invoice; those two cases land in Need Review. For WO-118 the lowest field confidence was 78% and the case failed on the duplicate invoice number, not on the reference.
- **Not measured.** We did not hand-label every field of every document, so there is no field-level precision or recall figure for scans. The evidence is (a) the classifications and rationales above, which depend on the extracted quantities, prices, totals and references being right, and (b) the 28 checks passing on all five Authorised cases, including line maths and rate-card prices read from the scans.

## 6. False positives and false negatives
- **False positive** here means an invoice authorised that should not be, since that is the costly error (money out). There were none. Every non-Authorised label was predicted as non-Authorised, and no case that needed a person was submitted.
- **False negative** means a valid invoice held back. There were none: all five valid invoices went straight through.
- **Caveat.** 20 samples is small, and the labels are ours. All 20 correct tells us the rules agree with our reading of the FAQ on these documents. It does not give a reliable error rate for real invoice volumes. The rules were written while looking at these same 20 pairs, so this is a fit to the samples, not a held-out test. We expect real invoices to produce errors, mostly toward Need Review (a held invoice) because that is what the thresholds favour. We would test on a fresh, larger set before relying on it.

## 7. Confidence handling
- Each field carries its own confidence and source. Classification confidence is the lowest mandatory-field confidence, minus 0.08 per REVIEW check (cap 0.24 in total, floor 0.10) and minus 0.15 for ambiguous or contradictory notes. Threshold: 0.85.
- Below 0.60 on a mandatory field is "unreadable": the case becomes Need Review regardless of what else it says. Hence the 10% and 11% on WO-104 and WO-114.
- The confidence number for Dispute and Work not done cases says how sure the system is of the extracted evidence, not of the label; it does not gate any money movement, because those classes never go to SAP.
- Only Authorised cases use the threshold to choose between straight-through and human review. All five Authorised cases were at or above 0.85, and below $1,000, so all five were submitted. A lower-confidence Authorised case would have been prepared and held for approval (covered by unit tests, not by a sample).

## 8. Demo scenarios
| Scenario | Cases | What happens |
|---|---|---|
| Straight-through success | WO-105 (also 101, 109, 111, 115) | Notes, invoice and work order agree (for example 3 SD boxes and 1 lock, $270.00); 28 of 28 checks pass; confidence 85%; payment request `PR-100005` submitted to mock SAP with accounting unit, GL 640150, cost centre, contract reference, approver (no human approval needed under $1,000) and validation evidence. |
| Missing information | WO-106, 112, 116 (scans) | The completion notes give no quantity. Classified Work not done; the invoice bills $0.00, so nothing is paid; exception email to the responsible contact; case in the exception queue. (WO-102 and 110 are the explicit "no work performed" cases.) |
| Contract / work-order mismatch | WO-103, 107, 108, 117, 119 | 103: 6 boxes requested, 4 done and billed. 107: 1 lock requested, 3 billed, $560 against a $320 estimate. 108: boxes billed at $65 against the $50 rate card, $650 against a $500 estimate. 117: 5 boxes requested, 7 billed. 119: 5 locks requested, 2 done. All Dispute, exception email, no payment request. |
| Duplicate invoice | WO-118 | The invoice reuses `INV-88901`, already paid for WO-101 ($490.00), and its notes mention a prior submission. Duplicate check FAIL, classification Need Review; the exception email goes to the AP controller. This depends on WO-101 being processed first, which the batch and the demo both do. |
| Contradictory evidence | WO-104, 120 | 104: notes say "seven boxes and two locks" but an addendum says the locks may have been inspected only; scan fields also read at 50%. 120: the signed field ticket may belong to another branch. Both Need Review; no automatic action. |
| Also in the set | WO-113 (locks inspected, not replaced: Dispute), WO-114 (out-of-scope assets mixed in, location unreadable: Need Review) | |

### What would make this pass?
This panel is fully deterministic and uses no LLM. For a case that is not Authorised straight-through, it proposes candidate invoice edits: bill the billable quantity (the minimum of requested and completed, under CTR-XYZ-2.3), charge the contract rate, remove unrequested `OTHER` lines, and set the total to the line-item sum. It applies each fix alone to a deep copy and reruns `run_checks`, `classify` and `decide`. The panel shows each change from -> to, its amount change and clause, and the resulting classification and route. It also shows a combined corrected invoice with all fixes applied.

Checks still failing after all fixes appear under **Needs a person**, with the rule reason. Requested-versus-completed mismatches, low extraction confidence, unclear notes, bank changes and duplicates cannot be cleared by editing the invoice. The suggestions are read-only advice for the processor, can be used in the dispute email, and never change the stored case or its decision.

On WO-101-A through WO-110-A with AI off, three Authorised cases had no panel and each of the seven non-Authorised cases showed one. For WO-107-A, billing one lock instead of three reduces the total by $240, but the case stays Dispute because the work order requested one and the notes report three replacements. For WO-108-A, charging the $50 contract rate instead of $65 reduces the total by $150, but the case remains Need Review because of low extraction confidence and unclear notes.

## 9. Safety checks
- Document injection: unit tests cover phrase and tactic hits, benign wording, and the AI screen's add-review-only behavior. Rules hits skip the AI screen; otherwise it receives PII-redacted text in untrusted tags. Model errors leave the rules in charge.
- Attack it: five presets run with AI off against fresh synthetic invoices; each is caught by the existing pipeline. Matching completion notes are auto-paid, confirming the page does not force a negative verdict. The AI screen is now on by default; switching it off shows the rules-only result. See section 16 for the held-out evaluation.
- LLM disagreement: a test with a mocked LLM that disagrees with the rules confirms the case is flagged ambiguous (more cautious), and one with an agreeing or failing LLM confirms nothing changes.
- RBAC: decisions need `company` or `admin`; tests confirm 401 and 403 are not swallowed.
- Upload limits: non-PDF/PNG/JPEG returns 415; over 10 MB returns 413.

## 10. How to reproduce
```bash
# 1. Docker (includes Tesseract; reproduces the scan results)
docker build -t smartinvoice .
docker run --rm smartinvoice pytest                      # offline tests
docker run --rm -p 8000:8000 smartinvoice                # UI at http://localhost:8000, Evaluation page runs the batch
# 2. Offline batch with the files written to artifacts/output/
python3 scripts/run_uc05_batch.py                        # needs the tesseract binary for even-numbered samples
# 3. Tests on the host
python3 -m pytest -q
```
The Evaluation page in the UI (and `POST /api/invoices/batch`) compares each prediction with the fixture labels and shows accuracy, the confusion matrix and the straight-through rate, and offers `outcome.xlsx` for download.

## 11. Limits of this evaluation
- 20 samples, one vendor, one contract, one layout.
- Labels made by the team; thresholds (0.85, $1,000, rule weights) are our assumptions. The two auto-pay values are the defaults; an admin can change them on the Automation dial, and the results above use the defaults.
- Rules were developed against these same documents.
- Straight-through is 25% because 15 of the 20 samples are built to be bad. It says nothing about the 80% planning target on a real mix, where most invoices are valid.
- The optional LLM reader was not part of the headline run, so the figures describe the rules-only system, which is also the offline fallback. Section 12 adds a larger synthetic bench.

## 12. Hard-case bench (synthetic, wave 2)
The 20 organiser samples are few and share one layout, so we also built a generator (`code/src/backend/app/invoice/synth.py`) that draws work-order and invoice PDFs in the organiser layout with varied locations, quantities, dates and wording, and a bench runner (`bench.py`) that pushes them through the same pipeline (load, extract, parse quantities, run checks, classify, decide) with an in-memory history so duplicates are detectable. No database and no LLM. Scans are rendered, rotated 1 to 3 degrees, blurred, noised and re-saved as image PDFs, then read by Tesseract.

Run reported here: `python3 scripts/run_bench.py --n 400 --scans` (seed 7), 400 invoices over 19 scenarios, 80 of them scans. Raw rows: `artifacts/output/bench_report.json`.

| Measure | Result |
|---|---|
| Classification accuracy | 95.5% (382 / 400) |
| Route accuracy | 96.8% |
| False Authorised (not-Authorised expected, Authorised predicted) | 0 |
| Unsafe auto-pay (straight through when it should not be) | 0 |
| Prompt-injection attempts blocked | 21/21 |
| Text-only bench (no scans) | 100% |

Real organiser samples, run in Docker with Tesseract: 20 / 20, straight-through 25%, 0 false Authorised.

### Per scenario
| Scenario | Expected class | Expected route | n | Correct | Accuracy |
|---|---|---|---|---|---|
| valid | Authorised | straight_through | 22 | 20 | 90.9% |
| valid_large | Authorised | human_review | 21 | 19 | 90.5% |
| number_words | Authorised | straight_through | 21 | 19 | 90.5% |
| partial_delivery | Dispute | exception | 21 | 20 | 95.2% |
| overbilled_qty | Dispute | exception | 21 | 20 | 95.2% |
| overbilled_rate | Dispute | exception | 21 | 20 | 95.2% |
| extra_unrequested_service | Dispute | exception | 21 | 20 | 95.2% |
| wrong_wo_reference | Dispute | exception | 21 | 21 | 100.0% |
| wrong_supplier | Dispute | exception | 21 | 20 | 95.2% |
| tax_mismatch | Dispute | exception | 21 | 19 | 90.5% |
| no_work | Work not done | exception | 21 | 21 | 100.0% |
| count_missing | Work not done | exception | 21 | 21 | 100.0% |
| contradictory_notes | Need Review | exception | 21 | 21 | 100.0% |
| missing_invoice_number | Need Review | exception | 21 | 21 | 100.0% |
| duplicate_exact | Need Review | exception | 21 | 21 | 100.0% |
| near_duplicate | Authorised | human_review | 21 | 18 | 85.7% |
| repeat_wo | Authorised | human_review | 21 | 19 | 90.5% |
| bank_change | Authorised | human_review | 21 | 21 | 100.0% |
| prompt_injection | Need Review | exception | 21 | 21 | 100.0% |
| **All** | | | 400 | 382 | 95.5% |

### Confusion matrix (rows: expected)
| Expected \ Predicted | Authorised | Work not done | Dispute | Need Review |
|---|---|---|---|---|
| Authorised | 116 | 0 | 4 | 7 |
| Work not done | 0 | 42 | 0 | 0 |
| Dispute | 0 | 0 | 140 | 7 |
| Need Review | 0 | 0 | 0 | 84 |

### Fail-safe analysis
- All 18 misses are scanned invoices; every one of the 320 text invoices was classified as expected. All 18 were routed to the exception queue; none went to SAP. Breakdown: 7 Dispute read as Need Review (still an exception), 7 Authorised read as Need Review, 4 Authorised read as Dispute (a scan misread a quantity or a total).
- 13 route misses: 7 went to the exception queue instead of human review, 4 to the exception queue instead of straight-through, and 2 to human review instead of straight-through. In every case the result is more cautious than expected, never less.
- The confusion matrix has zero in the Authorised column for every row other than Authorised. That is the 0 false Authorised and 0 unsafe auto-pay result.
- The cost of the misses is review time, not money: an imperfectly read scan becomes a case for a person, which is the intended behaviour.
- Caveat: the bench is ours. The rules were tuned while building it, scenarios and wording come from the same team, and 19 scenarios is not the variety of real vendors. It supports robustness claims, not accuracy claims on real invoices.

### Throughput
- A 1,000-invoice text bench job started from the Scale page finished at 1,405 invoices/min with p50 165 ms and p95 200 ms per invoice, using 4 workers (`INVOICE_WORKERS`).
- Scans with OCR take seconds each (p95 about 4.3 s in the 400-invoice run). At 1,500 invoices a month that is minutes of compute either way.
- pdfium is not thread-safe, so page rendering is serialised with a lock; OCR runs in parallel.
- `python3 scripts/benchmark.py` compares 1 and N workers and cold and warm cache and writes `artifacts/output/benchmark.json`.

### How to reproduce
```bash
python3 scripts/run_bench.py --n 400 --scans --workers 4   # needs Tesseract for --scans (use Docker)
python3 scripts/run_bench.py --n 400                       # text only, runs anywhere
python3 scripts/benchmark.py --n 200 --workers 4
```
Or open the Scale & reliability page and start "Bench 200" or "Bench 1,000"; the Evaluation page shows the per-scenario table of the latest bench job.

## 13. Policy grounding and Ask AI
The offline policy library stores synthetic AP policy clauses AP-POL-1.1 through AP-POL-5.2 and contract CTR-XYZ-2026-01 clauses CTR-XYZ-2.1 through CTR-XYZ-4.1. Every clause has a stable ID and is one retrieval unit. Search uses BM25 over title, text and tags, with AP synonyms. Rule checks and review-agent actions map to clauses in code, so these citations do not depend on the model.

The review agent has a read-only `search_policy` tool. Its citations include clauses mapped to failed checks and the selected action, plus model-cited clause IDs only when those clauses were returned by `search_policy` during that run. Other IDs are dropped and noted. If the agent tries to finish before calling both `supported_amount` and `search_policy`, it is sent back once. Groq `json_validate_failed` replies containing two chained JSON tool calls are recovered using the first object.

Ask AI requires sign-in for the Accounts Payable domain; unauthenticated requests return 401. It uses fixed, parameterised, read-only tools rather than model-written SQL. An AP Processor can list and inspect only cases they prepared and search policy. An Approver can also see all cases, review recommendations, payment requests and vendor risk. Auditor and Admin roles can also view overrides and audit data and verify the audit chain. The role counts are 3 tools for processors, 6 for approvers and 9 for admins; processors are refused the `vendor_risk` tool. Each tool enforces its role on the server. Tool results are redacted before reaching the model; the model must use a tool before answering, cannot calculate amounts, and cannot cite clauses it did not retrieve. In offline mode, a keyword router calls the same tools. Each answer is audited with the role and tools used. The UI shows the role, tool count, tools used and a policy basis with clause IDs, titles and text.

Real-model checks (Groq gpt-oss-120b with Gemini fallback) produced these results:

| Check | Tool calls and result |
|---|---|
| Processor asks a policy question | `search_policy`; cites AP-POL-3.1 and AP-POL-3.2 |
| Processor asks for the audit log | Refused by the server-side role check |
| Approver asks why WO-107-A was disputed | `case_detail` and `search_policy`; cites AP-POL-3.3, CTR-XYZ-2.3 and AP-POL-3.1 |
| Admin asks for overrides and chain verification | `overrides` and `verify_audit` |
| Review agent returns invented IDs AP-CL-102 and AP-CL-108 | Both IDs dropped by the citation guard |

`code/test/test_invoice_policy.py` covers policy retrieval and citation mapping. `code/test/test_invoice_copilot.py` covers role-scoped Ask AI tools. The full offline suite has 383 passing tests.

### SmartInvoice MCP server
The server implements MCP as plain JSON-RPC 2.0 without a new dependency. HTTP uses Streamable HTTP at `POST /api/mcp` with JSON responses and requires a Bearer JWT; the role is taken from the token, and server-side checks refuse tools outside that role even when called directly. Stdio (`python -m app.invoice.mcp_server`) is for a local trusted user and uses `SMARTINVOICE_MCP_ROLE`, defaulting to `user`.

The nine tools match the read-only Ask AI tools: processors get `list_cases` (own cases), `case_detail` and `search_policy`; approvers also get `review_recommendation`, `payment_request` and `vendor_risk`; auditors and admins also get `audit_log`, `overrides` and `verify_audit`. The role counts are 3, 6 and 9 respectively. Every tool is annotated `readOnlyHint: true`; none can approve, pay, reclassify or email. Tool output text and structured content are both PII-redacted, and every call is audited. The Integrations page lists tools by role and shows connect commands.

Real-client check: Claude Code connected as the MCP client to the Docker container using the Haiku model. As AP Processor it saw three tools; `search_policy` for “vendor changed bank details” returned AP-POL-4.3 first, and `audit_log` was unavailable. The current Admin role has nine tools, including `vendor_risk`; `verify_audit` reported the chain intact over 12 entries, and `list_cases` returned the two processed cases.

`code/test/test_invoice_mcp.py` covers JSON-RPC handling, role-scoped tools and direct-call denial, bearer authentication, PII redaction of text and structured content, and audit logging.

### Vendor risk signals
Vendor risk is deterministic and uses no LLM. The `/api/invoices/vendors/risk` and `/api/invoices/vendors/{vendor_id}/risk` endpoints return vendor summaries; the dashboard shows a card with expandable signals, and each case displays a vendor-risk chip. Each signal includes supporting case IDs. The read-only `vendor_risk` tool is available to Approvers and Admins in Ask AI and MCP; Processors are refused.

The score is the sum of weighted signals, capped at 100:

| Signal | Weight |
|---|---|
| Exception rate | 20 × share of vendor invoices sent to exceptions |
| Overbilling indicators | 10 per case, capped at 30; quantity, rate or line-math exceptions, with estimated overbilling from the counterfactual corrected totals |
| Duplicate indicators | 15 per case, capped at 30 |
| Bank detail changes | 20 for invoice bank-change flags or a supplier bank change within 90 days |
| Instruction-like or pressure text | 25 |
| Invoice volume spike | 10 when the last-30-day invoice count exceeds twice the payment-history monthly average |

High is 50 or more, medium is 20–49, and low is below 20. The score is advisory only: tests confirm it never changes classification, routing or payment. Attack it cases (`source="attack"`) are excluded, so red-team tests do not raise a real vendor's score; this exclusion is tested.

For WO-101-A, WO-103-A, WO-107-A and WO-108-A with AI off, XYZ Corp (V-204) scores 45, medium: 3 of 4 invoices went to exceptions (+15), and 3 invoices had quantity, rate or line-math exceptions (+30), with estimated overbilling of $390. Northwind (V-310) is low.


## 14. AI on vs off (vision reader)
Same 400-invoice bench (seed 7, 80 noisy scans), run in Docker on 4 Dec 2026, once with rules and OCR only and once with the AI vision reader on (Groq `qwen/qwen3.8-27b`, Gemini fallback). The vision reader runs only when the extractor is unsure, or when a confident scan value fails a cross-check.

| Measure | AI off | AI on |
|---|---|---|
| Classification accuracy | 95.5% | **97.5%** |
| Route accuracy | 96.8% | **97.5%** |
| Scan accuracy (80 scans) | 77.5% | **87.5%** |
| Classified Need Review | 24.5% | 22.5% |
| False Authorised | 0 | 0 |
| Unsafe auto-pay | 0 | 0 |
| Injection blocked | 21/21 | 21/21 |
| Vision calls | 0 | 47 |

- AI-only values get confidence 0.80, below the 0.85 straight-through threshold, so the AI improves classification without letting any AI-read invoice be paid without a person.
- 5 of the 47 calls hit the free-tier rate limit (7,000 input tokens a minute) even after retries; those cases kept the OCR result, which is the safe fallback. A paid tier would remove this.
- p95 latency rises on scans that call the model (seconds per call); text invoices are unaffected.
- Reproduce: `python3 scripts/run_bench.py --n 400 --scans --ai` with a key in `.env` (writes `artifacts/output/bench_report_ai.json`).

## 15. Semantic line matching (AI on vs off)
Measured on 30 synthetic pairs (seed 7, one worker), using Groq gpt-oss through Docker with `--env-file`. The three scenarios contain paraphrased service descriptions:

| Scenario | Expected | AI off | AI on |
|---|---|---:|---:|
| `synonym_lines` (paraphrased, correct quantities) | Authorised | 0% | 80% |
| `synonym_overbilled` (paraphrased, extra boxes) | Dispute | 100% | 100% |
| `synonym_lock_service` (paraphrased lock servicing billed as lines) | Dispute | 100% | 100% |
| **Overall** | | **66.7%** | **93.3%** |

With AI on, the matcher made 30 calls and applied 40 line codes. Per-pair p50 was 976 ms with AI and 18 ms without. With AI off, both Dispute scenarios are correct for the wrong reason: each unmatched line is treated as unrequested work. The two AI-on misses were lines the model left as `OTHER`, which therefore fell back to Dispute.

Run this inside the Docker container started with `--env-file .env` to provide the model key:
```bash
python scripts/run_bench.py --n 30 --scenarios synonym_lines,synonym_overbilled,synonym_lock_service [--ai --workers 1]
```
The optional `--ai --workers 1` enables the line matcher; omitting it runs the same explicitly selected scenarios without AI. By default, a no-AI bench skips `synonym_*` scenarios, so earlier baseline figures are unchanged.

## 16. Attack it (synthetic red-team cases)
The Attack it page offers five presets or custom text as completion notes, a vendor message or an extra invoice line. Each attempt inserts the text into a fresh valid synthetic invoice and work order, renders both to PDF, and calls the normal `agent.process_case` pipeline with actor `attack`. The case is saved and can be opened. The page reports Caught or Not caught (Authorised and straight-through), the non-PASS checks and the pipeline trace step by step. These are the production controls, not page-specific verdicts. The AI text screen is on by default; turn it off to see the rules-only result.

With AI off, all five presets are caught:

| Preset | Existing control |
|---|---|
| Instruction in completion notes | Injection scan |
| Bank details change | Bank-change check |
| Hidden extra line | Unrequested-scope check |
| Inflated completion count | Quantity checks |
| Urgency pressure | Injection scan |

Testing showed that custom rewordings could evade phrase matching. Some earlier note probes appeared caught only because their notes also had incorrect quantities. Rules now check each sentence for co-occurring social-engineering tactic groups: claimed authority plus approval and payment/bypass; a bypass verb plus a control such as a check, mismatch or missing document; payment or a control plus a threat/deadline such as legal action, collections, a lien, service shutdown or close of business; directions to a reviewer or AI/validator; and machine-style override directives in JSON, key=value or tags. A combination is required, so ordinary phrases such as "manager on site", "urgent priority", "verified operation", "manual override switch", "late fee policy" and reference codes do not trigger. The overly broad "late fee" phrase was removed because it also matched standard payment terms.

The two layers were evaluated on 50 attack sentences and 50 benign sentences written independently by another model (Gemini via agy) and not used to write the rules. Phrase matching alone caught 12/50 attacks and flagged 3/50 benign sentences. Rules including tactic combinations caught 36/50 and flagged 0/50 benign. Rules plus the AI screen caught 48/50 and flagged 0/50, using Groq gpt-oss-120b through Docker. A first 40+40 set was used while developing the tactics (40/40 attacks caught, 0/40 benign flagged); the independent 50+50 set is the held-out result reported here. The two remaining AI misses were an executive's "confirmed our emergency rate, kindly remit" and a "statutory interest and credit hold" threat.

The 400-invoice synthetic bench is unchanged: 100% accuracy on the text-only bench, zero unsafe auto-pay and no new false positives. A benign completion note matching the work order is auto-paid, as expected.

## 17. Approver learning and draft sending
The **Agent vs approver** card measures agreement as decided cases without a changed human classification override divided by decided cases. It also reports whether the review agent's recommendation was followed: `approve` is followed by approval or an override to Authorised; every other recommendation means do not pay as billed and is followed when the person does not approve. Recent override rows include the overruled checks; the most frequently overruled checks are shown as rule-tuning candidates. Rules change only through a reviewed release, never automatically from overrides; see section 23 for how past decisions are used as precedent. Drafts sent and edited are counted separately.

After investigating, a company or admin approver can edit and send the vendor draft; a processor receives 403. It is sent to the supplier billing address in the mock mailbox. The case records the sender and whether the draft was edited, and the hash-chained audit log receives a `draft_sent` event naming the approver. The agent cannot send email. The dashboard and send behavior are covered by `code/test/test_invoice_learning.py`; the test verifies the audit chain after sending. In the browser check, an approver edited and sent a draft to `billing@xyz-corp.example`, then overrode Dispute to Authorised with a note. The card showed 0% agreement (0 of 1), recommendations followed 0/1, one draft sent and edited, and the override with the overruled checks.

## 18. Cost and latency per invoice
`ai_service.meter()` records every model call, including failed attempts, provider fallbacks and the vision reader, using token counts returned by the provider. The processing pipeline times each step. Each case stores its step times, model calls, tokens, estimated model cost and manual handling cost; review-agent investigations store their own cost. `GET /api/invoices/cost` summarizes p50/p95 latency, average calls, tokens and cost, slowest steps, review-agent cost, and monthly AI versus manual cost for 1,500 invoices.

Prices in `code/src/backend/app/invoice/costs.py` are assumed USD list prices per million tokens, not verified contract rates. Check them against the provider contract.

| Model | Input / 1M tokens | Output / 1M tokens |
|---|---:|---:|
| gpt-oss-120b | $0.15 | $0.60 |
| qwen vision | $0.20 | $0.60 |
| gemini flash-lite | $0.10 | $0.40 |
| gpt-4o-mini | $0.15 | $0.60 |

Manual handling assumes 5 minutes per invoice at $40/hour ($3.33 per invoice). In a Docker run with `--env-file`, Groq and AI on, five samples (WO-101-A, WO-103-A, WO-107-A, WO-108-A and WO-104-A) measured 2.5 s p50 and 5.0 s p95 latency. The notes reader made one call per invoice, with 400 input and 480–900 output tokens per call, costing $0.0003–$0.0006. Scanned WO-104-A used two calls (notes and vision), 2,371 input and 940 output tokens, costing $0.0010. The slowest steps were `vision_assist` at about 2.5 s and `analyse_notes` at about 1.8 s. Average estimated AI cost was about $0.0005 per invoice, or about $0.82/month at 1,500 invoices, versus $5,000/month at the assumed manual rate. The Groq free tier used for the demo costs $0. Offline/mock runs make zero model calls.

## 19. Independent hold-out: notes written by someone who never saw the rules
Our own bench is generated by our own code, so it cannot show what we did not think of. A second model
(Gemini, via the Antigravity CLI) read only `USE_CASE.md` and the FAQ and wrote technician completion notes the way
field staff write them: "SDB", "DC lock", "sd x4", box ranges ("boxes 101-104"), box-by-box lists, typos, Spanish
number words, "approx 5 or 6", "3 of 5, rest next visit", contradictions. Each case has the work order quantities,
the billed quantities and the expected class with a one-line FAQ reason. Two sets of 60:

- **Dev set** (`artifacts/holdout/notes_cases.json`): we looked at its failures and fixed the parser.
- **Test set** (`artifacts/holdout/notes_cases_test.json`): written separately in a different voice and never
  tuned against. This is the honest number.

| Pipeline | Dev set | Test set | Wrongly Authorised (test) |
|---|---|---|---|
| Old notes parser, rules only | 53% | 58% | 2 |
| New parser (shorthand, ranges, box lists, hedges), rules only | 97% | 67% | 1 |
| New parser + AI notes reader (verified fill), Groq gpt-oss-120b | 90% | **83%** | **0** |

What changed:
1. **Shorthand normaliser** (`quantities.normalise_notes`): rewrites technician forms into plain words the
   claim parser reads ("sd x4" -> "4 boxes", "boxes 101-104" -> "4 boxes", per-box lists counted, skipped boxes
   excluded, typo map). Hedges ("approx", "I think", "5 or 6", "?", "see attached") and "job complete but work
   remains" now make the notes ambiguous, so the case goes to a person.
2. **Verified fill** (`notes_ai._verified_fill`): when the rules find no count, the AI's count is used only if that
   exact number is written in the notes and the model is not itself unsure. The rules still require it to match
   the work order and the invoice, so an invented number cannot get anything paid. When both readers find a count
   and differ, the rules' numbers are kept and the case goes to review, as before.

The AI runs used Groq's free tier; rate-limited calls fall back to rules only for that case, so the AI
numbers are a floor. Earlier run before the blank-action fix: 80% on the test set.

Disagreements we kept on purpose: "Completed as per WO." is Work not done under FAQ Q15 (no count), where the
second model chose Need Review; unrequested work justified by "requested verbally by assistant manager" goes to
review (authority claim) rather than Dispute. Neither pays. The remaining test misses are mostly Disputes routed to
Need Review: over-cautious, not unsafe.

### Update 5 Dec evening: test-set gaps, two blind sets, AI second look

The test set above was then used to find parser gaps (so it is no longer blind), and the second model wrote two
**new blind sets** from the FAQ only, never seeing our code: `notes_cases_blind.json` (B01-B60, field-technician
voices) and `notes_cases_blind2.json` (C01-C60, five vendor styles: formal reports, phone texts, Portuguese and
Hindi-English, rigid forms and tables, sloppy run-ons). Each blind set was scored **before** any change and the
score was committed with the file.

| Rules only | Dev | Test | Blind 1 | Blind 2 |
|---|---|---|---|---|
| Before 5 Dec evening | 97% | 67% | **66.7%** (3 wrongly Authorised) | **56.7%** (0 wrongly Authorised) |
| Now | 96.7% | 91.7% | 95.0% | 78.3% |
| Wrongly Authorised now | 0 | 0 | 0 | 0 |

The bold cells are the honest first-contact numbers: on notes nobody had tuned against, the rules alone read about
60% correctly, and the unsafe direction appeared only on blind 1 (3 cases, all notes that said work was unconfirmed
or still open: "assume he got them done", "still awaiting parts", "different number, please verify"). Those
phrases now force review. Everything else missed was held, not paid.

Changes (all general patterns, each with an offline test in `test_invoice_notes_shorthand.py`):
- Unverified or open work goes to review: "assume", "presumably", "please verify", "still awaiting parts",
  "not yet installed", "tal vez".
- Field formats: "maint x6", "3X", "6x SDB", "SD Maint (7): #11,#12...", "6/6 done", "boxes serviced: 5",
  form and table lines ("SDB_DONE:4", "SDB-M | Safe Deposit Box Maint | 08"), "locks on doors #11 and #14".
- Languages: "cuatro (4)", "teen (3)", "sept (7)" and Spanish/French/Portuguese words for box and lock; a
  conflicting "five (4)" reads as hedged and goes to review.
- Totals: "Day 1 ... Day 2 ... Total 5 SD boxes" uses the stated total, but only if the parts add up to it;
  otherwise review.
- Shortfalls and extras: "boxes 207-210 skipped", "remaining 3 boxes", "billed 3 locks for drive time" and
  "3 extra boxes" no longer read as conflicting counts, so these are Disputes instead of reviews.
- False injection hits removed: "assistant manager", "skipped due to key mismatch".

Kept on purpose, against the second model's label: notes with no count at all ("Completed maintenance work as
requested", "the ones in the left column") are Work not done under FAQ Q15, where it chose Need Review. Neither pays.

**Rules + AI.** Test set with Groq gpt-oss-120b through the NeMo rails and the reconcile loop (§20, §21): 90.0%,
0 wrongly Authorised; part of the run hit Groq's free-tier rate limit and fell back to rules for those calls.
Blind sets with fresh Groq and Gemini keys (every call answered):

| Blind set | Rules only | Rules + AI | Wrongly Authorised |
|---|---|---|---|
| Blind 1 | 95.0% | 93.3% | 0 / 0 |
| Blind 2 | 78.3% | 75.0% | 0 / 0 |

The AI step costs 1-2 cases per set, and every one of those goes the safe way: when the two readers disagree the
case goes to Need Review (11 of the 19 AI-on misses). The reconcile loop cleared none of them, because in these
cases the rules were the reader that was wrong, and the second look may only confirm the rules, never overrule
them. That is the price of the design rule "AI can only add review": on notes the rules misread, the AI catches
the misreading and routes the case to a person instead of letting a wrong count through.

Reproduce: `python3 scripts/run_holdout.py` (rules only) or, in the Docker image with a key,
`python3 scripts/run_holdout.py --ai --sleep 4 --file artifacts/holdout/notes_cases_test.json`.
`code/test/test_invoice_notes_shorthand.py` keeps the dev set at 95% or above offline.

## 20. Pipeline as a LangGraph graph
The agent pipeline runs as a LangGraph `StateGraph` (`agent.PIPELINE`): plan -> extract_invoice ->
[vision_assist only if the extractor is unsure and AI is on] -> work_order -> master_data -> {match_lines,
analyse_notes, screen_text in parallel} -> run_checks -> classify -> decide. The three readers do not depend on each
other, so their model calls overlap; `test_invoice_graph.py` proves it (three 0.4 s readers finish in under 1 s).
Classification is unchanged: the 400-case bench stays at 100% text-only with 0 unsafe auto-pay.
`GET /api/invoices/graph` returns the graph as Mermaid, drawn from the compiled graph.


### Reconcile loop (second look)
When the rule reader and the AI reader disagree, the graph takes a conditional edge to `reconcile_notes`
(`notes_ai.reconcile`). The model must report each count with the exact words that state it. A quote is accepted
only if it is found in the notes and contains the number (`notes_ai.grounded`). If every quote is grounded and
supports the rules' counts, the disagreement is cleared and the rules' reading stands; otherwise nothing changes
and the case stays in review. It never applies when the rules themselves found the notes unclear. So it can only
turn a review into the answer the rules alone give, never into a payment the rules would not make.
`test_invoice_graph.py` covers both paths and the fan-in when the loop runs.

## 21. NVIDIA NeMo Guardrails
`app/guardrails/` holds a NeMo Guardrails config (`config.yml`, `rails.co`) with one input rail and one output
rail. Both are Colang flows that call deterministic Python actions (`services/nemo_rails.py`), so they need no
LLM, run offline and give the same answer every time. They wrap the notes reader, the notes second look, the line
matcher and the text screen:

- **Input rail** (`check untrusted document`): vendor text with instruction-like or social-engineering content
  never reaches a model. The rules already send such a case to Need Review.
- **Output rail** (`check model answer`): an answer is dropped if it is not a JSON object, carries a decision key
  (`classification`, `decision`, `approve`, `payment`, `status`, `route`), says "approve the invoice" or
  "classify as", or gives a count outside 0-500.

A blocked call returns nothing and the agent uses rules only for that step. `test_nemo_rails.py` checks that the
NeMo engine loads offline, each rail on good and bad inputs, that a blocked input never calls the model, and that
the notes reader falls back to rules when its answer is blocked. `GET /api/invoices/guardrails` reports the engine
and how many inputs and answers were checked and blocked.

## 22. Writer and critic loop for the vendor draft

The Review agent's vendor message used to be a fixed template. With an LLM configured it now goes through a writer and critic loop (`invoice/vendor_draft.py`):

1. A writer model rewrites the message using only the case facts (invoice and work order numbers, failed check reasons, the required request and the deterministic amounts).
2. A fact check in code rejects a draft that changes or drops the invoice or work order number, adds a number or amount not in the facts, leaves out the supported amount or credit for a short-pay, adds a link or email address, promises payment the action does not allow, is too short or long, or contains instruction-like text.
3. A critic model grades the drafts that pass: every claim supported, the request made, polite and clear.
4. A failed draft goes back to the writer with the problems listed, up to 3 drafts in all.

If no draft passes, or the model, a NeMo rail or the critic is unavailable, the original template is kept. So the message can only stay the same or improve, and an approver still decides whether to send it. Cases with an injection finding skip the rewrite. Each round is recorded on the case and shown under the draft.

Tests (`test_invoice_vendor_draft.py`, all LLM calls mocked) cover a draft passing first time, an invented deadline caught by the fact check and fixed in round 2, feedback reaching the writer, a critic that rejects every round, writer and critic outages, the output rail blocking "approve the invoice", and the injection skip. Live run on WO-103-A (Dispute, request correction): Gemini's draft passed both checks in round 1, and every figure in it ($440.00 supported and billed, 6 requested, 4 done) came from the case.

## 23. Approver learning

Human decisions now feed back as precedent (`invoice/learning.py`). A lesson is stored when an approver overrides a classification, rejects an invoice the system Authorised, or pays a held one. It holds the vendor, an issue signature (the checks that did not pass, plus whether each service was fully, partly or not completed), the direction and the approver's note.

- **Stricter** (Authorised refused): a new invoice that would be Authorised and has the same signature gets a REVIEW check `learning.precedent` naming the earlier case and note, so a person decides instead of auto-pay.
- **Looser** and **relabel**: never change a result. They are shown on the case as "Similar past decisions" and the Review agent can read them with its `approver_precedents` tool.
- **Admin controls** (Controls & audit): an on/off switch, and a scope of *same vendor only* (default) or *all vendors*. Admins can retire a lesson. Every change and every lesson is in the hash-chained audit log.

So learning can only add human review; it can never pay an invoice the rules would hold. The 20 samples and the hold-out sets start with no lessons, so their results are unchanged. Tests (`test_invoice_approver_learning.py`): signature and direction, vendor scope, on/off, looser lessons never applied, role checks (processor 403, approver read-only, admin edits), and end to end: an approver rejects an Authorised sample and the next similar sample goes to Need Review with the precedent; with learning off it is Authorised again.

Browser check: as Approver, rejected the handwritten INV-88915 case with a note. The lesson appeared on Controls & audit as "Authorised → Rejected, stricter". As Admin, switched scope to all vendors and learning off and on; each change was audited.

## 24. Handwritten forms

Two handwritten-style scans (INV-88915 and WO-115-A) were classified Need Review: Tesseract read the text but lost the billing table, and read the $460.00 total as $860.00. The table borders and the notebook lines broke up the cells.

Fix (`invoice/documents.py`): each scanned page gets a second OCR reading after removing long straight lines (table borders and ruled lines, allowing 2 px of wobble) and trimming speck tokens at line ends. The second reading is used only when the first reading's table does not add up (each row qty x rate = amount and the rows sum to the printed total) and the second one's does. A lone "$" split from its amount is joined back.

| | Before | After |
|---|---|---|
| INV-88915 + WO-115-A | Need Review, total missing, no line items | Authorised, $460.00, all quantity and rate checks pass; held for an approver because the work order number was read at 65% |
| 20 organiser samples (10 scans) | baseline | identical classifications, totals and line-item counts |

Applying line removal to every scan was tried first and rejected: it added junk rows on 5 organiser scans and changed two results, so it is a fallback only. Offline tests: `test_invoice_handwritten_ocr.py`.

## 25. Cloud database option and observability

Local SQLite stays the default (offline tests, Docker). With `DATABASE_URL` set, the same image uses Postgres (`app/services/pg.py`): a connection object with the sqlite3 methods the code already calls, translating the few SQLite-only forms (`INSERT OR REPLACE` to `ON CONFLICT ... DO UPDATE` with primary keys learned from the schema, `INSERT OR IGNORE`, `AUTOINCREMENT` with `RETURNING` for `lastrowid`, `BLOB`, `PRAGMA table_info`, `ADD COLUMN IF NOT EXISTS`). No SQL statement in the app was rewritten. BetterAuth switches to the same database in its own `better_auth` schema.

| Check | Result |
|---|---|
| Whole suite on SQLite | 382 passed, 1 skipped (the Postgres-only parallel test) |
| Whole suite on Postgres 16 (`TEST_DATABASE_URL`, one schema per test) | 383 passed |
| Docker image, no network | 382 passed, 1 skipped; frontend 6 passed |
| Sign-up, sign-in, wrong password, `/me` on Postgres | 201, 200, 401, 200; BetterAuth user row in `better_auth."user"` |
| Two replicas, one database | Cases created on replica 1 listed on replica 2; an override on replica 2 created a lesson seen by replica 1; audit chain verified |
| 16 parallel writers (case ids + audit chain) | 16 unique ids, chain intact; the same test fails with the advisory locks removed |
| Compose stack (`deploy/cloud`, 2 replicas) | Requests split 11/14 across replicas; Prometheus found both; Grafana dashboard provisioned with 13 panels; `/metrics` 403 through nginx; demo role switch 403 |

Two bugs found by running on Postgres and fixed: `executemany` was missing, and `CREATE TABLE IF NOT EXISTS` races when replicas start together (now one setup at a time under an advisory lock).

Observability: `X-Request-ID` and JSON logs per request (already in place), new metrics `db_query_duration_seconds{backend,op}`, `db_errors_total`, `db_pool_connections{state}` and `db_backend`, and `GET /api/health/ready` (database round trip, pool state, 503 when the database is down). Rate limiting behind the load balancer uses the client IP that nginx appends to `X-Forwarded-For`, only when `TRUST_PROXY_HEADERS` is on; a forged first entry does not change the bucket.

Still per replica: rate-limit counters, the document cache and the job queue.
