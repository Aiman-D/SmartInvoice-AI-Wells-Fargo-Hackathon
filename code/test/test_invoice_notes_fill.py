"""The AI notes reader may fill a count the rules missed only when that number is written in the notes."""
import asyncio

import pytest

from app.invoice import notes_ai


def run(notes, llm, monkeypatch):
    async def fake(desc, text):
        return llm
    monkeypatch.setattr(notes_ai, "_ask_llm", fake)
    monkeypatch.setattr(notes_ai, "_llm_available", lambda: True)
    monkeypatch.setattr(notes_ai.settings, "INVOICE_USE_AI", True)
    return asyncio.run(notes_ai.analyse_notes("Maintain 6 SD boxes, replace 2 locks", notes, True))


def ok(sd, lk, **kw):
    return {"sd_box": {"qty": sd, "action": "maintained" if sd else "none"},
            "lock": {"qty": lk, "action": "replaced" if lk else "none"},
            "no_work": False, "ambiguous": False, "contradiction": False, "confidence": 0.95, "rationale": "", **kw}


def test_fills_written_numbers(monkeypatch):
    out = run("WO verified. Unit maint 6 done; custody hw repl 2. Tested OK.", ok(6, 2), monkeypatch)
    rv = out["rules_view"]
    assert (rv["sd_box"]["qty"], rv["lock"]["qty"]) == (6, 2)
    assert rv["lock"]["action"] == "replaced" and out["agreement"] and not out["flags"]["ambiguous"]
    assert "AI filled" in out["rationale"]


def test_invented_number_is_not_used(monkeypatch):
    out = run("All units on the ticket were handled, tested fine.", ok(6, 2), monkeypatch)
    assert out["rules_view"]["sd_box"]["qty"] is None and out["flags"]["ambiguous"] and not out["agreement"]


def test_no_work_reading_is_used(monkeypatch):
    out = run("Vault timer fault, left without servicing equipment.",
              ok(0, 0, no_work=True), monkeypatch)
    assert out["flags"]["no_work"] and out["agreement"]


def test_conflicting_counts_still_go_to_review(monkeypatch):
    out = run("Serviced 4 SD boxes and replaced 2 locks.", ok(6, 2), monkeypatch)
    assert out["rules_view"]["sd_box"]["qty"] == 4 and out["flags"]["ambiguous"]


@pytest.mark.parametrize("flag", ["ambiguous", "contradiction"])
def test_unsure_model_fills_nothing(monkeypatch, flag):
    out = run("Unit maint 6 done; custody hw repl 2.", ok(6, 2, **{flag: True}), monkeypatch)
    assert out["rules_view"]["sd_box"]["qty"] is None
