import asyncio
import io

import httpx
from pypdf import PdfWriter

from app.core.config import settings
from app.invoice import agent, costs, review_agent
from app.services import ai_service


def test_meter_records_openai_and_gemini_usage(monkeypatch):
    async def fake_post(self, url, **kwargs):
        if "googleapis" in url:
            return httpx.Response(200, json={
                "candidates": [{"content": {"parts": [{"text": "gemini reply"}]}}],
                "usageMetadata": {"promptTokenCount": 17, "candidatesTokenCount": 5},
            }, request=httpx.Request("POST", url))
        return httpx.Response(200, json={
            "choices": [{"message": {"content": "openai reply"}}],
            "usage": {"prompt_tokens": 23, "completion_tokens": 7},
        }, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    async def run():
        with ai_service.meter() as records:
            await ai_service._call_openai_compat("https://api.groq.com/openai/v1", "key", "openai/gpt-oss-120b", [])
            await ai_service._call_gemini("prompt", "system")
        return records

    records = asyncio.run(run())
    assert records[0]["provider"] == "groq"
    assert records[0]["input_tokens"] == 23 and records[0]["output_tokens"] == 7
    assert records[1]["provider"] == "gemini"
    assert records[1]["input_tokens"] == 17 and records[1]["output_tokens"] == 5
    assert all(record["ok"] and record["ms"] >= 0 for record in records)


def test_usage_recording_without_active_meter_is_noop():
    ai_service._record("openai", "gpt-4o-mini", None, 1, True)


def test_meter_records_failed_generation_recovery(monkeypatch):
    async def fake_post(self, url, **kwargs):
        return httpx.Response(400, json={"error": {"failed_generation": '{"ok": true}'}})

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    async def run():
        with ai_service.meter() as records:
            answer = await ai_service._call_openai_compat(
                "https://api.groq.com/openai/v1", "key", "openai/gpt-oss-120b", [], json_mode=True
            )
        return answer, records

    answer, records = asyncio.run(run())
    assert answer == '{"ok": true}'
    assert len(records) == 1 and records[0]["ok"]


def test_cost_summary_model_price():
    summary = costs.summarize([{
        "provider": "groq", "model": "openai/gpt-oss-120b",
        "input_tokens": 1_000_000, "output_tokens": 0, "ms": 10, "ok": True,
    }])
    assert summary["usd"] == 0.15
    assert summary["llm_calls"] == 1 and summary["by_model"][0]["usd"] == 0.15


def _blank_pdf() -> bytes:
    output = io.BytesIO()
    writer = PdfWriter()
    writer.add_blank_page(width=200, height=300)
    writer.write(output)
    return output.getvalue()


def test_process_costs_endpoint_and_investigation_cost(client, monkeypatch):
    pdf = _blank_pdf()
    first = asyncio.run(agent.process_case(pdf, "first.pdf", use_ai=False))
    second = asyncio.run(agent.process_case(pdf, "second.pdf", use_ai=False))

    for case in (first, second):
        cost = case["cost"]
        assert cost["llm_calls"] == 0 and cost["usd"] == 0
        assert cost["total_ms"] > 0 and cost["steps"]
        assert all(step["ms"] >= 0 for step in cost["steps"])
        assert cost["manual_usd"] == 3.33

    aggregate = client.get("/api/invoices/cost")
    assert aggregate.status_code == 200
    body = aggregate.json()
    assert body["invoices"] == 2 and body["monthly_manual_usd"] == 5000
    assert body["slowest_steps"]

    async def fake_llm(*args, **kwargs):
        return '{"final": {"recommendation": "request_correction", "summary": "Check the invoice."}}'

    monkeypatch.setattr(settings, "AI_PROVIDER", "groq")
    monkeypatch.setattr(settings, "MOCK_MODE", False)
    monkeypatch.setattr(review_agent.ai_service, "generate_llm_text", fake_llm)
    investigation = asyncio.run(review_agent.investigate_case(first["id"], "tester"))
    assert investigation["cost"]["llm_calls"] == 0
    assert "steps" not in investigation["cost"] and "manual_usd" not in investigation["cost"]
    stored = client.get(f"/api/invoices/cases/{first['id']}").json()
    assert stored["investigation"]["cost"]["total_ms"] > 0
