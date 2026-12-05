"""UC05 invoice agent: explicit tool-calling pipeline with a trace entry per step.

plan -> extract_invoice -> lookup_work_order -> extract_work_order -> master-data lookups ->
analyse_notes -> run_checks -> classify -> decide -> act (SAP request, approval email or exception email).
Nothing reaches the (mock) SAP API unless the route is straight_through or a person approves it.
"""
from __future__ import annotations

import asyncio
import hashlib
import io
import json
import os
import re
import threading
import time
import zipfile
from datetime import date
from pathlib import Path
import operator
from typing import Annotated, Any, Optional, TypedDict

from langgraph.graph import END, START, StateGraph

from app.core.config import settings
from app.services import ai_service
from app.services.audit import audit_log

from . import reference as ref
from . import repository as repo
from . import counterfactual
from . import notifications
from .documents import extract_invoice, extract_work_order, load_document, render_page_png
from .notes_ai import analyse_notes, reconcile as reconcile_notes
from .outcome import write_outcome_xlsx
from .payment import build_payment_request
from . import line_match, text_screen, vision_reader
from . import autopay, costs
from . import learning
from .rules import INJECTION_PATTERNS, RULE_VERSION, injection_hit, chk, classify, decide, money, num, run_checks, val

try:  # S3's content-hash cache; same signature as load_document
    from .cache import cached_load_document
except ImportError:  # pragma: no cover
    cached_load_document = load_document

# pdfium (used by documents.load_document) crashes the interpreter when called from several threads at
# once, so document loading is serialised; cache hits return immediately and extraction runs in parallel.
_LOAD_LOCK = threading.Lock()


def _load(data: bytes, name: str) -> dict:
    with _LOAD_LOCK:
        return cached_load_document(data, name)

CLASSES = ["Authorised", "Work not done", "Dispute", "Need Review"]
FIXTURE = Path(__file__).resolve().parents[4] / "test" / "fixtures" / "uc05_expected.json"
_NON_FIELD = {"line_items", "annotations", "attachments", "raw_text"}
_ACCEPTED = ("submitted_to_sap", "approved", "pending_approval")  # statuses that count as "already billed"


class CaseError(Exception):
    """Raised for invalid case actions; ``status`` is the HTTP code the API should return."""
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status, self.message = status, message


# ------------------------------------------------------------------ sample data (organiser zip)
_ZIP_CACHE: dict[str, dict[str, bytes]] = {}


def _zip_files() -> dict[str, bytes]:
    path = settings.SAMPLES_ZIP
    if path not in _ZIP_CACHE:
        files: dict[str, bytes] = {}
        if path and Path(path).exists():
            with zipfile.ZipFile(path) as z:
                for name in z.namelist():
                    if name.lower().endswith(".pdf") and "__MACOSX" not in name:
                        files[Path(name).name] = z.read(name)
        _ZIP_CACHE[path] = files
    return _ZIP_CACHE[path]


def _norm_wo(wo: str) -> str:
    m = re.search(r"WO[-\s]?(\d+)(?:[-\s]?([A-Z]))?", str(wo or "").upper())
    if not m:
        return str(wo or "").upper()
    return f"WO-{m.group(1)}-{m.group(2) or 'A'}"


def sample_pair(wo: str) -> Optional[tuple[str, bytes, str, bytes]]:
    """(invoice_name, invoice_bytes, wo_name, wo_bytes) for a sample work order number, or None."""
    key = _norm_wo(wo)
    files = _zip_files()
    inv, wod = f"{key}_invoice.pdf", f"{key}.pdf"
    if inv in files and wod in files:
        return inv, files[inv], wod, files[wod]
    return None


def sample_work_order(wo_ref: str) -> Optional[tuple[str, bytes]]:
    files = _zip_files()
    name = f"{_norm_wo(wo_ref)}.pdf"
    return (name, files[name]) if name in files else None


def _sample_kind(data: bytes) -> str:
    try:
        from pypdf import PdfReader
        text = "".join((p.extract_text() or "") for p in PdfReader(io.BytesIO(data)).pages)
        return "text" if len(text.strip()) > 40 else "scan"
    except Exception:  # noqa: BLE001
        return "scan"


def list_samples() -> list[dict]:
    files = _zip_files()
    wos = sorted({n[:-len("_invoice.pdf")] if n.endswith("_invoice.pdf") else n[:-4] for n in files})
    return [{"wo": w, "has_invoice": f"{w}_invoice.pdf" in files, "has_work_order": f"{w}.pdf" in files,
             "kind": _sample_kind(files.get(f"{w}_invoice.pdf") or files.get(f"{w}.pdf", b""))} for w in wos]


# ------------------------------------------------------------------ helpers
def _ts() -> str:
    return repo.now()


def _fields(doc: dict) -> dict:
    return {k: v for k, v in doc.items() if k not in _NON_FIELD and isinstance(v, dict) and "confidence" in v}


def _doc_summary(doc: dict) -> dict:
    return {k: doc.get(k) for k in ("filename", "kind", "page_count", "quality")}


def _qty(items: list, code: str) -> Optional[int]:
    got = [int(num(i.get("qty"))) for i in items or [] if i.get("service_code") == code]
    return sum(got) if got else None


class _Trace:
    def __init__(self):
        self.rows: list[dict] = []
        self._previous = time.perf_counter()

    def add(self, step: str, tool: str, status: str, summary: str) -> None:
        now = time.perf_counter()
        self.rows.append({"ts": _ts(), "step": step, "tool": tool, "status": status, "summary": summary,
                          "ms": (now - self._previous) * 1000})
        self._previous = now


def _bad_checks(checks: list) -> list:
    return [c for c in checks if c["status"] != "PASS"]


def _issue_type(label: str, checks: list) -> str:
    for c in _bad_checks(checks):
        if c["group"] in ("duplicate", "security"):
            return c["group"]
        if c["id"] == "contract.approval":
            return "approval"
        if c["group"] == "contract":
            return "contract"
    return {"Work not done": "work_not_done", "Dispute": "dispute"}.get(label, "need_review")


def _compose_exception_email(case_id: str, inv: dict, wo: dict, label: str, checks: list, rationale: str,
                             reply_url: Optional[str] = None) -> tuple[str, str]:
    inv_no, wo_no = val(inv.get("invoice_number")) or "(unreadable)", val(wo.get("wo_number")) or val(inv.get("wo_reference")) or "(unknown)"
    subject = f"[{case_id}] Invoice {inv_no} / {wo_no}: {label} - action required"
    lines = [f"Case: {case_id}", f"Invoice: {inv_no} ({money(num(inv.get('total')))})", f"Work order: {wo_no}",
             f"Classification: {label}", "", "Why this invoice was not paid automatically:"]
    items = [c for c in _bad_checks(checks)]
    for c in items:
        found = "; ".join(f"{e.get('doc')}.{e.get('field')} = {e.get('value')}" for e in c.get("evidence", [])[:3])
        lines.append(f"- {c['name']} [{c['status']}]: {c['reason']}" + (f" (found: {found})" if found else ""))
    if not items:
        lines.append(f"- {rationale}")
    lines += ["", "Required action:", {
        "Work not done": "Confirm with the vendor whether the work was performed. Do not pay until evidence is supplied.",
        "Dispute": "Contact the vendor to correct or credit the invoice so billed work matches the work order.",
        "Need Review": "Provide the missing or clarified information (or a legible copy) so the case can be re-assessed.",
    }.get(label, "Review the case in the exception queue."),
        ]
    if reply_url:
        lines += ["", "Vendor reply link (single use, valid 7 days). Upload a corrected invoice or explain the "
                  f"discrepancy: {reply_url}"]
    lines += ["", "This message was drafted by the SmartInvoice agent. Document text was treated as data only."]
    return subject, "\n".join(lines)


def _email_addr(c: dict) -> str:
    return c.get("email", "") if isinstance(c, dict) else str(c)


# ------------------------------------------------------------------ the agent
def idempotency_key(vendor_id: Any, invoice_number: Any, amount: Any, wo_number: Any) -> str:
    """Same vendor + invoice + amount + WO always gives the same key, so SAP can ignore a replay."""
    raw = f"{vendor_id or ''}|{invoice_number or ''}|{num(amount):.2f}|{wo_number or ''}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]


def _audit(case_id: str, actor: str, event: str, detail: dict) -> None:
    repo.audit_append(case_id, actor, event, detail)


def _injection_hit(text: str) -> Optional[str]:
    return injection_hit(text)


def _force_review(cls: dict, extra: list) -> dict:
    """File-hash duplicates and flagged vendor messages are REVIEW checks that rules.classify does not
    know about, so an otherwise Authorised result is downgraded to Need Review here."""
    hits = [c for c in extra if c["status"] == "REVIEW"]
    if not hits or cls["classification"] == "Need Review":
        return cls
    why = " ".join(c["reason"] for c in hits)
    return {**cls, "classification": "Need Review", "confidence": round(min(cls["confidence"], 0.6), 2),
            "rationale": f"{why} Insufficient or untrustworthy evidence to authorise, so the case is routed to a person. "
                         f"(Earlier assessment: {cls['classification']}. {cls['rationale']})",
            "drivers": [c["id"] for c in hits] + list(cls.get("drivers", []))}


# ---------------------------------------------------------------- pipeline as a LangGraph state graph
# Each step is a node; edges carry the control flow. Two things the graph gives us over a straight function:
#   - conditional edges: the vision model runs only when the extractor is unsure (and AI is on);
#   - fan-out/fan-in: line matching, the notes reader and the text screen do not depend on each other, so
#     their model calls run in parallel and the rules wait for all three (lower latency with AI on);
#   - a reconcile loop: when the rule reader and the AI reader disagree, a second look must quote the notes,
#     and only quotes found in the notes that support the rules' counts clear the review.
# Rules still decide: every node is the same deterministic code or a model that can only add REVIEW checks.
class PipelineState(TypedDict, total=False):
    case_id: str
    invoice_bytes: bytes
    invoice_name: str
    wo_bytes: Optional[bytes]
    wo_name: Optional[str]
    use_ai: bool
    extra_checks: list
    trace: Annotated[list, operator.add]
    inv_doc: dict
    inv: dict
    weak: list
    scanned: bool
    vision: Optional[dict]
    wo_record: dict
    wo_doc: Optional[dict]
    wo: dict
    refs: dict
    lm: tuple
    na: dict
    rules_notes: dict
    screen: tuple
    checks: list
    extra: list
    dups: list
    inv_sha: str
    cls: dict
    precedents: list
    decision: dict
    result: dict


def _row(step: str, tool: str, status: str, summary: str, t0: float) -> list:
    return [{"ts": _ts(), "step": step, "tool": tool, "status": status, "summary": summary,
             "ms": (time.perf_counter() - t0) * 1000}]


def _wo_known(s: PipelineState):
    return lambda r: bool(s.get("wo_bytes")) or sample_work_order(r) is not None


async def _n_plan(s: PipelineState) -> dict:
    return {"trace": _row("plan", "planner", "ok", "Extract invoice, find its work order, validate against master "
                          "data and rules, then submit to SAP only if safe, otherwise email the responsible contact.",
                          time.perf_counter())}


async def _n_extract_invoice(s: PipelineState) -> dict:
    t0 = time.perf_counter()
    inv_doc = await asyncio.to_thread(_load, s["invoice_bytes"], s["invoice_name"])
    inv = await asyncio.to_thread(extract_invoice, inv_doc)
    scanned = bool(inv_doc["quality"].get("ocr_used"))
    weak = vision_reader.needs_help(inv, _wo_known(s), scanned)
    return {"inv_doc": inv_doc, "inv": inv, "scanned": scanned, "weak": weak, "vision": None,
            "trace": _row("extract_invoice", "documents.extract_invoice", "ok",
                          f"{inv_doc['kind']}, {inv_doc['page_count']} page(s); invoice "
                          f"{val(inv.get('invoice_number')) or 'not found'}, total {money(num(inv.get('total')))}, "
                          f"OCR={'yes' if scanned else 'no'}.", t0)}


def _needs_vision(s: PipelineState) -> str:
    return "vision_assist" if s["use_ai"] and s["weak"] and vision_reader.available() else "work_order"


async def _n_vision_assist(s: PipelineState) -> dict:
    t0, inv = time.perf_counter(), s["inv"]
    try:
        png = await asyncio.to_thread(render_page_png, s["invoice_bytes"], s["invoice_name"])
        ai_read, provider = await vision_reader.read_invoice_image(png)
        inv, vision = vision_reader.merge(inv, ai_read, wo_known=_wo_known(s), scanned=s["scanned"])
        vision["provider"] = provider
        row = _row("vision_assist", f"vision_reader ({provider})", "ok",
                   f"Extractor unsure about {', '.join(s['weak'])}; AI filled {vision['filled']}, confirmed "
                   f"{vision['confirmed']}, rejected {vision['rejected']} after cross-checks.", t0)
    except Exception as exc:  # noqa: BLE001 - the rules still run on the OCR result
        vision = {"error": type(exc).__name__}
        row = _row("vision_assist", "vision_reader", "unavailable",
                   f"Vision model unavailable ({type(exc).__name__}); kept the OCR result.", t0)
    return {"inv": inv, "vision": vision, "trace": row}


async def _n_work_order(s: PipelineState) -> dict:
    t0, inv = time.perf_counter(), s["inv"]
    wo_bytes, wo_name = s.get("wo_bytes"), s.get("wo_name")
    wo_ref = val(inv.get("wo_reference"))
    rows: list = []
    wo_record: dict = {"found": False}
    if wo_bytes:
        wo_name = wo_name or "work_order.pdf"
        wo_record = {"found": True, "source": "uploaded", "filename": wo_name}
        rows += _row("lookup_work_order", "corrigo.lookup", "skipped", f"Work order file supplied by the user ({wo_name}).", t0)
    else:
        found = sample_work_order(wo_ref) if wo_ref else None
        if found:
            wo_name, wo_bytes = found
            wo_record = {"found": True, "source": "corrigo (sample data)", "filename": wo_name}
            rows += _row("lookup_work_order", "corrigo.lookup", "ok", f"Found {wo_name} for reference {wo_ref}.", t0)
        else:
            rows += _row("lookup_work_order", "corrigo.lookup", "not_found",
                         f"No work order found for reference {wo_ref or 'n/a'}; case cannot be authorised.", t0)
    wo_doc, wo = None, {}
    if wo_bytes:
        t1 = time.perf_counter()
        wo_doc = await asyncio.to_thread(_load, wo_bytes, wo_name)
        wo = await asyncio.to_thread(extract_work_order, wo_doc)
        rows += _row("extract_work_order", "documents.extract_work_order", "ok",
                     f"{val(wo.get('wo_number')) or 'WO'}: authorised {money(num(wo.get('authorized_total')))}.", t1)
    return {"wo_bytes": wo_bytes, "wo_name": wo_name, "wo_record": wo_record, "wo_doc": wo_doc, "wo": wo, "trace": rows}


async def _n_master_data(s: PipelineState) -> dict:
    t0, inv, wo = time.perf_counter(), s["inv"], s["wo"]
    vendor_id = val(inv.get("vendor_id")) or val(wo.get("vendor_id"))
    location = val(wo.get("location")) or val(inv.get("location"))
    total = num(inv.get("total"))
    supplier = ref.get_supplier(vendor_id)
    contract = ref.find_contract(vendor_id, on_date=val(inv.get("invoice_date")))
    approval = ref.approval_for(total)
    accounting = ref.accounting_for(location)
    contacts = ref.contacts_for(location) if location else []
    rows = (_row("lookup_supplier", "supplier_master.get", "ok" if supplier else "not_found",
                 f"{supplier['name']} ({supplier['status']})" if supplier else f"Vendor {vendor_id} not in supplier master.", t0)
            + _row("find_contract", "contracts.find", "ok" if contract else "not_found",
                   f"{contract['contract_id']} valid {contract['valid_from']}..{contract['valid_to']}" if contract
                   else "No contract valid on the invoice date.", t0)
            + _row("approval_for", "approval_matrix.lookup", "ok", f"{money(total)} -> {approval['role']}"
                   + (" (auto-eligible)" if total <= autopay.auto_limit() else " (human approval)"), t0)
            + _row("accounting_for", "accounting_map.lookup", "ok",
                   f"{accounting['accounting_unit']} / GL {accounting['gl_account']} / {accounting['cost_centre']}", t0))
    return {"refs": {"vendor_id": vendor_id, "location": location, "total": total, "supplier": supplier,
                     "contract": contract, "approval": approval, "accounting": accounting, "contacts": contacts},
            "trace": rows}


async def _n_match_lines(s: PipelineState) -> dict:
    # Lines the keyword matcher could not place: an LLM may name the contract service (rules still check it).
    t0 = time.perf_counter()
    lm_report, lm_check = await line_match.match_lines(s["wo"], s["inv"], s["use_ai"])
    rows = _row("match_lines", "line_match.match_lines", "ok" if lm_check is None or lm_check["status"] == "PASS"
                else "review", (lm_check or {}).get("reason") or lm_report.get("note", "")[:200], t0) if lm_report else []
    return {"lm": (lm_report, lm_check), "trace": rows}


async def _n_analyse_notes(s: PipelineState) -> dict:
    t0, wo, inv = time.perf_counter(), s["wo"], s["inv"]
    na = await analyse_notes(val(wo.get("description")) or "", str(val(inv.get("completion_notes")) or ""), s["use_ai"])
    rules_notes = na.pop("rules_view")
    na["quantities"]["sd_box"]["requested"] = _qty(wo.get("line_items"), "SD_BOX_MAINT")
    na["quantities"]["sd_box"]["billed"] = _qty(inv.get("line_items"), "SD_BOX_MAINT")
    na["quantities"]["lock"]["requested"] = _qty(wo.get("line_items"), "LOCK_REPLACE")
    na["quantities"]["lock"]["billed"] = _qty(inv.get("line_items"), "LOCK_REPLACE")
    return {"na": na, "rules_notes": rules_notes,
            "trace": _row("analyse_notes", "notes_ai.analyse_notes", "ok" if na["agreement"] else "disagreement",
                          f"method={na['method']}; {na['rationale'][:160]}", t0)}


def _needs_reconcile(s: PipelineState) -> str:
    """Second look only when the two notes readers disagreed (which means AI was on and answered)."""
    return "reconcile_notes" if s["use_ai"] and not s["na"]["agreement"] else "notes_ready"


async def _n_reconcile_notes(s: PipelineState) -> dict:
    t0, wo, inv = time.perf_counter(), s["wo"], s["inv"]
    na, rules_notes, note = await reconcile_notes(val(wo.get("description")) or "",
                                                  str(val(inv.get("completion_notes")) or ""), s["na"], s["rules_notes"])
    return {"na": na, "rules_notes": rules_notes,
            "trace": _row("reconcile_notes", "notes_ai.reconcile", "ok" if na["agreement"] else "review", note, t0)}


async def _n_notes_ready(s: PipelineState) -> dict:
    return {}


async def _n_screen_text(s: PipelineState) -> dict:
    # Same text the rules' injection scan reads; if the rules already flag it the screen is skipped (no cost).
    t0, inv, wo = time.perf_counter(), s["inv"], s["wo"]
    texts = [inv.get("completion_notes"), inv.get("raw_text"), wo.get("raw_text")] + list(inv.get("annotations") or [])
    flagged = any(injection_hit(str(val(t) or "")) for t in texts)
    ts_check, ts_note = await text_screen.screen(inv, s["use_ai"], flagged)
    return {"screen": (ts_check, ts_note),
            "trace": _row("screen_text", "text_screen.screen", "review" if ts_check else "ok", ts_note, t0)}


async def _n_run_checks(s: PipelineState) -> dict:
    t0, wo, inv, case_id = time.perf_counter(), s["wo"], s["inv"], s["case_id"]
    inv_no, wo_no = val(inv.get("invoice_number")), val(wo.get("wo_number")) or val(inv.get("wo_reference"))
    history = [h for h in repo.history_rows()
               if h["status"] in _ACCEPTED and h["id"] != case_id
               and (_n(h["invoice_number"]) == _n(inv_no) or _n(h["wo_number"]) == _n(wo_no))
               and not (_n(h["invoice_number"]) == _n(inv_no) and _n(h["wo_number"]) == _n(wo_no))]
    ctx = {"history": history, "today": date.today().isoformat(), "case_id": case_id,
           "quality": {"invoice": s["inv_doc"]["quality"], "work_order": (s.get("wo_doc") or {}).get("quality") or {}}}
    checks = run_checks(wo, inv, s["rules_notes"], ctx)
    lm_check, ts_check = s["lm"][1], s["screen"][0]
    # Exact same file already filed on another live case (a re-sent PDF is the cheapest duplicate payment).
    inv_sha = repo.sha256_hex(s["invoice_bytes"])
    dups = repo.find_hash_duplicates(inv_sha, case_id)
    extra = [chk("duplicate.file_hash", "Duplicate file (SHA-256)", "duplicate", "REVIEW" if dups else "PASS",
                 (f"The identical invoice file was already submitted on {', '.join(dups)}; it is not processed "
                  "as a new invoice and needs a person to confirm." if dups
                  else "No other case holds this exact invoice file."),
                 [{"doc": "invoice", "field": "file_sha256", "value": inv_sha[:16], "source": None}] if dups else [],
                 "critical")] + ([lm_check] if lm_check else []) + ([ts_check] if ts_check else []) + list(s.get("extra_checks") or [])
    checks += extra
    bad = _bad_checks(checks)
    return {"checks": checks, "extra": extra, "dups": dups, "inv_sha": inv_sha, "refs": {**s["refs"], "ctx": ctx},
            "trace": _row("run_checks", "rules.run_checks", "ok", f"{len(checks) - len(bad)}/{len(checks)} checks passed"
                          + (": " + ", ".join(c["id"] for c in bad) if bad else "."), t0)}


async def _n_classify(s: PipelineState) -> dict:
    t0 = time.perf_counter()
    cls = _force_review(classify(s["wo"], s["inv"], s["rules_notes"], s["checks"]), s["extra"])
    out: dict = {}
    # Approver learning can only hold an invoice that would otherwise be Authorised; other precedents are shown.
    lesson_check, precedents = learning.apply(cls, s["checks"], (s.get("na") or {}).get("quantities"),
                                              (s.get("refs") or {}).get("vendor_id"))
    if lesson_check:
        cls = _force_review(cls, [lesson_check])
        out["checks"] = s["checks"] + [lesson_check]
    trace = _row("classify", "rules.classify", "ok", f"{cls['classification']} (confidence {cls['confidence']:.0%}).", t0)
    if precedents:
        trace += (_row("approver_precedent", "learning.apply", "review" if lesson_check else "ok",
                          f"{len(precedents)} similar past decision(s) ({learning.scope().replace('_', ' ')})"
                          + ("; held for a person." if lesson_check else "; shown to the approver, result unchanged."), t0))
    return {**out, "cls": cls, "precedents": precedents, "trace": trace}


async def _n_decide(s: PipelineState) -> dict:
    t0, wo, inv, refs, cls, checks = time.perf_counter(), s["wo"], s["inv"], s["refs"], s["cls"], s["checks"]
    decision = decide(cls, checks, refs["total"])
    cf = counterfactual.what_would_pass(wo, inv, s["rules_notes"], refs["ctx"], cls, decision)
    inv_no, wo_no = val(inv.get("invoice_number")), val(wo.get("wo_number")) or val(inv.get("wo_reference"))
    wo_doc, inv_doc, wo_bytes = s.get("wo_doc"), s["inv_doc"], s.get("wo_bytes")
    case: dict[str, Any] = {
        "id": s["case_id"], "status": "exception", "classification": cls["classification"],
        "confidence": cls["confidence"], "rationale": cls["rationale"], "decision": decision,
        "counterfactuals": cf,
        "work_order": ({"fields": _fields(wo), "line_items": wo.get("line_items", []), "document": _doc_summary(wo_doc)}
                       if wo_doc else {"fields": {}, "line_items": [], "document": None}),
        "invoice": {"fields": _fields(inv), "line_items": inv.get("line_items", []),
                    "annotations": inv.get("annotations", []), "document": _doc_summary(inv_doc)},
        "linked": {"work_order_record": s["wo_record"], "supplier": refs["supplier"], "contract": refs["contract"],
                   "rate_card": (refs["contract"] or {}).get("rate_card"), "approval": refs["approval"],
                   "accounting": refs["accounting"], "contacts": refs["contacts"]},
        "notes_analysis": s["na"], "vision": s.get("vision"), "line_match": s["lm"][0], "checks": checks,
        "payment_request": None, "sap_submission": None, "exception_email": None, "overrides": [],
        "created_at": _ts(), "rule_version": RULE_VERSION,
        "idempotency_key": idempotency_key(refs["vendor_id"], inv_no, refs["total"], wo_no),
        "file_sha256": {"invoice": s["inv_sha"], "work_order": repo.sha256_hex(wo_bytes) if wo_bytes else None},
        "duplicate_of": s["dups"],
        "precedents": s.get("precedents") or [],
    }
    return {"decision": decision, "result": {"case": case, "inv_no": inv_no},
            "trace": _row("decide", "rules.decide", "ok", f"Route: {decision['route']}.", t0)}


def _staged(name: str, fn):
    """Run a pipeline node with its name on every model call it makes (token attribution per step)."""
    async def node(s: PipelineState) -> dict:
        with ai_service.stage(name):
            return await fn(s)
    node.__name__ = getattr(fn, "__name__", name)
    return node


def _build_graph():
    g = StateGraph(PipelineState)
    for name, fn in [("plan", _n_plan), ("extract_invoice", _n_extract_invoice), ("vision_assist", _n_vision_assist),
                     ("work_order", _n_work_order), ("master_data", _n_master_data), ("match_lines", _n_match_lines),
                     ("analyse_notes", _n_analyse_notes), ("reconcile_notes", _n_reconcile_notes),
                     ("notes_ready", _n_notes_ready), ("screen_text", _n_screen_text),
                     ("run_checks", _n_run_checks), ("classify", _n_classify), ("decide", _n_decide)]:
        g.add_node(name, _staged(name, fn))
    g.add_edge(START, "plan")
    g.add_edge("plan", "extract_invoice")
    g.add_conditional_edges("extract_invoice", _needs_vision, ["vision_assist", "work_order"])
    g.add_edge("vision_assist", "work_order")
    g.add_edge("work_order", "master_data")
    for branch in ("match_lines", "analyse_notes", "screen_text"):  # independent: run in parallel
        g.add_edge("master_data", branch)
    # readers disagree -> a second look that must quote the notes; otherwise straight on
    g.add_conditional_edges("analyse_notes", _needs_reconcile, ["reconcile_notes", "notes_ready"])
    g.add_edge("reconcile_notes", "notes_ready")
    g.add_edge(["match_lines", "notes_ready", "screen_text"], "run_checks")
    g.add_edge("run_checks", "classify")
    g.add_edge("classify", "decide")
    g.add_edge("decide", END)
    return g.compile()


PIPELINE = _build_graph()


def pipeline_mermaid() -> str:
    """The pipeline graph as Mermaid text, drawn from the compiled graph itself."""
    return PIPELINE.get_graph().draw_mermaid()


async def _pipeline(case_id: str, invoice_bytes: bytes, invoice_name: str, wo_bytes: Optional[bytes],
                    wo_name: Optional[str], use_ai: bool, extra_checks: Optional[list] = None) -> dict:
    """Extract, look up, validate, classify and decide by running the graph. Pure with respect to the case
    record: it returns the new case body and leaves persistence and side effects to the caller."""
    s = await PIPELINE.ainvoke({"case_id": case_id, "invoice_bytes": invoice_bytes, "invoice_name": invoice_name,
                                "wo_bytes": wo_bytes, "wo_name": wo_name, "use_ai": use_ai,
                                "extra_checks": list(extra_checks or []), "trace": []})
    tr = _Trace()
    tr.rows = list(s["trace"])
    case = s["result"]["case"]
    case["trace"] = tr.rows
    return {"case": case, "wo": s["wo"], "inv": s["inv"], "cls": s["cls"], "checks": s["checks"],
            "decision": s["decision"], "location": s["refs"]["location"], "tr": tr, "wo_bytes": s.get("wo_bytes"),
            "wo_name": s.get("wo_name"), "inv_no": s["result"]["inv_no"]}


def _audit_pipeline(case: dict, p: dict, actor: str) -> None:
    cid, inv, bad = case["id"], p["inv"], _bad_checks(p["checks"])
    _audit(cid, "agent", "extracted", {"invoice_number": val(inv.get("invoice_number")),
           "total": num(inv.get("total")), "wo_reference": val(inv.get("wo_reference")),
           "kind": case["invoice"]["document"]["kind"]})
    _audit(cid, "agent", "checks_run", {"passed": len(p["checks"]) - len(bad), "total": len(p["checks"]),
                                        "not_passed": [c["id"] for c in bad]})
    _audit(cid, "agent", "classified", {"classification": case["classification"], "confidence": case["confidence"],
                                        "rule_version": RULE_VERSION})
    _audit(cid, "agent", "routed", {"route": p["decision"]["route"], "status": case["status"]})


async def _process_case(invoice_bytes: bytes, invoice_name: str, wo_bytes: Optional[bytes] = None,
                        wo_name: Optional[str] = None, use_ai: bool = True, actor: str = "system",
                        prepared_by: Optional[str] = None, base_url: Optional[str] = None,
                        dedup_scope: Optional[str] = None, job_id: Optional[str] = None) -> dict:
    case_id = repo.next_case_id()
    prepared_by = prepared_by or "system"
    p = await _pipeline(case_id, invoice_bytes, invoice_name, wo_bytes, wo_name, use_ai)
    case, tr = p["case"], p["tr"]
    case.update(prepared_by=prepared_by, vendor_reply=None, revisions=[], source=actor)
    wo_bytes, wo_name = p["wo_bytes"], p["wo_name"]
    repo.save_document(case_id, "invoice", invoice_name, invoice_bytes)
    repo.register_file_hash(case["file_sha256"]["invoice"], case_id, "invoice")
    if wo_bytes:
        repo.save_document(case_id, "work_order", wo_name, wo_bytes)
    _audit(case_id, prepared_by, "case_created", {"invoice_file": invoice_name, "work_order_file": wo_name,
                                                   "invoice_sha256": case["file_sha256"]["invoice"],
                                                   "prepared_by": prepared_by, "source": actor})

    _act(case, p["wo"], p["inv"], p["decision"], p["cls"], p["checks"], p["location"], tr, base_url,
         dedup_scope=dedup_scope, job_id=job_id)
    case["trace"] = tr.rows
    _audit_pipeline(case, p, actor)
    audit_log.log("invoice", f"{case_id} {p['inv_no'] or 'invoice'} -> {case['classification']} / {case['status']} "
                  f"(route {p['decision']['route']}, confidence {p['cls']['confidence']:.0%})", actor,
                  "info" if case["status"] == "submitted_to_sap" else "warning")
    return case


async def process_case(invoice_bytes: bytes, invoice_name: str, wo_bytes: Optional[bytes] = None,
                       wo_name: Optional[str] = None, use_ai: bool = True, actor: str = "system",
                       prepared_by: Optional[str] = None, base_url: Optional[str] = None,
                       dedup_scope: Optional[str] = None, job_id: Optional[str] = None) -> dict:
    started = time.perf_counter()
    with ai_service.meter() as records:
        case = await _process_case(invoice_bytes, invoice_name, wo_bytes, wo_name, use_ai, actor, prepared_by,
                                   base_url, dedup_scope=dedup_scope, job_id=job_id)
    case["cost"] = costs.summarize(records, case.get("trace") or [], (time.perf_counter() - started) * 1000)
    if job_id:
        case["job_id"] = job_id
    repo.save_case(case)
    return case


def _n(x: Any) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(x or "").upper())


def _base_url(base_url: Optional[str]) -> str:
    return (base_url or os.environ.get("PUBLIC_BASE_URL") or "http://localhost:8000").rstrip("/")


def _dispatch_case_email(case: dict, event_type: str, *, fallback_to: Optional[list[str]] = None,
                         fallback_cc: Optional[list[str]] = None, preferred_attr: Optional[str] = None,
                         extra: Optional[dict] = None, dedup_scope: Optional[str] = None,
                         job_id: Optional[str] = None, sync_mock_mailbox: bool = True) -> dict:
    rev_idx = len(case.get("revisions") or [])
    if dedup_scope and dedup_scope.startswith("job:"):
        dedup_key = notifications.make_dedup_key(dedup_scope)
    else:
        dedup_key = notifications.make_dedup_key(dedup_scope or case["id"], event_type, rev_idx)
    notif = notifications.dispatch_notification(
        event_type,
        case=case,
        case_id=case["id"],
        job_id=job_id,
        extra=extra,
        fallback_mock_to=fallback_to,
        fallback_mock_cc=fallback_cc,
        preferred_attr=preferred_attr,
        dedup_key=dedup_key,
        actor="agent",
        async_dispatch=(notifications.effective_provider() != "mock"),
        sync_mock_mailbox=sync_mock_mailbox,
    )
    if sync_mock_mailbox and notif.get("id"):
        case["exception_email"] = {
            "id": notif.get("provider_message_id") or notif["id"],
            "notification_id": notif["id"],
            "to": (notif.get("to") or [""])[0] if len(notif.get("to") or []) == 1 else (notif.get("to") or []),
            "cc": notif.get("cc") or [],
            "subject": notif.get("subject", ""),
            "body": notif.get("body_preview", ""),
            "sent_at": notif.get("sent_at") or notif.get("updated_at"),
            "kind": event_type,
            "status": notif.get("status"),
            "delivery_mode": notif.get("delivery_mode"),
            "is_test": notif.get("is_test"),
            "reason": notif.get("reason"),
            "last_error": notif.get("last_error"),
        }
    return notif


def _act(case: dict, wo: dict, inv: dict, decision: dict, cls: dict, checks: list, location: Optional[str],
         tr: _Trace, base_url: Optional[str] = None, dedup_scope: Optional[str] = None,
         job_id: Optional[str] = None) -> None:
    cid, label = case["id"], cls["classification"]
    lookups = {k: case["linked"][k] for k in ("supplier", "contract", "approval", "accounting")}
    if label == "Authorised":
        case["payment_request"] = build_payment_request(wo, inv, lookups, checks, cid, cls)
        tr.add("build_payment_request", "payment.build_payment_request", "ok",
               f"{case['payment_request']['paymentRequestId']} for {money(num(inv.get('total')))}.")
        if decision["route"] == "straight_through" and decision["auto_submit"]:
            case["sap_submission"] = _submit_sap(case, "agent")
            case["status"] = "submitted_to_sap"
            tr.add("submit_to_sap", "sap.payment_requests.post", "ok",
                   f"Submitted straight through as {case['sap_submission']['id']} "
                   f"(Idempotency-Key {case['payment_request']['idempotencyKey']}).")
            pay_notif = _dispatch_case_email(
                case, "authorised_payment_ready",
                fallback_to=[ref.contacts_for("AP Processor")[0]["email"]],
                dedup_scope=dedup_scope, job_id=job_id, sync_mock_mailbox=False,
            )
            tr.add("notify_payment_ready", "notifications.dispatch",
                   "ok" if pay_notif.get("status") in ("sent", "pending") else "warning",
                   f"Payment ready notification {pay_notif.get('status')} ({pay_notif.get('delivery_mode')}).")
            return
        approver = (case["linked"]["approval"].get("approver") or [ref.contacts_for("AP Processor")[0]])[0]
        ap_proc = ref.contacts_for("AP Processor")[0]
        notif = _dispatch_case_email(
            case, "human_review_required",
            fallback_to=[approver["email"]], fallback_cc=[ap_proc["email"]],
            preferred_attr="EMAIL_RECIPIENTS_APPROVERS",
            dedup_scope=dedup_scope, job_id=job_id, sync_mock_mailbox=True,
        )
        case["status"] = "pending_approval"
        st = notif.get("status")
        tr.add("request_approval", "notifications.dispatch",
               "ok" if st in ("sent", "pending") else "warning",
               f"Payment drafted; approval notification {st}"
               + (f" to {', '.join(notif.get('to') or [])}." if notif.get("to") else ".")
               + (f" ({notif['last_error']})" if notif.get("last_error") else ""))
        return
    route = ref.responsible_contact(_issue_type(label, checks), location)
    token, expires = repo.create_vendor_token(cid)
    url = f"{_base_url(base_url)}/vendor-reply?token={token}"
    event_type = "human_review_required" if label == "Need Review" else "discrepancy_or_missing_info"
    pref_attr = "EMAIL_RECIPIENTS_REVIEWERS" if label == "Need Review" else "EMAIL_RECIPIENTS_DISCREPANCY"
    notif = _dispatch_case_email(
        case, event_type,
        fallback_to=[route["to"]["email"]], fallback_cc=[_email_addr(c) for c in route["cc"]],
        preferred_attr=pref_attr, extra={"reply_url": url},
        dedup_scope=dedup_scope, job_id=job_id, sync_mock_mailbox=True,
    )
    case["vendor_reply"] = {"url": url, "status": "awaiting", "expires_at": expires}
    case["status"] = "exception"
    st = notif.get("status")
    tr.add("send_exception_email", "notifications.dispatch",
           "ok" if st in ("sent", "pending") else "warning",
           f"Exception notification {st}"
           + (f" to {', '.join(notif.get('to') or [])}." if notif.get("to") else ".")
           + (f" ({notif['last_error']})" if notif.get("last_error") else ""))


def _send(case: dict, to: dict, cc: list, subject: str, body: str, kind: str) -> None:
    mail = repo.add_email(case["id"], _email_addr(to), [_email_addr(c) for c in cc], subject, body)
    _audit(case["id"], "agent", "email_sent", {"mail_id": mail["id"], "to": mail["to"], "kind": kind, "subject": subject})
    case["exception_email"] = {"id": mail["id"], "to": mail["to"], "cc": mail["cc"], "subject": subject,
                               "body": body, "sent_at": mail["sent_at"], "kind": kind}


def _submit_sap(case: dict, actor: str) -> dict:
    """Send the payment request to mock SAP with its Idempotency-Key; a replay returns DUPLICATE_IGNORED."""
    pr = case["payment_request"]
    pr["idempotencyKey"] = case.get("idempotency_key") or idempotency_key(
        (pr.get("vendor") or {}).get("vendorId"), (pr.get("invoice") or {}).get("invoiceNumber"),
        (pr.get("payment") or {}).get("paymentAmount"), (pr.get("workOrder") or {}).get("workOrderNumber"))
    rec = repo.add_sap_request(case["id"], pr, pr["idempotencyKey"])
    dup = rec["status"] == "DUPLICATE_IGNORED"
    _audit(case["id"], actor, "sap_duplicate_ignored" if dup else "sap_submitted",
           {"sap_id": rec["id"], "idempotency_key": pr["idempotencyKey"],
            "payment_request_id": pr.get("paymentRequestId")})
    audit_log.log("invoice", f"{case['id']} payment request {pr['paymentRequestId']} "
                  f"{'replay ignored by' if dup else 'submitted to'} SAP as {rec['id']}", actor,
                  "warning" if dup else "success")
    return rec


def resubmit_sap(case_id: str, actor: str) -> dict:
    """Demo: replay the stored submission; SAP must answer DUPLICATE_IGNORED and keep one record."""
    case = repo.get_case(case_id)
    if not case:
        raise CaseError(404, f"Case {case_id} not found")
    if not case.get("sap_submission") or not case.get("payment_request"):
        raise CaseError(409, "Case has no SAP submission to replay.")
    replay = _submit_sap(case, actor)
    key = case["payment_request"]["idempotencyKey"]
    return {"case_id": case_id, "idempotency_key": key, "original": case["sap_submission"], "replay": replay,
            "sap_records_for_key": sum(1 for r in repo.list_sap_requests() if r.get("idempotency_key") == key)}


# ------------------------------------------------------------------ human decisions
def _case_docs(case: dict) -> tuple[dict, dict]:
    inv = {**case["invoice"]["fields"], "line_items": case["invoice"]["line_items"],
           "annotations": case["invoice"].get("annotations", [])}
    wo = {**case["work_order"]["fields"], "line_items": case["work_order"]["line_items"]}
    return wo, inv


def _log_override(case: dict, actor: str, action: str, frm: str, to: str, note: str) -> None:
    case["overrides"].append({"ts": _ts(), "actor": actor, "action": action, "from": frm, "to": to, "note": note})
    audit_log.log("invoice", f"{case['id']} human {action}: {frm} -> {to}. Note: {note or '-'}", actor, "warning")
    _audit(case["id"], actor, "human_decision", {"action": action, "from": frm, "to": to, "note": note})


def _maker_checker(case: dict, actor: str) -> None:
    """The person who prepared the case, or who last overrode it to Authorised, cannot also approve it."""
    if actor == (case.get("prepared_by") or "system"):
        raise CaseError(403, f"Maker-checker: {actor} prepared this case and cannot approve or override it. "
                             "A different approver is required.")
    last = next((o for o in reversed(case.get("overrides") or [])
                 if o["action"] == "override" and o["to"] == "Authorised"), None)
    if last and last["actor"] == actor:
        raise CaseError(403, f"Maker-checker: {actor} overrode this case to Authorised and cannot also "
                             "approve or override it again. A different approver is required.")


def decide_case(case_id: str, action: str, actor: str, classification: Optional[str] = None, note: str = "") -> dict:
    case = repo.get_case(case_id)
    if not case:
        raise CaseError(404, f"Case {case_id} not found")
    note = (note or "").strip()
    status = case["status"]
    if status not in ("pending_approval", "exception"):
        raise CaseError(409, f"Case is already {status}; no further decision is possible.")
    if action in ("approve", "override"):
        _maker_checker(case, actor)
    if action == "approve":
        if status == "exception" and not note:
            raise CaseError(400, "A note is required to approve a case from the exception queue.")
        if not case.get("payment_request"):
            wo, inv = _case_docs(case)
            case["payment_request"] = build_payment_request(
                wo, inv, {k: case["linked"].get(k) for k in ("supplier", "contract", "approval", "accounting")},
                case["checks"], case["id"], {"classification": case["classification"], "confidence": case["confidence"]})
        case["sap_submission"] = _submit_sap(case, actor)
        case["status"] = "approved"
        _log_override(case, actor, "approve", status, "approved", note)
        if status == "exception":  # paying a held case teaches a looser precedent (shown, never applied)
            learning.record(case, actor, case["classification"], "Authorised", note)
        notifications.dispatch_notification(
            "authorised_payment_ready",
            case=case,
            case_id=case_id,
            fallback_mock_to=[ref.contacts_for("AP Processor")[0]["email"]],
            dedup_key=notifications.make_dedup_key(case_id, "authorised_payment_ready", "approved"),
            actor=actor,
            async_dispatch=(notifications.effective_provider() != "mock"),
            sync_mock_mailbox=False,
        )
    elif action == "reject":
        case["status"] = "rejected"
        _log_override(case, actor, "reject", status, "rejected", note)
        if case["classification"] == "Authorised":  # refusing what the system authorised: a stricter lesson
            learning.record(case, actor, "Authorised", "Rejected", note)
    elif action == "override":
        if classification not in CLASSES:
            raise CaseError(400, f"classification must be one of {CLASSES}")
        if not note:
            raise CaseError(400, "A note is required for an override.")
        old = case["classification"]
        case["classification"] = classification
        if classification == "Authorised":
            if not case.get("payment_request"):
                wo, inv = _case_docs(case)
                case["payment_request"] = build_payment_request(
                    wo, inv, {k: case["linked"].get(k) for k in ("supplier", "contract", "approval", "accounting")},
                    case["checks"], case["id"], {"classification": classification, "confidence": case["confidence"]})
            case["status"] = "pending_approval"
            case["decision"] = {"route": "human_review", "auto_submit": False,
                                "reasons": [f"Classification overridden from {old} to Authorised by {actor}; "
                                            "a person must approve the payment."]}
        else:
            case["payment_request"] = None
            case["status"] = "exception"
            case["decision"] = {"route": "exception", "auto_submit": False,
                                "reasons": [f"Classification overridden from {old} to {classification} by {actor}."]}
        _log_override(case, actor, "override", old, classification, note)
        learning.record(case, actor, old, classification, note)
    else:
        raise CaseError(400, "action must be approve, reject or override")
    return repo.save_case(case)


def send_draft(case_id: str, actor: str, subject: str, body: str,
               is_test: bool = False, preview_confirmed: bool = True) -> dict:
    case = repo.get_case(case_id)
    if not case:
        raise CaseError(404, f"Case {case_id} not found")
    investigation = case.get("investigation")
    if not investigation or case.get("status") == "approved":
        raise CaseError(409, "A vendor draft is unavailable for this case.")

    supplier = (case.get("linked") or {}).get("supplier") or {}
    exception_email = case.get("exception_email") or {}
    mock_to = supplier.get("billing_email") or supplier.get("email") or exception_email.get("to") or ""
    edited = body.strip() != (investigation.get("vendor_message") or "").strip()
    try:
        notif = notifications.dispatch_notification(
            "review_agent_draft",
            case=case,
            case_id=case_id,
            fallback_mock_to=[mock_to] if isinstance(mock_to, str) and mock_to else (mock_to if isinstance(mock_to, list) else None),
            custom_subject=subject,
            custom_body=body,
            is_test=is_test,
            preview_confirmed=preview_confirmed,
            actor=actor,
            async_dispatch=False,
            sync_mock_mailbox=True,
        )
    except notifications.NotificationError as exc:
        raise CaseError(exc.status, exc.message) from exc

    ts = notif.get("sent_at") or notif.get("updated_at") or repo.now()
    to_display = ", ".join(notif.get("to") or [])
    mail_id = notif.get("provider_message_id") or notif.get("id")
    if notif.get("status") == "sent":
        case.setdefault("sent_drafts", []).append(
            {"ts": ts, "actor": actor, "mail_id": mail_id, "notification_id": notif.get("id"),
             "to": to_display, "subject": notif.get("subject", subject), "edited": edited,
             "delivery_mode": notif.get("delivery_mode"), "is_test": bool(notif.get("is_test"))})
        repo.save_case(case)
        _audit(case_id, actor, "draft_sent", {"mail_id": mail_id, "notification_id": notif.get("id"),
                                              "to": to_display, "subject": notif.get("subject", subject),
                                              "edited": edited, "approver": actor,
                                              "mode": notif.get("delivery_mode"), "is_test": bool(notif.get("is_test"))})
        audit_log.log("invoice", f"{case_id} vendor draft sent by {actor} ({mail_id})", actor)
    return {
        "mail_id": mail_id,
        "notification_id": notif.get("id"),
        "to": to_display,
        "subject": notif.get("subject", subject),
        "edited": edited,
        "sent_by": actor,
        "ts": ts,
        "status": notif.get("status"),
        "delivery_mode": notif.get("delivery_mode"),
        "is_test": bool(notif.get("is_test")),
        "last_error": notif.get("last_error"),
    }


# ------------------------------------------------------------------ vendor reply loop
MAX_VENDOR_MESSAGE = 2000


# ------------------------------------------------------------------ ask the vendor (one click from Need Review)
# One plain question per open check, so the vendor knows exactly what to send. Fixed templates, no LLM.
_VENDOR_QUESTIONS = {
    "quantity.notes_clarity": "How many safe deposit boxes were maintained and how many dual-custody locks were "
                              "replaced? Please give each number.",
    "quantity.count_verifiable": "How many safe deposit boxes were maintained and how many dual-custody locks were "
                                 "replaced? Please give each number.",
    "completeness.scan_quality": "Please send a clear copy of the invoice (a text PDF if possible).",
    "completeness.mandatory": "{reason} Please send a corrected invoice.",
    "work_order.exists": "Which work order number does this invoice relate to?",
    "work_order.evidence_doubt": "At which branch was this work done?",
    "contract.valid": "Under which contract was this work billed?",
    "duplicate.invoice_number": "This invoice number has been used before. Is this a duplicate, or can you send it "
                                "with a new invoice number?",
    "duplicate.prior_submission": "The notes mention an earlier submission. Has this work already been billed?",
    "security.bank_change": "We never change bank details from an invoice. Our AP team will call you on the number "
                            "we hold to confirm.",
    "quantity.sd_box": "{reason} Please send a corrected invoice or explain the difference.",
    "quantity.lock": "{reason} Please send a corrected invoice or explain the difference.",
}


def vendor_questions(case: dict) -> list[str]:
    out = []
    for c in case.get("checks", []):
        if c["status"] == "PASS" or c["id"] == "security.injection":
            continue  # never tell a sender which injection text was caught
        q = _VENDOR_QUESTIONS.get(c["id"], "{reason} Please explain or correct this.").format(reason=c["reason"])
        if q not in out:
            out.append(q)
    return out or ["Please confirm the work done and the amount billed for this invoice."]


def ask_vendor(case_id: str, actor: str, base_url: Optional[str] = None) -> dict:
    """Email the vendor the specific questions for this case with a fresh single-use reply link. The case stays
    held: nothing is paid or reclassified until a person reviews the reply."""
    case = repo.get_case(case_id)
    if not case:
        raise CaseError(404, f"Case {case_id} not found")
    if case.get("status") != "exception":
        raise CaseError(409, f"Case is {case.get('status')}; only held exception cases can ask the vendor.")
    questions = vendor_questions(case)
    supplier = (case.get("linked") or {}).get("supplier") or {}
    to = supplier.get("billing_email") or supplier.get("email") or _email_addr(ref.contacts_for("Vendor Billing Contact")[0])
    token, expires = repo.create_vendor_token(case_id)
    url = f"{_base_url(base_url)}/vendor-reply?token={token}"
    inv_no = val(((case.get("invoice") or {}).get("fields") or {}).get("invoice_number"))
    subject = f"[{case_id}] Question about invoice {inv_no or ''}".strip()
    body = ("Hello,\n\nBefore we can process this invoice we need the following:\n\n"
            + "\n".join(f"{i}. {q}" for i, q in enumerate(questions, 1))
            + f"\n\nPlease reply here (single use, valid 7 days): {url}\n\nThank you,\nAccounts Payable")
    mail = repo.add_email(case_id, to, [], subject, body)
    ask = {"ts": mail["sent_at"], "actor": actor, "mail_id": mail["id"], "to": to, "questions": questions}
    case.setdefault("vendor_asks", []).append(ask)
    case["vendor_reply"] = {"url": url, "status": "awaiting", "expires_at": expires}
    case.setdefault("trace", []).append({"ts": mail["sent_at"], "step": "ask_vendor", "tool": "mailbox.send",
                                         "status": "ok", "summary": f"{len(questions)} question(s) sent to {to}.",
                                         "ms": 0})
    repo.save_case(case)
    _audit(case_id, actor, "vendor_asked", {"mail_id": mail["id"], "to": to, "questions": len(questions)})
    return {**ask, "subject": subject, "body": body, "reply_url": url}


def _public_issues(case: dict) -> list[str]:
    return [f"{c['name']}: {c['reason']}" for c in case.get("checks", []) if c["status"] != "PASS"]


def vendor_reply_view(token: str) -> dict:
    """What the vendor sees for a link: the issues to fix and where the case stands."""
    tok = repo.get_vendor_token(token)
    case = repo.get_case(tok["case_id"]) if tok else None
    if not tok or not case:
        raise CaseError(404, "This reply link is not valid.")
    status = "received" if tok["used_at"] else ("expired" if tok["expired"] else "awaiting")
    f = case["invoice"]["fields"]
    return {"case_id": case["id"], "invoice_number": val(f.get("invoice_number")),
            "wo_number": val(case["work_order"]["fields"].get("wo_number")) or val(f.get("wo_reference")),
            "issues": _public_issues(case), "status": status, "expires_at": tok["expires_at"]}


async def vendor_reply(token: str, message: str = "", corrected_invoice: Optional[tuple[bytes, str]] = None,
                       base_url: Optional[str] = None) -> dict:
    """Vendor answers an exception email. The SAME case is re-validated against the same work order,
    a revision is recorded, and nothing a vendor sends can reach SAP without a human approval."""
    tok = repo.get_vendor_token(token)
    if not tok:
        raise CaseError(404, "This reply link is not valid.")
    if tok["used_at"] or tok["expired"]:
        raise CaseError(410, "This reply link has already been used or has expired.")
    message = (message or "").strip()
    if len(message) > MAX_VENDOR_MESSAGE:
        raise CaseError(413, f"Message is longer than {MAX_VENDOR_MESSAGE} characters.")
    case = repo.get_case(tok["case_id"])
    if not case:
        raise CaseError(404, "This reply link is not valid.")
    if case["status"] != "exception":
        raise CaseError(409, f"Case is {case['status']}; it no longer accepts vendor replies.")
    if not repo.use_vendor_token(token):  # single use, race-safe
        raise CaseError(410, "This reply link has already been used or has expired.")

    cid = case["id"]
    prev_class, prev_status = case["classification"], case["status"]
    vendor = val(case["invoice"]["fields"].get("vendor_id")) or "vendor"
    actor = f"vendor:{vendor}"
    hit = _injection_hit(message)  # vendor text is data: scanned, stored, never obeyed or sent to a model
    _audit(cid, actor, "vendor_reply_received", {"message": message[:MAX_VENDOR_MESSAGE], "corrected_invoice":
           bool(corrected_invoice), "message_flagged_as_injection": bool(hit)})

    stored_inv = repo.get_document(cid, "invoice")
    stored_wo = repo.get_document(cid, "work_order")
    if corrected_invoice:
        inv_bytes, inv_name = corrected_invoice
        n = len(case.get("revisions") or []) + 1
        if stored_inv:
            repo.save_document(cid, f"invoice_prev{n}", stored_inv[0], stored_inv[1])
    else:
        inv_name, inv_bytes = stored_inv if stored_inv else ("invoice.pdf", b"")
        if stored_inv:
            inv_name, inv_bytes = stored_inv[0], stored_inv[1]
    extra = [chk("security.vendor_message", "Vendor message scan", "security", "REVIEW" if hit else "PASS",
                 (f"The vendor message contains instruction-like text ('{hit}'). It was treated as data only; "
                  "a person must review." if hit else "Vendor message contains no instruction-like text."),
                 [{"doc": "vendor_message", "field": "message", "value": hit, "source": None}] if hit else [],
                 "critical")] if message else []

    p = await _pipeline(cid, inv_bytes, inv_name, stored_wo[1] if stored_wo else None,
                        stored_wo[0] if stored_wo else None, False, extra)
    new, tr = p["case"], p["tr"]
    decision = p["decision"]
    if decision["route"] == "straight_through":  # a vendor-corrected invoice always gets a human
        decision = {"route": "human_review", "auto_submit": False,
                    "reasons": ["Re-validated after a vendor reply; a vendor-supplied correction is never paid "
                                "straight through and needs human approval."]}
        new["decision"] = decision
    tr.add("vendor_reply", "vendor.reply", "ok", f"Vendor replied{' with a corrected invoice' if corrected_invoice else ''}; "
           "re-validated the same case.")
    # carry over case history, replace everything derived from the documents
    for k in ("created_at", "overrides", "prepared_by", "revisions", "rule_version"):
        new[k] = case.get(k, new.get(k))
    new["trace"] = (case.get("trace") or []) + tr.rows
    new["vendor_reply"] = {**(case.get("vendor_reply") or {}), "status": "received"}
    if corrected_invoice:
        repo.save_document(cid, "invoice", inv_name, inv_bytes)
        repo.register_file_hash(new["file_sha256"]["invoice"], cid, "invoice")
    _act(new, p["wo"], p["inv"], decision, p["cls"], p["checks"], p["location"], tr,
         base_url or (case.get("vendor_reply") or {}).get("url", "").split("/vendor-reply")[0] or None,
         dedup_scope=f"{cid}:reply:{len(case.get('revisions') or []) + 1}")
    new["trace"] = (case.get("trace") or []) + tr.rows
    new["revisions"] = list(case.get("revisions") or []) + [{
        "ts": _ts(), "source": "vendor", "message": message, "previous_classification": prev_class,
        "new_classification": new["classification"], "previous_status": prev_status, "new_status": new["status"],
        "corrected_invoice": bool(corrected_invoice), "message_flagged": bool(hit)}]
    if new["status"] != "exception":  # no new link is issued once a person owns the case
        new["vendor_reply"]["status"] = "received"
    _audit_pipeline(new, p, actor)
    _audit(cid, "agent", "revalidated", {"previous_classification": prev_class, "new_classification":
           new["classification"], "previous_status": prev_status, "new_status": new["status"],
           "route": decision["route"]})
    repo.save_case(new)
    audit_log.log("invoice", f"{cid} vendor reply: {prev_class} -> {new['classification']} / {new['status']}", actor, "warning")
    view = vendor_reply_view(token)
    view["issues"] = _public_issues(new)
    return {**view, "status": "received", "result": "accepted_for_approval" if new["status"] == "pending_approval"
            else "issues_remain", "classification": new["classification"], "new_reply_link": new["vendor_reply"]["url"]
            if new["status"] == "exception" else None}


# ------------------------------------------------------------------ batch over the organiser samples
def _expected() -> dict[str, dict]:
    if not FIXTURE.exists():
        return {}
    return {p["wo"]: p for p in json.loads(FIXTURE.read_text())["pairs"]}


def compute_metrics(rows: list[dict]) -> dict:
    labelled = [r for r in rows if r.get("expected")]
    confusion = {c: {p: 0 for p in CLASSES} for c in CLASSES}
    for r in labelled:
        confusion[r["expected"]][r["classification"]] += 1
    n = len(labelled)
    by_class = {}
    for c in CLASSES:
        tp = confusion[c][c]
        pred = sum(confusion[e][c] for e in CLASSES)
        act = sum(confusion[c].values())
        by_class[c] = {"precision": round(tp / pred, 3) if pred else None,
                       "recall": round(tp / act, 3) if act else None, "support": act}
    return {"accuracy": round(sum(r["match"] for r in labelled) / n, 3) if n else None, "total": len(rows),
            "confusion": confusion, "by_class": by_class,
            "stp_rate": round(sum(r["route"] == "straight_through" for r in rows) / len(rows), 3) if rows else 0.0,
            "false_positive_authorised": sum(1 for r in labelled if r["classification"] == "Authorised"
                                             and r["expected"] != "Authorised")}


async def run_batch(use_ai: bool = False, actor: str = "batch", wos: Optional[list[str]] = None) -> dict:
    expected = _expected()
    rows, outcome_rows, cases = [], [], []
    for s in list_samples():
        if not (s["has_invoice"] and s["has_work_order"]) or (wos and s["wo"] not in wos):
            continue
        inv_name, inv_b, wo_name, wo_b = sample_pair(s["wo"])
        # A sample already on file (same invoice bytes) is reused, not filed again as a duplicate case.
        same = repo.find_hash_duplicates(repo.sha256_hex(inv_b))
        case = (repo.get_case(same[0]) if same else None) or await process_case(
            inv_b, inv_name, wo_b, wo_name, use_ai=use_ai, actor=actor)
        cases.append(case)
        exp = (expected.get(s["wo"]) or {}).get("expected")
        rows.append({"wo": s["wo"], "classification": case["classification"], "expected": exp,
                     "match": case["classification"] == exp if exp else None, "route": case["decision"]["route"],
                     "confidence": case["confidence"], "case_id": case["id"]})
        outcome_rows.append({"wo": s["wo"],
                             "description": val(case["work_order"]["fields"].get("description")) or "",
                             "completion_notes": val(case["invoice"]["fields"].get("completion_notes")) or "",
                             "classification": case["classification"], "rationale": case["rationale"],
                             "payment_request": case.get("payment_request")})
    buf = io.BytesIO()
    write_outcome_xlsx(outcome_rows, buf)
    return {"rows": rows, "metrics": compute_metrics(rows), "xlsx": buf.getvalue(), "cases": cases}


def outcome_rows_from_cases() -> list[dict]:
    """One outcome row per work order from the cases on file (latest case wins), oldest work order first.
    Works with any number of processed invoices, from one upward. A case still waiting for a person to approve
    the payment is left out until it is approved."""
    latest: dict[str, dict] = {}
    held: set[str] = set()
    for case in repo.list_cases():  # newest first
        wf, inf = (case.get("work_order") or {}).get("fields") or {}, (case.get("invoice") or {}).get("fields") or {}
        wo = val(wf.get("wo_number")) or val(inf.get("wo_reference")) or case["id"]
        if wo in latest or wo in held:
            continue
        if case.get("status") == "pending_approval":  # Authorised but a person has not approved it yet
            held.add(wo)
            continue
        latest[wo] = {"wo": wo, "description": val(wf.get("description")) or "",
                      "completion_notes": val(inf.get("completion_notes")) or "",
                      "classification": case.get("classification") or "", "rationale": case.get("rationale") or "",
                      "payment_request": case.get("payment_request")}
    return [latest[k] for k in sorted(latest)]


def outcome_xlsx_from_cases() -> bytes:
    """Header-only when nothing has been processed yet."""
    rows = outcome_rows_from_cases()
    buf = io.BytesIO()
    write_outcome_xlsx(rows, buf)
    return buf.getvalue()


def dashboard() -> dict:
    cases = repo.list_cases()
    by_status: dict[str, int] = {}
    by_class: dict[str, int] = {}
    decision_rows = []
    override_rows = []
    overruled_checks: dict[str, dict[str, Any]] = {}
    recommendations = {"followed": 0, "total": 0}
    drafts = {"sent": 0, "edited": 0}
    for c in cases:
        by_status[c["status"]] = by_status.get(c["status"], 0) + 1
        by_class[c["classification"]] = by_class.get(c["classification"], 0) + 1
        overrides = c.get("overrides") or []
        decisions = [o for o in overrides if o.get("action") in ("approve", "reject", "override")]
        if decisions:
            decision_rows.append((c, decisions))
            if c.get("investigation"):
                recommendations["total"] += 1
                last = decisions[-1]
                recommendation = c["investigation"].get("recommendation")
                # review_agent.ACTIONS: "approve" is followed when the person approves (or overrides to
                # Authorised); every other action (short_pay, request_correction, hold_duplicate, reject, ...)
                # means "do not pay as billed", so it is followed when the person does not approve.
                paid = last.get("action") == "approve" or (last.get("action") == "override" and last.get("to") == "Authorised")
                followed = paid if recommendation == "approve" else not paid
                recommendations["followed"] += int(followed)
        history = c.get("sent_drafts") or []
        drafts["sent"] += len(history)
        drafts["edited"] += sum(bool(d.get("edited")) for d in history)

        failed_checks = [check for check in c.get("checks", []) if check.get("status") != "PASS"]
        failed_ids = [check.get("id", "") for check in failed_checks if check.get("id")]
        for item in overrides:
            if item.get("action") != "override":
                continue
            override_rows.append({
                "case_id": c["id"], "ts": item.get("ts", ""), "actor": item.get("actor", ""),
                "from": item.get("from", ""), "to": item.get("to", ""), "note": item.get("note", ""),
                "failed_checks": failed_ids,
            })
            if item.get("to") == "Authorised":
                for check in failed_checks:
                    check_id = check.get("id")
                    if check_id:
                        row = overruled_checks.setdefault(
                            check_id, {"id": check_id, "name": check.get("name", check_id), "count": 0})
                        row["count"] += 1

    stp = sum(1 for c in cases if (c.get("decision") or {}).get("route") == "straight_through")
    override_rows.sort(key=lambda row: (row["ts"], row["case_id"]), reverse=True)
    most_overruled = sorted(overruled_checks.values(), key=lambda row: (-row["count"], row["id"]))[:5]
    decided = len(decision_rows)
    agreed = sum(not any(o.get("action") == "override" and o.get("from") != o.get("to")
                         for o in decisions) for _, decisions in decision_rows)
    return {"total": len(cases), "by_status": by_status, "by_classification": by_class,
            "stp_rate": round(stp / len(cases), 3) if cases else 0.0,
            "exception_queue": sum(1 for c in cases if c["status"] in ("exception", "pending_approval")),
            "avg_confidence": round(sum(c.get("confidence") or 0 for c in cases) / len(cases), 3) if cases else 0.0,
            "hours_saved_estimate": round(stp * 5 / 60, 2),
            "learning": {
                "decided": decided, "agreed": agreed,
                "agreement_rate": agreed / decided if decided else 0.0,
                "overrides": override_rows[:20], "most_overruled_checks": most_overruled,
                "recommendations": recommendations, "drafts": drafts,
            }}
