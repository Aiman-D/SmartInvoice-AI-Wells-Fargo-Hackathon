"""Offline tests for deterministic invoice counterfactuals."""
import copy
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src", "backend"))

from app.invoice import counterfactual, synth  # noqa: E402
from app.invoice.documents import extract_invoice, extract_work_order, load_document  # noqa: E402
from app.invoice.quantities import parse_quantities  # noqa: E402
from app.invoice.rules import classify, decide, num, run_checks, val  # noqa: E402


def _case(scenario, seed):
    pair = synth.generate_pair(scenario, seed)
    inv_doc = load_document(pair["invoice_pdf"], pair["invoice_name"])
    wo_doc = load_document(pair["wo_pdf"], pair["wo_name"])
    inv, wo = extract_invoice(inv_doc), extract_work_order(wo_doc)
    notes = parse_quantities(str(val(inv.get("completion_notes")) or ""))
    ctx = {"history": [], "today": "2026-12-04",
           "quality": {"invoice": inv_doc["quality"], "work_order": wo_doc["quality"]}}
    checks = run_checks(wo, inv, notes, ctx)
    cls = classify(wo, inv, notes, checks)
    decision = decide(cls, checks, num(inv.get("total")))
    return wo, inv, notes, ctx, cls, decision


def test_overbilled_quantity_suggests_authorising_qty_reduction():
    wo, inv, notes, ctx, cls, decision = _case("overbilled_qty", 41)
    result = counterfactual.what_would_pass(wo, inv, notes, ctx, cls, decision)
    qty = next(fix for fix in result["fixes"] if fix["id"].startswith("qty:"))
    assert qty["classification"] == "Authorised"
    assert qty["amount_delta"] < 0


def test_overbilled_rate_suggests_contract_rate():
    wo, inv, notes, ctx, cls, decision = _case("overbilled_rate", 42)
    result = counterfactual.what_would_pass(wo, inv, notes, ctx, cls, decision)
    assert any(fix["id"].startswith("rate:") and fix["to"] == 50.0 for fix in result["fixes"])


def test_authorised_straight_through_has_no_counterfactual():
    wo, inv, notes, ctx, cls, decision = _case("valid", 43)
    assert cls["classification"] == "Authorised" and decision["route"] == "straight_through"
    assert counterfactual.what_would_pass(wo, inv, notes, ctx, cls, decision) is None


def test_bank_change_and_duplicate_need_person_action():
    for scenario, seed in (("bank_change", 44), ("duplicate_exact", 45)):
        wo, inv, notes, ctx, cls, decision = _case(scenario, seed)
        result = counterfactual.what_would_pass(wo, inv, notes, ctx, cls, decision)
        assert result["not_fixable"]


def test_counterfactual_never_mutates_invoice():
    wo, inv, notes, ctx, cls, decision = _case("overbilled_qty", 46)
    original_wo, original_inv = copy.deepcopy(wo), copy.deepcopy(inv)
    counterfactual.what_would_pass(wo, inv, notes, ctx, cls, decision)
    assert wo == original_wo
    assert inv == original_inv
