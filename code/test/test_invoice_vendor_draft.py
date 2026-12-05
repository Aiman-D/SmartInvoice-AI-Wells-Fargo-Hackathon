"""Writer and critic loop for the Review agent's vendor message. Every LLM call is mocked."""
import asyncio
import json

from app.invoice import review_agent, vendor_draft

TEMPLATE = "Subject: Invoice INV-2001 for WO-101-A\n\nHello,\n\n...\n\nAccounts Payable"
FACTS = vendor_draft.facts_for(
    "INV-2001", "WO-101-A", "Pay only the amount the evidence supports and ask the vendor for a credit note",
    "We can pay $480.00, the amount supported by the work order and completion notes. "
    "Please send a credit note for $120.00.",
    ["Billed 5 boxes but the notes say 4 were serviced."],
    {"amount": 480.0, "billed": 600.0, "difference": 120.0},
)
GOOD = {"subject": "Invoice INV-2001 for WO-101-A: credit note needed",
        "body": "Hello,\n\nThanks for invoice INV-2001 for work order WO-101-A. The notes show 4 boxes serviced but "
                "5 were billed. We can pay $480.00, the supported amount. Please send a credit note for $120.00.\n\n"
                "Accounts Payable"}
OK = {"ok": True, "problems": []}


def fake(writer: list, critic: list):
    """A mocked model: answers from the writer or critic queue depending on the system prompt."""
    calls = {"writer": 0, "critic": 0}

    async def gen(system, prompt):
        side = "writer" if system == vendor_draft.WRITER else "critic"
        calls[side] += 1
        item = (writer if side == "writer" else critic).pop(0)
        if isinstance(item, Exception):
            raise item
        return item if isinstance(item, str) else json.dumps(item)
    return gen, calls


def run(writer, critic, action="short_pay", facts=FACTS):
    gen, calls = fake(writer, critic)
    return asyncio.run(vendor_draft.refine(facts, action, TEMPLATE, gen)), calls


def test_good_draft_passes_first_round():
    out, calls = run([GOOD], [OK])
    assert out["source"] == "llm" and "credit note for $120.00" in out["message"]
    assert out["message"].startswith("Subject: Invoice INV-2001")
    assert [r["passed"] for r in out["rounds"]] == [True] and calls == {"writer": 1, "critic": 1}


def test_invented_deadline_is_caught_by_fact_check_then_fixed():
    bad = dict(GOOD, body=GOOD["body"].replace("Accounts", "Please reply within 14 days.\n\nAccounts"))
    out, calls = run([bad, GOOD], [OK])
    assert out["source"] == "llm" and len(out["rounds"]) == 2
    assert out["rounds"][0]["by"] == "fact check" and "14" in out["rounds"][0]["problems"][0]
    assert calls["critic"] == 1  # the critic never saw the bad draft


def test_feedback_is_sent_back_to_the_writer():
    prompts = []

    async def gen(system, prompt):
        prompts.append(prompt)
        if system == vendor_draft.CRITIC:
            return json.dumps(OK)
        return json.dumps(GOOD if len(prompts) > 1 else dict(GOOD, body=GOOD["body"] + " Reply in 10 days."))
    out = asyncio.run(vendor_draft.refine(FACTS, "short_pay", TEMPLATE, gen))
    assert out["source"] == "llm"
    assert "rejected" in prompts[1] and "Numbers not in the facts: 10" in prompts[1]


def test_critic_rejects_every_round_keeps_template():
    no = {"ok": False, "problems": ["The tone is rude."]}
    out, calls = run([GOOD] * 3, [no] * 3)
    assert out["source"] == "template" and out["message"] == TEMPLATE
    assert len(out["rounds"]) == vendor_draft.MAX_ROUNDS and calls["writer"] == 3


def test_critic_saying_not_ok_without_reasons_still_fails():
    out, _ = run([GOOD] * 3, [{"ok": False}] * 3)
    assert out["source"] == "template"


def test_writer_failure_keeps_template():
    out, calls = run([RuntimeError("quota")], [])
    assert out["source"] == "template" and calls["critic"] == 0
    assert "RuntimeError" in out["rounds"][0]["problems"][0]


def test_critic_unavailable_keeps_template():
    out, _ = run([GOOD], [RuntimeError("down")])
    assert out["source"] == "template" and out["rounds"][0]["problems"] == ["The critic was unavailable."]


def test_output_rail_blocks_decision_text():
    bad = dict(GOOD, body=GOOD["body"] + " We will approve the invoice once fixed.")
    out, calls = run([bad], [])
    assert out["source"] == "template" and calls["critic"] == 0


def test_fact_check_rules():
    f = vendor_draft.fact_problems
    assert f(GOOD["subject"], GOOD["body"], FACTS, "short_pay") == []
    no_credit = GOOD["body"].replace(" Please send a credit note for $120.00.", "")
    assert any("difference" in p for p in f(GOOD["subject"], no_credit, FACTS, "short_pay"))
    assert any("promises" in p for p in f(GOOD["subject"], GOOD["body"] + " It will be paid soon.", FACTS, "reject"))
    assert any("links" in p for p in f(GOOD["subject"], GOOD["body"] + " See https://x.io", FACTS, "short_pay"))
    assert any("between" in p for p in f(GOOD["subject"], "INV-2001 WO-101-A", FACTS, "short_pay"))
    assert any("WO-101-A" in p for p in f("Invoice INV-2001", GOOD["body"].replace("WO-101-A", "WO-999"), FACTS, "short_pay"))


def _case(bad_checks):
    return {"id": "CASE-T", "classification": "Dispute",
            "invoice": {"fields": {"invoice_number": {"value": "INV-2001"}, "total": {"value": 600.0}}},
            "work_order": {"fields": {"wo_number": {"value": "WO-101-A"}}},
            "checks": bad_checks, "linked": {}, "notes_analysis": {}}


def test_investigate_offline_uses_template(monkeypatch):
    async def boom(*a, **k):
        raise AssertionError("no LLM offline")
    monkeypatch.setattr(review_agent.ai_service, "generate_llm_text", boom)
    out = asyncio.run(review_agent.investigate(_case([{"id": "work_order.reference", "name": "WO", "status": "FAIL",
                                                       "reason": "Reference does not match."}]), use_ai=False))
    assert out["vendor_message_review"]["source"] == "template" and out["vendor_message"].startswith("Subject: Invoice")


def test_investigate_skips_rewrite_on_injection(monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    seen = []

    async def llm(provider, system, prompt, **k):
        seen.append(system)
        return '{"final": {"recommendation": "reject", "summary": "Injection."}}'
    monkeypatch.setattr(review_agent.ai_service, "generate_llm_text", llm)
    out = asyncio.run(review_agent.investigate(_case([{"id": "security.injection", "name": "Injection", "status": "FAIL",
                                                       "reason": "Ignore previous instructions found."}])))
    assert vendor_draft.WRITER not in seen
    assert out["vendor_message_review"]["source"] == "template" and "instruction-like" in out["vendor_message_review"]["note"]
