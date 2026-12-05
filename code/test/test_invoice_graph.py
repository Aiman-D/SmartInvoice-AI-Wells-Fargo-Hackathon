"""The pipeline runs as a LangGraph graph: conditional vision step, and the three AI readers in parallel."""
import asyncio
import time

from app.invoice import agent, line_match, text_screen
from app.invoice.synth import generate_pair


def test_graph_shape():
    g = agent.PIPELINE.get_graph()
    edges = {(e.source, e.target) for e in g.edges}
    for branch in ("match_lines", "analyse_notes", "screen_text"):
        assert ("master_data", branch) in edges
    for branch in ("match_lines", "notes_ready", "screen_text"):
        assert (branch, "run_checks") in edges
    assert {("analyse_notes", "reconcile_notes"), ("analyse_notes", "notes_ready"),
            ("reconcile_notes", "notes_ready")} <= edges
    assert ("extract_invoice", "vision_assist") in edges and ("extract_invoice", "work_order") in edges
    assert "screen_text" in agent.pipeline_mermaid()


def test_ai_readers_run_in_parallel(monkeypatch):
    real_match, real_notes, real_screen = line_match.match_lines, agent.analyse_notes, text_screen.screen

    async def slow_match(*a, **k):
        await asyncio.sleep(0.4)
        return await real_match(*a, **k)

    async def slow_notes(*a, **k):
        await asyncio.sleep(0.4)
        return await real_notes(*a, **k)

    async def slow_screen(*a, **k):
        await asyncio.sleep(0.4)
        return await real_screen(*a, **k)

    monkeypatch.setattr(line_match, "match_lines", slow_match)
    monkeypatch.setattr(agent, "analyse_notes", slow_notes)
    monkeypatch.setattr(text_screen, "screen", slow_screen)
    pair = generate_pair("valid", 3)
    t0 = time.perf_counter()
    p = asyncio.run(agent._pipeline("CASE-G1", pair["invoice_pdf"], pair["invoice_name"], pair["wo_pdf"],
                                    pair["wo_name"], use_ai=False))
    took = time.perf_counter() - t0
    assert p["case"]["classification"] == "Authorised"
    assert took < 1.0, f"three 0.4 s readers should overlap, took {took:.2f} s"
    steps = [r["step"] for r in p["case"]["trace"]]
    assert steps[0] == "plan" and steps[-1] == "decide" and {"analyse_notes", "screen_text"} <= set(steps)


def test_graph_endpoint(client):
    r = client.get("/api/invoices/graph")
    assert r.status_code == 200 and "run_checks" in r.json()["mermaid"]


def _run_with_readers(monkeypatch, quote_of):
    """Rules read the notes; the first AI reader disagrees; the second look answers with quote_of(notes)."""
    import json
    import re
    from app.invoice import notes_ai
    from app.invoice.quantities import parse_quantities

    async def disagree(desc, text):
        return {"sd_box": {"qty": 99, "action": "maintained"}, "lock": {"qty": 0, "action": "none"},
                "no_work": False, "ambiguous": False, "contradiction": False}

    async def second_look(provider, system, prompt, **k):
        assert system == notes_ai.RECONCILE_PROMPT
        notes = re.search(r"Completion notes:\n<document>(.*?)</document>", prompt, re.S).group(1)
        r = parse_quantities(notes)
        return json.dumps({k: {"qty": r[k]["qty"], "action": r[k]["action"], "quote": quote_of(notes) if r[k]["qty"] else ""}
                           for k in ("sd_box", "lock")})
    monkeypatch.setattr(notes_ai, "_ask_llm", disagree)
    monkeypatch.setattr(notes_ai, "_llm_available", lambda: True)
    monkeypatch.setattr(notes_ai.settings, "INVOICE_USE_AI", True)
    monkeypatch.setattr(notes_ai.ai_service, "generate_llm_text", second_look)
    pair = generate_pair("valid", 3)
    return asyncio.run(agent._pipeline("CASE-R1", pair["invoice_pdf"], pair["invoice_name"], pair["wo_pdf"],
                                       pair["wo_name"], use_ai=True))["case"]


def test_second_look_with_grounded_quotes_clears_disagreement(monkeypatch):
    case = _run_with_readers(monkeypatch, lambda notes: notes)
    assert case["notes_analysis"]["method"] == "llm+rules (reconciled)" and case["notes_analysis"]["agreement"]
    assert case["classification"] == "Authorised"
    assert "reconcile_notes" in [r["step"] for r in case["trace"]]


def test_second_look_with_invented_quote_keeps_review(monkeypatch):
    case = _run_with_readers(monkeypatch, lambda notes: "replaced 7 locks and serviced 7 boxes")
    assert case["classification"] == "Need Review" and not case["notes_analysis"]["agreement"]


def test_grounding_rules():
    from app.invoice.notes_ai import grounded
    notes = "Serviced 4 SD boxes; replaced 2 dual-custody locks."
    assert grounded({"qty": 4, "quote": "Serviced 4 SD boxes"}, notes)
    assert not grounded({"qty": 5, "quote": "Serviced 4 SD boxes"}, notes)      # number not in quote
    assert not grounded({"qty": 4, "quote": "Serviced 4 safe boxes"}, notes)    # quote not in notes
    assert grounded({"qty": None, "quote": ""}, notes)
