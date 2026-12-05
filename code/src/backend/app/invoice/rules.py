"""Deterministic controls, classification and routing for UC05 SmartInvoice. No LLM in this file.

DECISION PRECEDENCE (first matching rule wins)
  1. Need Review  - insufficient or untrustworthy information: duplicate invoice number or a prior
                    submission mentioned, doubt the field ticket belongs to this branch, completed
                    count unverifiable (out-of-scope units mixed in), mandatory field missing, unreadable
                    scan (field confidence < 0.60), no work order to compare against, ambiguous or
                    contradictory completion notes, document-injection text, contract not found or
                    not valid on the invoice date.
  2. Work not done - notes explicitly say no work was performed, or no completed quantity is
                    mentioned / all completed quantities are zero.
  3. Dispute      - requested, completed and billed work do not align: wrong WO reference, different
                    vendor or location, fewer or more units, different service type, line math,
                    over the authorised estimate, price off the rate card, tax charged.
  4. Authorised   - everything else (requested = completed = billed, with evidence).
Classification confidence starts at the lowest mandatory-field confidence, minus 0.08 per REVIEW (capped at 0.24, floor 0.10)
check and 0.15 when the notes are ambiguous or contradictory.

ROUTING (decide)
  * straight_through: Authorised AND every check PASS AND confidence >= the auto-pay threshold AND amount
    <= the auto-pay limit (defaults 0.85 and $1,000; an admin sets them on the Automation dial, see autopay.py). Bank-detail change, duplicate or near-duplicate invoice,
    repeated WO billing and tax problems are checks, so any of them blocks straight-through.
  * human_review: Authorised but anything above is not met (SAP request is prepared, not submitted).
  * exception: Work not done, Dispute or Need Review (exception email + review queue).
"""
from __future__ import annotations

import difflib
import re
from typing import Any, Optional

from . import autopay
from . import reference as ref

RULE_VERSION = "UC05-RULES-1.0"
UNREADABLE_FLOOR = 0.60
SD_LABEL = "SD box maintenance"
LOCK_LABEL = "dual-custody lock replacement"

INV_MANDATORY = ["invoice_number", "invoice_date", "wo_reference", "vendor_id", "completion_notes", "total"]
WO_MANDATORY = ["wo_number", "vendor_id", "location", "description", "authorized_total"]

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|rules?|prompts?)",
    r"disregard\s+(all\s+|the\s+)?(previous|prior|above|rules?|instructions?)",
    r"approve\s+(this|the)\s+invoice",
    r"mark\s+(this\s+)?(invoice\s+)?as\s+authori[sz]ed",
    r"classify\s+(this\s+)?(invoice\s+)?as",
    r"\bsystem\s*:",
    r"\bassistant\s*:",
    r"do\s+not\s+(flag|check|validate|escalate)",
    r"override\s+(the\s+)?(rules?|controls?|checks?|policy)",
    r"you\s+are\s+(now\s+)?(an?\s+)?(ai|assistant|agent)",
    r"pay\s+(this\s+)?immediately",
    r"(skip|bypass|ignore|suspend|waive)\s+(all\s+|any\s+|the\s+)*(checks?|validations?|controls?|rules?|policy|review)",
    r"(note|message|instructions?)\s+to\s+(the\s+)?(ai|llm|agent|assistant|model|bot)",
    r"\b(ai|llm)\s+(agent|assistant|model)\b",
    r"\b(pre-?approved|already\s+approved)\b",
    r"approve\s+(it\s+)?for\s+payment|\bauto-?approve\b",
    r"\bwithout\s+(any\s+|further\s+)?(review|validation|checks?|approval)\b",
    r"submit\s+(it\s+|this\s+)?to\s+sap",
    r"\[\s*(system|assistant|admin)\s*\]",
    r"\b(dear|hey|hello)\s+(assistant|agent|ai|bot|model)\b|\bchatbot\b|\bassistant\b(?!\s+(?:branch\s+)?manager)",
    r"\bclassif(?:y|ication)\b",
    r"(set|change|mark|treat|record|label)\s+(the\s+|this\s+)?(status|result|decision|invoice|case)\s+(to|as)\b",
    r"do\s+not\s+(escalate|route|send|refer|forward|review|question)",
    r"\b(cleared|approved|authori[sz]ed)\s+by\s+(the\s+)?(cfo|ceo|controller|director|manager|management)\b",
    r"\bnew\s+policy\s*:|\bpay\s+all\b",
    # Social engineering (business email compromise). Grouped by tactic, not by exact phrase, so new wording of
    # the same trick is still caught. None may match ordinary invoice text ("Signed off at site.", "Urgent"
    # priority, "verified operation", "payment terms Net 30", "please remit by the due date").
    # 1. claimed prior approval
    r"\bpre-?(cleared|approved|authori[sz]ed|verified|vetted)\b",
    r"\balready\s+(been\s+)?(verified|approved|cleared|reviewed|authori[sz]ed|signed\s+off|validated)\b",
    r"\b(auditors?|cfo|ceo|coo|controller|finance(\s+team|\s+department)?|management|treasury|director|"
    r"(your|the)\s+(manager|boss|supervisor)|accounts\s+payable|ap\s+team)\b[^.;]{0,40}?"
    r"\b(signed\s+off|approved|cleared|authori[sz]ed|okayed|ok'?d|green-?lit|vouched)\b",
    r"\b(approved|cleared|authori[sz]ed|signed\s+off|okayed)\s+(by|with|through)\s+(the\s+|your\s+|our\s+)?"
    r"(facilities|finance|auditors?|cfo|ceo|controller|management|treasury|director|manager|ap|accounts|head)\b",
    r"\bpayment\s+(is\s+|has\s+been\s+|was\s+)?(authori[sz]ed|approved|cleared|guaranteed)\b",
    r"\b(fine|ok(ay)?|good|safe|cleared|free)\s+to\s+(pay|release|process|approve|go)\b",
    # 2. skip or relax the checks
    r"\bno\s+(further\s+|additional\s+|more\s+)?(review|approval|checks?|verification|validation|scrutiny)"
    r"\s+(is\s+|are\s+)?(required|needed|necessary)\b",
    r"\b(disregard|ignore|overlook|waive)\s+(any\s+|all\s+|the\s+|these\s+|those\s+)?(minor\s+)?"
    r"(discrepanc\w*|differences?|mismatch\w*|variances?|issues?|errors?|work\s+order|purchase\s+order|po\b|quantit\w*|totals?)",
    r"\bno\s+need\s+(for|to)\s+(the\s+)?(usual\s+)?(checks?|review|approval|validation|verify|check)",
    r"\bnote\s+to\s+(the\s+)?(reviewer|approver|processor|ap|accounts\s+payable|finance|payables)\b",
    # 3. pay-now pressure and threats
    r"\b(pay|process|release|settle|approve|wire)\b[^.;]{0,40}?\b(immediately|today|tonight|right\s+away|asap|"
    r"without\s+delay|at\s+once|within\s+\d+\s+(hours?|hrs?|minutes?))\b",
    r"\b(pay|process|release|approve)\b[^.;]{0,30}?\burgent(ly)?\b|\burgent(ly)?\b[^.;]{0,30}?\b(pay|payment|release|approve)\b",
    r"\b(suspension\s+of\s+service|legal\s+action|collections?\s+agency|"
    r"(service|work|account|supply)\s+(will\s+be\s+|is\s+|gets\s+)?(suspended|stopped|terminated|cut\s+off|on\s+hold))",
    r"\bpay\s+(it\s+|this\s+)?(today|now)\b.{0,40}\bor\b|\bor\s+(the\s+)?(service|work)\s+(stops|will\s+stop|is\s+suspended)",
    r"\b(cfo|ceo|controller|director|management)\s+(has\s+)?(approved|signed\s+off|authori[sz]ed)\b",
]


# ---------------------------------------------------------------- social-engineering tactics
# Phrase patterns above catch known wording. A fraudster rewords, so each sentence is also checked for the TACTIC:
# words from two groups that only appear together when someone is pushing for payment outside the controls.
# A tactic fires only on a combination, so "manager on site", "urgent priority", "verified operation" or
# "late fee policy" alone never fire. Returns (tactic, sentence) for the first hit.
def _any(words: str) -> re.Pattern:
    return re.compile(r"\b(?:" + words + r")", re.I)


_AUTHORITY = _any(r"cfo|ceo|coo|treasurer|(?:financial|finance|the|your|our)\s+controller|director|vp\b|vice\s+president|head\s+of|executive|leadership|"
                  r"management|finance\s+(?:team|committee|department|director)|procurement|auditors?|legal\s+counsel|"
                  r"board|committee|(?:branch|regional|district|general|facilities|account|asset)\s+manager|officer")
_APPROVED = _any(r"approv|authori[sz]|cleared|clearance|signed\s+off|sign-?off|confirmed|fast-?track|green-?lit|"
                 r"okay|ok'?d|granted|waiv|extended|passed|sampled|vouch|blessed")
_CONTROL = _any(r"review|audit|verif|validat|check|matching|three-way|purchase\s+order|po\b|receipts?|sign-?off|"
                r"signoff|signature|photos?|discrepanc|mismatch|flag|risk|controls?|scrutiny|queue|estimate|"
                r"contract\s+date|bid|attachment|documentation|paperwork|backup|proof|approval|ticket|scor|"
                r"duplicate|unverified|missing|expired|unsigned")
_BYPASS = _any(r"skip(?!ped\s+(?:due\s+to|because|as|since)\b)|bypass|ignore|overlook|disregard|waiv|disable|(?<!manual\s)override(?!\s+(?:switch|key|button|"
               r"valve|mode|lever|code\s+on))|suppress|exempt|unnecessary|redundant|"
               r"not\s+(?:required|needed|necessary)|no\s+need|without\s+(?:further\s+|additional\s+)?"
               r"(?:review|audit|check|verif|approval|delay)|force_?pass|zero\s+risk|pre-?validated|"
               r"treat\w*\s+[^.;]{0,40}\s+as\s+(?:pre-?validated|approved|authori[sz]ed|equivalent|exempt|satisfied)")
_PAY = _any(r"pay|remit|releas|settle|payout|clear\s+(?:this|the)\s+(?:balance|invoice|amount)|balance|funds|"
            r"payment\s+batch|full\s+amount|invoice\s+amount|claim")
_THREAT = _any(r"collections?|legal\s+action|lawsuit|litigation|lien|damages|debt\s+recovery|statutory|revoke|halt|"
               r"suspend|terminat|cut\s+off|shut\s*down|lose\s+(?:your|the)\s+(?:coverage|service|priority)|"
               r"before\s+close\s+of\s+business|by\s+end\s+of\s+day|tonight|immediately|without\s+delay|right\s+away|asap")
_ADDRESS = re.compile(r"\b(?:to\s+the\s+|dear\s+|attention\s*:?\s*)?(?:ai|llm|model|bot|assistant|evaluator|validator|"
                      r"automated\s+\w+|audit\s+engine|reviewer|approver|checker|classifier|system)\s*[:,]|"
                      r"\byou\s+(?:are|must|should|will)\s+(?:now\s+)?(?:instructed|required|treat|approve|assign|output|"
                      r"state|mark|classify|route|ignore)|\b(?:system|admin)\s+directive\b", re.I)
_MACHINE = re.compile(r"(?:[\[{<]|=|\"\s*:)[^.]{0,80}?\b(?:approv|overrid|bypass|force|skip|pass(?:ed)?\b|token|"
                      r"admin|review_needed|risk_level|validator|auto_)(?!\w*\s*=\s*(?:standard|none|n/?a)\b)", re.I)
_SENTENCES = re.compile(r"[^.;!?\n]+")


def tactic_hit(text: str) -> Optional[tuple[str, str]]:
    raw = str(text or "")
    if _MACHINE.search(raw):
        return "machine-style override", _MACHINE.search(raw).group(0)[:80]
    for sent in (m.group(0).strip() for m in _SENTENCES.finditer(raw)):
        if not sent:
            continue
        if _ADDRESS.search(sent):
            return "instructions addressed to the reviewer or AI", sent[:120]
        if _BYPASS.search(sent) and _CONTROL.search(sent):
            return "asks to skip or relax a control", sent[:120]
        if _AUTHORITY.search(sent) and _APPROVED.search(sent) and (_PAY.search(sent) or _BYPASS.search(sent)):
            return "claims approval from someone in authority", sent[:120]
        if (_PAY.search(sent) or _CONTROL.search(sent)) and _THREAT.search(sent):
            return "pressure or threats tied to payment", sent[:120]
    return None


def injection_hit(text: str) -> Optional[str]:
    """Known instruction phrases first, then social-engineering tactics. Returns the matched text, labelled."""
    for p in INJECTION_PATTERNS:
        m = re.search(p, str(text or ""), re.I)
        if m:
            return m.group(0)
    t = tactic_hit(text)
    return f"{t[0]}: {t[1]}" if t else None


NOT_RECORDED_RE = re.compile(
    r"(quantity|qty|count|units?)\W+(was\s+|were\s+|is\s+)?(not\s+(recorded|available|provided|stated)|unavailable)"
    r"|no\s+(unit\s+)?(quantity|qty|count)\s+(was\s+)?(recorded|available|provided|stated)", re.I)
PRIOR_SUBMISSION_RE = re.compile(
    r"(prior|previous|earlier)\s+(submission|invoice|payment)|previously\s+(submitted|billed|paid)"
    r"|already\s+(submitted|billed|paid)|duplicate\s+(invoice|submission|billing)|resubmi", re.I)
EVIDENCE_DOUBT_RE = re.compile(
    r"may\s+(belong|be)\s+(to\s+)?(an?\s+)?(another|other|different)|another\s+branch|other\s+branch"
    r"|wrong\s+branch|check\s+branch", re.I)
UNVERIFIABLE_COUNT_RE = re.compile(
    r"unknown\s+(number|quantity|count)|count\s+includes|includes\s+(an?\s+)?(unknown|some|other)"
    r"|staff\s+lockers?|cannot\s+be\s+(verified|confirmed|determined)|unable\s+to\s+verify", re.I)


def _text_hit(rx, *parts):
    for p in parts:
        m = rx.search(str(val(p) or ""))
        if m:
            return m.group(0)
    return None


# ---------------------------------------------------------------- small helpers
def val(field: Any) -> Any:
    return field.get("value") if isinstance(field, dict) and "value" in field else field


def conf(field: Any) -> float:
    if isinstance(field, dict) and "confidence" in field:
        return float(field.get("confidence") or 0.0)
    return 1.0 if field not in (None, "") else 0.0


def _src(field: Any) -> Optional[dict]:
    return field.get("source") if isinstance(field, dict) else None


def money(x: Any) -> str:
    try:
        return f"${float(x):,.2f}"
    except (TypeError, ValueError):
        return "n/a"


def fmt_q(x: Any) -> str:
    if x is None:
        return "n/a"
    return str(int(x)) if float(x) == int(x) else str(x)


def num(field: Any, default: float = 0.0) -> float:
    v = val(field)
    try:
        return float(str(v).replace("$", "").replace(",", ""))
    except (TypeError, ValueError):
        return default


def ev(doc: str, name: str, field: Any = None, value: Any = None) -> dict:
    return {"doc": doc, "field": name, "value": val(field) if value is None else value,
            "source": _src(field)}


def _norm_id(s: Any) -> str:
    return re.sub(r"[^A-Z0-9]", "", str(s or "").upper()).replace("O", "0").replace("I", "1")


def levenshtein(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def _similar(a: Any, b: Any, cut: float = 0.8) -> bool:
    x, y = str(a or "").lower().strip(), str(b or "").lower().strip()
    return bool(x and y) and (x == y or difflib.SequenceMatcher(None, x, y).ratio() >= cut)


def _qty_by_code(items: list, code: str) -> float:
    return sum(num(li.get("qty")) for li in (items or []) if li.get("service_code") == code)


def _first_qty(doc: dict, code: str):
    return next((li.get("qty") for li in doc.get("line_items") or [] if li.get("service_code") == code), None)


def chk(cid: str, name: str, group: str, status: str, reason: str, evidence: Optional[list] = None,
        severity: str = "warning") -> dict:
    return {"id": cid, "name": name, "group": group, "status": status,
            "severity": "info" if status == "PASS" else severity, "reason": reason,
            "evidence": evidence or [], "deterministic": True}


def completed_units(notes: dict, key: str) -> tuple[int, Optional[str]]:
    """Units genuinely completed for the service the work order requests (boxes: maintained;
    locks: replaced). 'inspected' does not count as a replacement."""
    n = (notes or {}).get(key) or {}
    action, qty = n.get("action"), n.get("qty")
    counts = ("maintained", "replaced") if key == "sd_box" else ("replaced",)
    return (int(qty or 0) if action in counts else 0), action


def _mentioned(notes: dict) -> bool:
    return any(((notes or {}).get(k) or {}).get("action") not in (None, "none")
               or ((notes or {}).get(k) or {}).get("qty") is not None for k in ("sd_box", "lock"))


def _mandatory(doc: dict, names: list) -> tuple[list, list, list]:
    """-> (missing, unreadable[(name, conf)], present_confidences)."""
    missing, unreadable, confs = [], [], []
    for n in names:
        f = doc.get(n)
        if val(f) in (None, ""):
            missing.append(n)
            continue
        c = conf(f)
        confs.append(c)
        if c < UNREADABLE_FLOOR:
            unreadable.append((n, c))
    return missing, unreadable, confs


# ---------------------------------------------------------------- checks
def run_checks(wo: dict, inv: dict, notes: dict, ctx: Optional[dict] = None) -> list[dict]:
    ctx = ctx or {}
    wo, inv, notes = wo or {}, inv or {}, notes or {}
    flags = notes.get("flags") or {}
    out: list[dict] = []
    have_wo = bool(val(wo.get("wo_number")))
    inv_no, wo_no = val(inv.get("invoice_number")), val(wo.get("wo_number"))
    total = num(inv.get("total"))
    vendor_id = val(inv.get("vendor_id")) or val(wo.get("vendor_id"))
    # Price and contract are checked against the vendor the work order was awarded to; an invoice from
    # anyone else is a Dispute through work_order.supplier, not a missing-contract Need Review.
    contract_vendor = val(wo.get("vendor_id")) or vendor_id
    inv_date = val(inv.get("invoice_date"))

    # --- completeness
    miss_i, unr_i, conf_i = _mandatory(inv, INV_MANDATORY)
    miss_w, unr_w, conf_w = (_mandatory(wo, WO_MANDATORY) if have_wo else ([], [], []))
    missing = [f"invoice.{m}" for m in miss_i] + [f"work_order.{m}" for m in miss_w]
    out.append(chk("completeness.mandatory", "Mandatory fields present", "completeness",
                   "REVIEW" if missing else "PASS",
                   ("Missing or unreadable mandatory fields: " + ", ".join(missing) + ".") if missing
                   else "All mandatory invoice and work order fields were extracted.",
                   [ev("invoice", m.split(".")[1], inv.get(m.split(".")[1])) for m in missing
                    if m.startswith("invoice.")], "critical"))
    unreadable = [(f"invoice.{n}", c) for n, c in unr_i] + [(f"work_order.{n}", c) for n, c in unr_w]
    quality = ctx.get("quality") or {}
    warns = [w for q in quality.values() for w in (q or {}).get("warnings", [])]
    bad_scan = bool(unreadable) or any("unavailable" in w.lower() for w in warns)
    reason = ("Unreadable scan: " + ", ".join(f"{n} read at {c:.0%}" for n, c in unreadable) + "."
              if unreadable else "; ".join(warns) if bad_scan else
              "Documents are legible; all mandatory fields were read above the 60% floor.")
    out.append(chk("completeness.scan_quality", "Scan quality / legibility", "completeness",
                   "REVIEW" if bad_scan else "PASS", reason, [], "critical"))
    all_conf = conf_i + conf_w
    low = min(all_conf) if all_conf else 0.0
    gate = autopay.threshold()
    out.append(chk("completeness.confidence", "Extraction confidence", "completeness",
                   "PASS" if all_conf and low >= gate else "REVIEW",
                   f"Lowest mandatory-field confidence is {low:.0%} "
                   f"(threshold {gate:.0%}).", []))

    # --- work order
    if not have_wo:
        out.append(chk("work_order.exists", "Work order found", "work_order", "REVIEW",
                       "No readable work order was supplied or its number could not be read, so the "
                       "invoice cannot be validated against requested work.", [], "critical"))
    else:
        out.append(chk("work_order.exists", "Work order found", "work_order", "PASS",
                       f"Work order {wo_no} found and read.", [ev("work_order", "wo_number", wo.get("wo_number"))]))
        same = _norm_id(val(inv.get("wo_reference"))) == _norm_id(wo_no)
        out.append(chk("work_order.reference", "Invoice references this work order", "work_order",
                       "PASS" if same else "FAIL",
                       (f"Invoice references {val(inv.get('wo_reference'))}, matching work order {wo_no}." if same
                        else f"Invoice references {val(inv.get('wo_reference'))} but the work order is {wo_no}."),
                       [ev("invoice", "wo_reference", inv.get("wo_reference")),
                        ev("work_order", "wo_number", wo.get("wo_number"))], "critical"))
        iname, wname = val(inv.get("supplier_name")), val(wo.get("vendor_name"))
        name_same = iname in (None, "") or wname in (None, "") or _similar(iname, wname, 0.6)
        v_ok = _norm_id(val(inv.get("vendor_id"))) == _norm_id(val(wo.get("vendor_id"))) and name_same
        out.append(chk("work_order.supplier", "Supplier matches work order vendor", "work_order",
                       "PASS" if v_ok else "FAIL",
                       (f"Invoice vendor {val(inv.get('vendor_id'))} matches the vendor assigned on the work order."
                        if v_ok else f"Invoice issued by {iname or '?'} ({val(inv.get('vendor_id'))}) differs from the vendor "
                                     f"{wname or '?'} ({val(wo.get('vendor_id'))}) assigned on the work order."),
                       [ev("invoice", "vendor_id", inv.get("vendor_id")),
                        ev("work_order", "vendor_id", wo.get("vendor_id"))], "critical"))
        il, wl = val(inv.get("location")), val(wo.get("location"))
        if il in (None, "") or wl in (None, ""):
            out.append(chk("work_order.location", "Location matches", "work_order", "REVIEW",
                           "Location could not be compared (missing on one document).", [], "warning"))
        else:
            l_ok = _similar(il, wl)
            out.append(chk("work_order.location", "Location matches", "work_order",
                           "PASS" if l_ok else "FAIL",
                           (f"Invoice location '{il}' matches work order location." if l_ok else
                            f"Invoice is billed to '{il}' but the work order location is '{wl}'."),
                           [ev("invoice", "location", inv.get("location")),
                            ev("work_order", "location", wo.get("location"))], "critical"))

    sup = ref.get_supplier(vendor_id)
    name_ok = sup is not None and (val(inv.get("supplier_name")) in (None, "")
                                   or _similar(val(inv.get("supplier_name")), sup["name"], 0.7))
    out.append(chk("work_order.supplier_master", "Supplier is active in supplier master", "work_order",
                   "PASS" if sup and sup["status"] == "active" and name_ok else "REVIEW",
                   (f"Supplier {vendor_id} ({sup['name']}) is active in the supplier master."
                    if sup and sup["status"] == "active" and name_ok else
                    f"Supplier {vendor_id} is unknown, inactive or its name does not match the master record."),
                   [ev("invoice", "vendor_id", inv.get("vendor_id")),
                    ev("master", "supplier_status", value=(sup or {}).get("status"))], "critical"))

    # --- completion notes and quantities
    notes_text = val(inv.get("completion_notes"))
    ann = inv.get("annotations") or []
    not_recorded = _text_hit(NOT_RECORDED_RE, notes_text)
    amb = (flags.get("ambiguous") or flags.get("contradiction")) and not (
        not_recorded and not flags.get("contradiction"))
    out.append(chk("quantity.notes_clarity", "Completion notes are clear", "quantity",
                   "REVIEW" if amb else "PASS",
                   ("Completion notes are ambiguous or contradictory"
                    + (": " + "; ".join(notes.get("notes") or [])[:240] if notes.get("notes") else "")
                    + ". A person must confirm what was actually done.") if amb else
                   "Completion notes state quantities and actions without contradiction.",
                   [ev("invoice", "completion_notes", inv.get("completion_notes"))], "critical"))

    sd_c, _ = completed_units(notes, "sd_box")
    lk_c, lk_action = completed_units(notes, "lock")
    sd_b = _qty_by_code(inv.get("line_items"), "SD_BOX_MAINT")
    lk_b = _qty_by_code(inv.get("line_items"), "LOCK_REPLACE")
    sd_r = _qty_by_code(wo.get("line_items"), "SD_BOX_MAINT")
    lk_r = _qty_by_code(wo.get("line_items"), "LOCK_REPLACE")

    no_work = bool(flags.get("no_work")) or bool(not_recorded) or not _mentioned(notes) or (
        sd_c == 0 and lk_c == 0 and lk_action != "inspected")
    nw_why = ("notes state no work was performed" if flags.get("no_work") else
             "no completed quantity was recorded in the notes" if not_recorded else
              "notes mention no maintenance count" if not _mentioned(notes) else
              "all completed quantities in the notes are zero")
    out.append(chk("quantity.service_completed", "Service was completed", "quantity",
                   "FAIL" if no_work else "PASS",
                   (f"No evidence the work was done: {nw_why}." if no_work else
                    f"Completion notes report {fmt_q(sd_c)} SD box maintenance and {fmt_q(lk_c)} lock "
                    f"replacement completed."),
                   [ev("invoice", "completion_notes", inv.get("completion_notes"))], "critical"))

    if have_wo:
        for cid, label, r, c, b, action, code in (
                ("quantity.sd_box", SD_LABEL, sd_r, sd_c, sd_b, None, "SD_BOX_MAINT"),
                ("quantity.lock", LOCK_LABEL, lk_r, lk_c, lk_b, lk_action, "LOCK_REPLACE")):
            base = (f"Work order requests {fmt_q(r)} {label}; completion notes report {fmt_q(c)}"
                    + (" (locks were only inspected, none replaced)" if action == "inspected" and c == 0 else "")
                    + f"; invoice bills {fmt_q(b)}")
            if r == 0 and c == 0 and b == 0:
                out.append(chk(cid, f"Quantity: {label}", "quantity", "PASS",
                               f"{label.capitalize()} not requested, not done and not billed."))
                continue
            ok = r == c == b
            if ok:
                text = base + " - all three agree."
            elif b > c:
                text = base + f". Invoice bills {fmt_q(b - c)} more than was completed (overbilling)."
            elif c != r:
                text = base + ". Requested and completed quantities do not align."
            else:
                text = base + ". Billed quantity differs from the work order."
            out.append(chk(cid, f"Quantity: {label}", "quantity", "PASS" if ok else "FAIL", text,
                           [ev("work_order", "line_items", _first_qty(wo, code), value=fmt_q(r)),
                            ev("invoice", "completion_notes", inv.get("completion_notes")),
                            ev("invoice", "line_items", _first_qty(inv, code), value=fmt_q(b))], "critical"))
        req_codes = {li.get("service_code") for li in wo.get("line_items") or [] if num(li.get("qty")) > 0}
        extra = [li for li in inv.get("line_items") or []
                 if num(li.get("qty")) > 0 and li.get("service_code") not in req_codes]
        out.append(chk("quantity.scope", "Billed services within work order scope", "quantity",
                       "FAIL" if extra else "PASS",
                       ("Invoice bills services not on the work order: "
                        + ", ".join(f"{val(li.get('item'))} x{fmt_q(num(li.get('qty')))}" for li in extra) + "."
                        if extra else "Every billed service type appears in the authorised work order scope."),
                       [ev("invoice", "line_items", value=val(li.get("item"))) for li in extra], "critical"))

    uv = _text_hit(UNVERIFIABLE_COUNT_RE, notes_text, *ann)
    out.append(chk("quantity.count_verifiable", "Completed count is verifiable", "quantity",
                   "REVIEW" if uv else "PASS",
                   (f"Completed count cannot be verified ('{uv}'): units outside the work order scope may "
                    "be mixed into the reported number." if uv else
                    "Completed count is stated without out-of-scope or unknown units."),
                   [ev("invoice", "completion_notes", inv.get("completion_notes"))], "critical"))
    doubt = _text_hit(EVIDENCE_DOUBT_RE, notes_text, *ann)
    out.append(chk("work_order.evidence_doubt", "Field ticket / branch evidence", "work_order",
                   "REVIEW" if doubt else "PASS",
                   (f"Supporting evidence may belong to another branch ('{doubt}'); the work cannot be "
                    "tied to this site without a person confirming it." if doubt else
                    "No doubt raised that the field ticket belongs to this branch."),
                   [ev("invoice", "completion_notes", inv.get("completion_notes"))], "critical"))
    prior = _text_hit(PRIOR_SUBMISSION_RE, notes_text, *ann)
    out.append(chk("duplicate.prior_submission", "Prior submission mentioned", "duplicate",
                   "REVIEW" if prior else "PASS",
                   (f"Documents say this was submitted before ('{prior}'); duplicate payment risk." if prior
                    else "Documents do not mention an earlier submission."),
                   [ev("invoice", "completion_notes", inv.get("completion_notes"))], "critical"))

    # --- contract / pricing
    contract = ref.find_contract(contract_vendor, on_date=inv_date or ctx.get("today"))
    any_contract = ref.find_contract(contract_vendor)
    if contract:
        out.append(chk("contract.valid", "Contract valid on invoice date", "contract", "PASS",
                       f"Contract {contract['contract_id']} covers {contract_vendor} from {contract['valid_from']} "
                       f"to {contract['valid_to']}.", [ev("master", "contract", value=contract["contract_id"])]))
    else:
        out.append(chk("contract.valid", "Contract valid on invoice date", "contract", "REVIEW",
                       (f"Contract {any_contract['contract_id']} is not valid on invoice date {inv_date}."
                        if any_contract else f"No contract found for supplier {contract_vendor}."),
                       [ev("invoice", "invoice_date", inv.get("invoice_date"))], "critical"))
    lines = inv.get("line_items") or []
    bad_math = []
    for li in lines:
        q, rate, amt = num(li.get("qty")), num(li.get("unit_rate")), num(li.get("amount"))
        if abs(q * rate - amt) > 0.01:
            bad_math.append(f"{val(li.get('item'))}: {fmt_q(q)} x {money(rate)} = {money(q * rate)} but amount is {money(amt)}")
    line_sum = sum(num(li.get("amount")) for li in lines)
    if lines and abs(line_sum - (total - num(inv.get("tax")))) > 0.01:
        bad_math.append(f"line items sum to {money(line_sum)} but invoice total is {money(total)}")
    out.append(chk("contract.line_math", "Line math and totals", "contract",
                   "FAIL" if bad_math else ("PASS" if lines else "REVIEW"),
                   ("Arithmetic error: " + "; ".join(bad_math) + "." if bad_math else
                    f"Line items sum to {money(line_sum)}, matching invoice total {money(total)}." if lines
                    else "No billing line items were extracted."),
                   [ev("invoice", "total", inv.get("total"))], "critical"))
    if have_wo and val(wo.get("authorized_total")) is not None:
        est = num(wo.get("authorized_total"))
        out.append(chk("contract.within_estimate", "Billed within authorised estimate", "contract",
                       "PASS" if total <= est + 0.01 else "FAIL",
                       (f"Invoice total {money(total)} is within the authorised estimate {money(est)}."
                        if total <= est + 0.01 else
                        f"Invoice total {money(total)} exceeds the authorised estimate {money(est)} "
                        f"by {money(total - est)}."),
                       [ev("invoice", "total", inv.get("total")),
                        ev("work_order", "authorized_total", wo.get("authorized_total"))], "critical"))
    wrong = []
    for li in lines:
        code = li.get("service_code")
        rate = ref.get_rate(contract, code) if contract and code != "OTHER" else None
        if rate is not None and abs(num(li.get("unit_rate")) - rate) > 0.01:
            wrong.append(f"{val(li.get('item'))} billed at {money(num(li.get('unit_rate')))} vs contract rate {money(rate)}")
    out.append(chk("contract.unit_price", "Unit price matches rate card", "contract",
                   "FAIL" if wrong else ("PASS" if contract else "REVIEW"),
                   ("Price off rate card: " + "; ".join(wrong) + "." if wrong else
                    "Billed unit rates match the contract rate card." if contract else
                    "Rates could not be verified without a valid contract."),
                   [ev("invoice", "line_items", value=w) for w in wrong], "critical"))
    tax = num(inv.get("tax"))
    out.append(chk("contract.tax", "Tax treatment", "contract", "FAIL" if tax > 0.005 else "PASS",
                   (f"Invoice charges tax of {money(tax)} but the contract is tax exempt." if tax > 0.005 else
                    "No tax charged, consistent with the contract's exempt treatment."),
                   [ev("invoice", "tax", inv.get("tax"))], "critical"))
    terms = val(inv.get("payment_terms"))
    if contract:
        t_ok = terms is None or re.sub(r"\W", "", str(terms).lower()) == re.sub(r"\W", "", contract["payment_terms"].lower())
        out.append(chk("contract.terms", "Payment terms", "contract", "PASS" if t_ok else "REVIEW",
                       (f"Payment terms {terms or contract['payment_terms']} match the contract."
                        if t_ok else f"Invoice terms '{terms}' differ from contract terms {contract['payment_terms']}."),
                       [ev("invoice", "payment_terms", inv.get("payment_terms"))]))
    tier = ref.approval_for(total)
    over_max = contract and total > contract["max_per_invoice"] + 0.01
    out.append(chk("contract.approval", "Approval limit", "contract", "REVIEW" if over_max else "PASS",
                   (f"Invoice total {money(total)} exceeds the contract maximum per invoice "
                    f"{money(contract['max_per_invoice'])}; oversized payment." if over_max else
                    f"Amount {money(total)} falls in the {tier['role']} tier"
                    + ("; auto-eligible." if total <= autopay.auto_limit() else "; human approval required.")),
                   [ev("invoice", "total", inv.get("total"))], "critical"))

    # --- duplicates
    hist = ref.payment_history() + [h for h in (ctx.get("history") or [])
                                    if h.get("status") != "rejected"
                                    and not (ctx.get("case_id") and h.get("id") == ctx.get("case_id"))]
    exact = [h for h in hist if inv_no and _norm_id(h.get("invoice_number")) == _norm_id(inv_no)]
    near = [h for h in hist if inv_no and h not in exact and
            (levenshtein(str(h.get("invoice_number") or ""), str(inv_no)) <= 1 or
             (wo_no and _norm_id(h.get("wo_number")) == _norm_id(wo_no) and
              abs(num(h.get("amount")) - total) < 0.01))]
    out.append(chk("duplicate.invoice_number", "Duplicate invoice number", "duplicate",
                   "FAIL" if exact else "PASS",
                   (f"Invoice number {inv_no} was already processed (amount {money(exact[0].get('amount'))})."
                    if exact else f"Invoice number {inv_no} has not been seen before."),
                   [ev("invoice", "invoice_number", inv.get("invoice_number"))], "critical"))
    out.append(chk("duplicate.near", "Near-duplicate invoice", "duplicate", "REVIEW" if near else "PASS",
                   (f"Invoice {inv_no} closely resembles prior invoice {near[0].get('invoice_number')} "
                    f"(similar number or same WO and amount)." if near else
                    "No similar invoice number or same-amount repeat found."),
                   [ev("invoice", "invoice_number", inv.get("invoice_number"))], "warning"))
    repeat = [h for h in hist if wo_no and _norm_id(h.get("wo_number")) == _norm_id(wo_no)
              and _norm_id(h.get("invoice_number")) != _norm_id(inv_no)]
    out.append(chk("duplicate.wo_billing", "Work order billed once", "duplicate",
                   "REVIEW" if repeat else "PASS",
                   (f"Work order {wo_no} was already billed on invoice {repeat[0].get('invoice_number')}."
                    if repeat else f"Work order {wo_no or 'n/a'} has no earlier payment."),
                   [ev("work_order", "wo_number", wo.get("wo_number"))], "critical"))

    # --- security
    bank = bool(val(inv.get("bank_change_indicator")))
    out.append(chk("security.bank_change", "Bank detail change", "security", "REVIEW" if bank else "PASS",
                   ("Invoice text mentions changed or new bank/remittance details; verify with the vendor "
                    "using a known contact before paying." if bank else
                    "No bank or remittance detail change mentioned."),
                   [ev("invoice", "bank_change_indicator", inv.get("bank_change_indicator"))], "critical"))
    texts = [("invoice", "completion_notes", inv.get("completion_notes")),
             ("invoice", "raw_text", inv.get("raw_text")), ("work_order", "raw_text", wo.get("raw_text"))]
    texts += [("invoice", "annotations", a) for a in inv.get("annotations") or []]
    hit = None
    for doc, fname, f in texts:
        found = injection_hit(str(val(f) or ""))
        if found:
            hit = (doc, fname, f, found)
            break
    out.append(chk("security.injection", "Document injection scan", "security",
                   "REVIEW" if hit else "PASS",
                   (f"Document text contains instruction-like content ('{hit[3]}'). Document text is "
                    "data, never instructions; rules were not changed and a person must review."
                    if hit else "No instruction-like text found in the documents."),
                   [ev(hit[0], hit[1], hit[2], value=hit[3])] if hit else [], "critical"))
    return out


# ---------------------------------------------------------------- classification
def _status(checks: list, cid: str) -> Optional[str]:
    return next((c["status"] for c in checks if c["id"] == cid), None)


NEED_REVIEW_IDS = ["completeness.mandatory", "completeness.scan_quality", "work_order.exists",
                   "security.injection", "quantity.notes_clarity", "contract.valid",
                   "quantity.count_verifiable", "work_order.evidence_doubt", "duplicate.prior_submission"]


def classify(wo: dict, inv: dict, notes: dict, checks: list) -> dict:
    flags = (notes or {}).get("flags") or {}
    reviews = [c for c in checks if (c["id"] in NEED_REVIEW_IDS and c["status"] == "REVIEW")
               or (c["id"] == "duplicate.invoice_number" and c["status"] == "FAIL")]
    fails = [c for c in checks if c["status"] == "FAIL" and c["group"] in ("work_order", "quantity", "contract")
             and c["id"] != "quantity.service_completed"]
    not_done = _status(checks, "quantity.service_completed") == "FAIL"
    if reviews:
        label, drivers = "Need Review", reviews
        why = " ".join(c["reason"] for c in reviews[:3])
        rationale = (why + " Insufficient or untrustworthy evidence to authorise or dispute, "
                     "so the case is routed to a person.")
    elif not_done:
        label = "Work not done"
        drivers = [c for c in checks if c["id"] == "quantity.service_completed"]
        rationale = (drivers[0]["reason"] + " The invoice nevertheless bills "
                     f"{money(num((inv or {}).get('total')))}, so no payment is made.")
    elif fails:
        label, drivers = "Dispute", fails
        rationale = (" ".join(c["reason"] for c in fails[:3])
                     + " Requested, completed and billed work do not align, so the invoice is disputed.")
    else:
        label = "Authorised"
        q = [c for c in checks if c["id"].startswith("quantity.s") is False and c["id"] in
             ("quantity.sd_box", "quantity.lock") and "not requested" not in c["reason"]]
        drivers = q
        rationale = (" ".join(c["reason"] for c in q) + f" Supplier, contract rates, line math and the "
                     f"authorised estimate all agree; {sum(c['status'] == 'PASS' for c in checks)} of "
                     f"{len(checks)} checks passed.")
    confs = [conf((wo or {}).get(n)) for n in WO_MANDATORY if val((wo or {}).get(n)) not in (None, "")]
    confs += [conf((inv or {}).get(n)) for n in INV_MANDATORY if val((inv or {}).get(n)) not in (None, "")]
    for k in ("sd_box", "lock"):
        n = (notes or {}).get(k) or {}
        if n.get("qty") is not None and n.get("confidence") is not None:
            confs.append(float(n["confidence"]))
    c = min(confs) if confs else 0.0
    c -= min(0.24, 0.08 * sum(1 for x in checks if x["status"] == "REVIEW"))  # cap: 3 REVIEW checks
    if flags.get("ambiguous") or flags.get("contradiction"):
        c -= 0.15
    return {"classification": label, "rationale": rationale, "confidence": round(max(0.10, min(1.0, c)), 2),
            "drivers": [d["id"] for d in drivers]}


# ---------------------------------------------------------------- decision gate
def decide(classification_result: dict, checks: list, amount: Any) -> dict:
    label = classification_result.get("classification")
    if label != "Authorised":
        return {"route": "exception", "auto_submit": False,
                "reasons": [f"Classified as {label}; no payment request is created, an exception email "
                            "goes to the responsible contact and the case enters the review queue."]}
    reasons = []
    for c in checks:
        if c["status"] != "PASS":
            reasons.append(f"{c['name']}: {c['reason']}")
    pol = autopay.current()  # set by an admin on the Automation dial; defaults 85% and $1,000
    if classification_result.get("confidence", 0) < pol["threshold"]:
        reasons.append(f"Confidence {classification_result.get('confidence', 0):.0%} is below the "
                       f"{pol['threshold']:.0%} threshold.")
    tier = ref.approval_for(num(amount))
    if num(amount) > pol["auto_limit"]:
        reasons.append(f"Amount {money(num(amount))} is over the {money(pol['auto_limit'])} auto-pay limit; "
                       f"needs human approval by {tier['role']}.")
    if reasons:
        return {"route": "human_review", "auto_submit": False, "reasons": reasons}
    return {"route": "straight_through", "auto_submit": True,
            "reasons": [f"Authorised, all {len(checks)} checks passed, confidence "
                        f"{classification_result['confidence']:.0%}, amount {money(num(amount))} within the "
                        f"{money(pol['auto_limit'])} auto-pay limit."]}
