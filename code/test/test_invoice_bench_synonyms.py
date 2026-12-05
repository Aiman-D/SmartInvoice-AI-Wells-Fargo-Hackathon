import json
import re

from app.core.config import settings
from app.invoice import bench, line_match, synth, vision_reader
from app.invoice.documents import service_code_for


def _new_scenarios(monkeypatch):
    monkeypatch.setattr(
        synth, "SCENARIOS",
        {name: synth.SCENARIOS[name] for name in
         ("synonym_lines", "synonym_overbilled", "synonym_lock_service")},
    )
    monkeypatch.setattr(vision_reader, "needs_help", lambda *args: False)


def test_synonym_descriptions_are_unmatched_by_keyword_rules():
    phrases = synth.BOX_SYNONYMS + synth.LOCK_REPLACEMENT_SYNONYMS + synth.LOCK_SERVICE_SYNONYMS
    assert all(service_code_for(phrase) == "OTHER" for phrase in phrases)
    for scenario in ("synonym_lines", "synonym_overbilled", "synonym_lock_service"):
        for seed in range(5):
            pair = synth.build_spec(scenario, seed)
            assert pair["inv_rows"]
            assert all(service_code_for(row[0]) == "OTHER" for row in pair["inv_rows"])


def test_synonym_scenarios_without_ai_keep_keyword_behavior():
    result = bench.run_bench(n=1, seed=7, use_ai=False)
    pair = synth.generate_pair("synonym_lines", 261)
    row = bench.evaluate_pair(pair, [])

    assert row["classification"] != "Authorised"
    assert row["route"] == "exception"
    assert result["metrics"]["line_match_calls"] == 0
    assert result["metrics"]["line_match_applied"] == 0


def test_synonym_scenarios_use_semantic_matches_when_ai_is_enabled(monkeypatch):
    _new_scenarios(monkeypatch)
    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(settings, "GROQ_API_KEY", "test-key")

    async def fake_llm(prompt, system):
        matches = []
        for index, text in re.findall(r'<line i="(\d+)">(.*?)</line>', prompt):
            text = text.lower()
            if any(word in text for word in ("drawer", "lockbox", "deposit")):
                code = "SD_BOX_MAINT"
            elif any(word in text for word in ("tune-up", "lubrication", "adjust")):
                code = "LOCK_INSPECT"
            elif any(word in text for word in ("swap", "changed", "renewal")):
                code = "LOCK_REPLACE"
            else:
                code = "OTHER"
            matches.append({"i": int(index), "code": code, "confidence": 0.99, "reason": "Synthetic test match"})
        return json.dumps({"matches": matches})

    monkeypatch.setattr(line_match, "_llm", fake_llm)
    result = bench.run_bench(n=3, seed=7, use_ai=True)

    rows = {row["scenario"]: row for row in result["rows"]}
    assert (rows["synonym_lines"]["predicted"], rows["synonym_lines"]["route"]) == (
        "Authorised", "straight_through")
    for scenario in ("synonym_overbilled", "synonym_lock_service"):
        assert (rows[scenario]["predicted"], rows[scenario]["route"]) == ("Dispute", "exception")
    assert result["metrics"]["line_match_calls"] == 3
    assert result["metrics"]["line_match_applied"] > 0
