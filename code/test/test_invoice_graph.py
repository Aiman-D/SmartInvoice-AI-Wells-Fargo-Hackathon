"""The pipeline runs as a LangGraph graph: conditional vision step, and the three AI readers in parallel."""
import asyncio
import time

from app.invoice import agent, line_match, text_screen
from app.invoice.synth import generate_pair


def test_graph_shape():
    g = agent.PIPELINE.get_graph()
    edges = {(e.source, e.target) for e in g.edges}
    for branch in ("match_lines", "analyse_notes", "screen_text"):
        assert ("master_data", branch) in edges and (branch, "run_checks") in edges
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
