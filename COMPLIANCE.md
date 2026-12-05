# Controls for invoice processing, security and AI governance

How SmartInvoice AI controls payment risk, what is implemented today, and what would change in production. This is a design description for a hackathon prototype using synthetic data and a mock SAP API. It is not a certification or legal opinion.

## 1. Design principles
1. **Rules decide, the model reads.** Classification, thresholds, approval tier and the payment payload come from a versioned deterministic rule set (`UC05-RULES-1.0`). LLMs are used in five optional, bounded roles: a second reading of the completion notes (a disagreement can only send a case to review), a vision reader for unclear scans (values used only if they pass deterministic cross-checks, and AI-only values stay below the auto-pay threshold), a line matcher that proposes service codes for unmatched lines, a vendor-text security screen that can only add a REVIEW check, and a review agent that recommends but cannot act.
2. **No payment without controls.** The agent submits to SAP only when the invoice is Authorised, every check passes, confidence is at least 0.85 and the amount is in the auto-eligible tier (up to $1,000). Everything else is held for a person or sent to the exception queue.
3. **Every decision is explainable.** Each check has an id, status (PASS, FAIL, REVIEW), reason and evidence from the documents or master data. The classification rationale quotes the numbers.
4. **Everything important is recorded.** Case, checks, trace, emails, SAP submission, human decisions and overrides are stored with actor and UTC timestamp.
5. **Documents are untrusted input.** Text inside an invoice never changes a rule.

## 2. Payment controls

| Control | Implemented now | Production path |
|---|---|---|
| Three-way match | Work order requested, completion notes and invoice billed quantities compared per service; line maths and total against the authorised estimate | Add goods-receipt or field-ticket system as a fourth source |
| Contract and price | Contract found and valid on the invoice date; unit price equal to the rate card; tax treatment; payment terms; maximum per invoice | Contract repository and price-variance tolerances per category |
| Approval matrix | Up to $1,000 Facilities Manager (auto-eligible); up to $5,000 Regional Operations Director; above that AP Controller and a CFO delegate. Tiers above $1,000 always need a human approval | Limits from the bank's delegation-of-authority system |
| Segregation of duties (maker-checker) | The agent prepares; a different person (company or admin role) approves, rejects or overrides. Each case stores `prepared_by`; approve or override returns 403 `Maker-checker: ...` if the actor prepared the case or made the last override to Authorised. The mock approval API applies the same rule. An override to Authorised only returns the case to pending approval, it never pays. Approving from the exception queue needs a written note. A case can be decided once | Take identity from the bank SSO and approval workflow; also compare with the invoice requester; dual approval above tier 2 |
| Duplicate protection | Exact and near-duplicate invoice numbers (similarity, or same work order and amount), repeated billing of a work order, and "prior submission" wording in the notes block straight-through | Cross-system duplicate search including SAP and the vendor portal |
| Idempotent payment submission | Key = first 24 hex of sha256(vendor_id, invoice_number, amount, wo_number), sent in the payload and the `Idempotency-Key` header. A repeat to the mock SAP returns the original SAP id as `DUPLICATE_IGNORED` and creates no second record; admin replay at `POST /api/invoices/cases/{id}/resubmit-sap`. Identical invoice files (sha256) on another case are a critical review check, and the case stores `duplicate_of`. Before a run the UI asks `GET /api/invoices/samples/{wo}/existing` or `POST /api/invoices/existing` and offers the earlier case, so an accidental re-upload creates no new case | Same key honoured by the real payment system; retry policy in the queue |
| Vendor bank changes | Bank-detail change indicator in the invoice blocks straight-through; bank account shown only masked | Verified call-back to a known vendor contact before any change |
| Vendor risk analytics | Deterministic, no-LLM advisory scores from weighted invoice signals. Attack it cases (`source="attack"`) are excluded | Change classification, routing, approval or payment | Read-only dashboard and case context; tested not to trigger automatic action |
| Oversized payments | Over the authorised estimate is a Dispute; over the approval tier needs human approval | Same, with finance-defined limits |
| Prompt and document injection | Phrase patterns and sentence-level tactic combinations scan documents for approval claims, control bypasses, payment threats, reviewer-directed text and machine-style overrides. A rules hit is critical REVIEW and skips the AI screen. Otherwise, when enabled, the screen reads PII-redacted vendor text in untrusted tags and can only add `security.ai_text_screen` REVIEW; model errors leave the rules in charge | Keep expanding held-out tests and evaluate on real, approved data before production |
| Red-team control | Attack it runs five presets or custom text through the normal pipeline on a fresh synthetic invoice and work order. The AI screen is on by default; switch it off to inspect rules-only results. It saves the case and shows the verdict, checks and trace | Extend the synthetic attack set with new vendor and document tactics |

## 3. Security controls

| Control | Implemented now | Production path |
|---|---|---|
| Authorisation | Server-side role checks (`company`, `admin`) on decisions and vendor draft sending; self-registration creates only the `user` role; 401 and 403 are tested and never swallowed by the client | SSO with the bank's identity provider, MFA there, group-to-role mapping |
| Ask AI data access by role | Sign-in is required. Fixed read-only tools check the AP role on the server: processors see only cases they prepared; approvers can see all cases and recommendations; auditors and admins can also inspect overrides and verify the audit chain. Above-role tools are refused. No model-written SQL is used | Map AP roles to bank identity groups and test every tool against the production policy |
| MCP access | `POST /api/mcp` requires a Bearer JWT; role comes from the token and server-side checks refuse tools outside that role. All tools are read-only; tool output text and structured content are PII-redacted, and every call is audited | Map MCP roles to bank identity groups and test every tool against the production policy |
| Made-up policy citations | Citations must be retrieved in the current run. Check and action citations are mapped in code; unretrieved model-cited IDs are dropped and noted | Keep clause IDs versioned with the approved policy repository |
| Data protection | Notes and descriptions are redacted (emails, phones, IDs, keys) before any LLM call; phone numbers removed from payment payloads; synthetic data only | DLP at the egress gateway; encryption at rest in a managed database |
| Upload handling | PDF, PNG and JPEG only (checked by signature), 10 MB maximum | Malware scanning of uploads |
| Abuse protection | Per-client rate limits on login and on the AI-backed invoice endpoints, 429 with `Retry-After` | Enforce at the API gateway across replicas |
| HTTP hardening | CSP, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, request IDs | TLS at the ingress |
| Container | Non-root user (uid 10001), only the data directory writable, health check, no secrets in the image | Image scanning, SBOM, read-only root filesystem |
| Secrets | Environment variables only; `.env` is never committed or copied into the image; `.env.example` lists names | Secret manager and key rotation |

## 4. Audit trail and retention
Recorded with actor, severity and UTC timestamp:
- every processed case: invoice number, classification, route, confidence
- every SAP submission (payment request id and SAP id)
- every human action: approve, reject, override, with note, old and new value

The per-case record (in the case JSON, including the exception email with recipient, subject and body, and any injection check result) also keeps the extracted fields with confidence and source, every check with evidence, the processing trace and the final payload, and the original documents. A sample is in `artifacts/output/` (`audit_log.jsonl`, `exception_emails/`, `payment_requests/`).

Every case event is also written to a hash-chained ledger (`case_audit`: sequence, case, time, actor, event, detail, previous hash, hash; phone numbers redacted). `GET /api/invoices/audit/verify` recomputes the chain and reports the first broken sequence number, if any. Vendor reply links are stored as hashes, are single use and expire after 7 days.

After investigation, a company or admin approver may edit and send the vendor draft; processors receive 403. Sending puts the draft in the mock mailbox addressed to the supplier's billing address. The case records the approver and whether the draft was edited, and `draft_sent` is written to the hash-chained audit log with the approver as actor. The review agent cannot send email. Tests verify the audit chain still passes after a draft is sent.

Retention: the prototype keeps everything in SQLite with no deletion path. Production would write to append-only or WORM storage with a retention period set by the bank's records policy (commonly 7 years for payment records; confirm with Finance and Legal).

## 5. AI governance

| Component | Does | Does not | Safeguards |
|---|---|---|---|
| What would make this pass? | Deterministically tests candidate invoice edits on deep copies, rerunning the rules for each edit and for the combined corrected invoice; identifies checks a person must clear and gives the rule reason | Call a model, modify the stored case, or change its decision | Read-only advice to the processor, with proposed changes, amount impact, clause, resulting classification and route; may inform the dispute email |
| Document extraction (text parser, Tesseract OCR) | Reads fields, gives confidence and position | Decide anything | Low confidence (under 0.60) forces Need Review; derived fields are marked and scored 0.50 |
| Notes interpreter (rules) | Reads quantities and actions from completion notes | Use a model | Conflicting or hedged statements are flagged ambiguous |
| Notes interpreter (optional LLM) | Gives a second reading of the notes as JSON | See classification or routing, approve, or follow instructions in the document | Untrusted-document framing, redaction, 20 s timeout, JSON validation, provider fallback, rules-only fallback; disagreement means review |
| Vendor-text security screen (optional LLM) | Screens vendor-controlled completion notes, invoice wording and annotations that the deterministic phrase and tactic rules did not flag | Clear a check, approve, pay, or follow instructions in the text | PII redaction, untrusted `<vendor_text>` tags; can only add a REVIEW check; skipped after a rules hit or when AI is off; model errors leave the rules in charge |
| Vision reader (optional LLM) | Re-reads uncertain scans into the same fields | Overwrite a value that passes its checks, approve, or bypass checks | Format, supplier-master, work-order and line-maths cross-checks; AI-only values capped at 0.80 confidence (below the 0.85 auto-pay threshold); rate-limit retry; OCR result kept on failure |
| Semantic line matcher (optional LLM) | Proposes `SD_BOX_MAINT`, `LOCK_REPLACE`, `LOCK_INSPECT` or `OTHER` for invoice and work-order lines the keyword matcher left as `OTHER`, with confidence and reason | Decide quantity, rate, scope, classification, approval or payment | Threshold 0.85; PII redaction; untrusted `<line>` tags; injection-like text is not sent to the model; no key or model error leaves the existing behavior unchanged; rules check quantity, rate and scope; a low-confidence service proposal leaves the line `OTHER`, adds a REVIEW check and forces human review; an `OTHER` answer keeps the existing behavior |
| Review agent (optional LLM) | Plans read-only tool calls and recommends an action | Approve, pay, reclassify, email, or call tools outside the allow-list | Max 6 tool calls, allow-listed read-only tools, deterministic amount, guard against actions the rules don't allow, approver role required, audited, scripted fallback |
| Learning from approvers | Measures agreement and recommendation-following, records draft sends and edits, and surfaces overridden checks | Change rules automatically from overrides | Overridden checks are candidates for rule tuning; rules change only through a reviewed release |
| Ask AI | Answers AP questions using fixed read-only tools; it must call a tool before answering and may not compute amounts | Run model-written SQL, access data above the signed-in role, answer from unsupported facts, or cite unretrieved clauses | Role checks inside every tool; PII redaction before model use; retrieved-clause validation with one push-back before dropping unsupported IDs; audit role and tools used; offline keyword router uses the same tools |
| Policy search | Retrieves one whole clause per result from the synthetic AP policy and contract | Retrieve from external services or rely on model-generated clause content | Offline BM25 over title, text and tags with AP synonyms; stable clause IDs; deterministic check and action maps |
| Rule engine | Checks, classifies, routes | Use a model | Versioned, covered by unit tests, precedence documented in `rules.py` |
| Cost and latency transparency | Records per-case step times, model calls, provider-reported tokens, estimated model cost and assumed manual cost; review-agent runs have separate cost | Present estimates as provider invoices or contractual prices | All model calls, including failures, fallbacks and vision calls, are metered; assumed token prices are labelled and must be checked against the provider contract |

## 6. Known limitations
- The offline suite has 261 passing tests. Five Attack it presets are caught with AI off; matching completion notes are auto-paid. On an independent held-out set of 50 attacks and 50 benign sentences, rules caught 36/50 attacks with no benign flags; rules plus Groq gpt-oss-120b caught 48/50 with no benign flags. The two AI misses were an executive's "confirmed our emergency rate, kindly remit" and a "statutory interest and credit hold" threat. The 400-invoice synthetic bench is unchanged: 100% text-only accuracy, zero unsafe auto-pay and no new false positives.
- Validated on 20 synthetic pairs labelled by the team; no claim about accuracy on real invoices.
- One vendor and one contract in the synthetic master data; approval limits, the 0.85 threshold and the $1,000 tier are our assumptions.
- OCR quality limits scans; poor ones go to review, not to payment.
- Rate limits and the in-memory page and document caches are per instance; the audit ledger is hash-chained (tamper-evident, verified at `GET /api/invoices/audit/verify`) but sits in the same SQLite database, so it is not immutable storage and its head hash is not anchored outside the database.
- Maker-checker compares user emails from the demo login; it is only as strong as the identity provider behind it. Cases processed without a signed-in user are recorded as prepared by `system`.
- The hard-case bench (400 synthetic invoices) is written by the team; it is evidence of robustness, not of accuracy on real invoices.
