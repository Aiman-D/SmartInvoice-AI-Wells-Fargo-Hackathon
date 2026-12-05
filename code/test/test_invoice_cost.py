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


def test_stage_label_is_recorded_and_mapped_to_documents():
    with ai_service.meter() as records:
        with ai_service.stage("extract_invoice"):
            ai_service._record("groq", settings.GROQ_MODEL, {"usage": {"prompt_tokens": 100, "completion_tokens": 10}}, 1.0, True)
        with ai_service.stage("work_order"):
            ai_service._record("groq", settings.GROQ_MODEL, {"usage": {"prompt_tokens": 40, "completion_tokens": 4}}, 1.0, True)
        with ai_service.stage("analyse_notes"):
            ai_service._record("gemini", settings.GEMINI_MODEL, {"usage": {"prompt_tokens": 7, "completion_tokens": 3}}, 1.0, True)
        ai_service._record("gemini", settings.GEMINI_MODEL, {"usage": {"prompt_tokens": 1, "completion_tokens": 1}}, 1.0, True)
    assert [r["stage"] for r in records] == ["extract_invoice", "work_order", "analyse_notes", None]
    docs = costs.summarize(records)["by_document"]
    assert docs["invoice"] == {"calls": 1, "input_tokens": 100, "output_tokens": 10}
    assert docs["work_order"] == {"calls": 1, "input_tokens": 40, "output_tokens": 4}
    assert docs["cross_check"]["input_tokens"] == 7 and docs["other"]["input_tokens"] == 1


def test_token_usage_per_case_model_and_batch(client):
    def case(cid, wo, inv, job, records):
        return {"id": cid, "job_id": job, "created_at": f"2026-01-0{cid[-1]}T00:00:00+00:00", "classification": "Authorised",
                "work_order": {"fields": {"wo_number": {"value": wo}}}, "invoice": {"fields": {"invoice_number": {"value": inv}}},
                "cost": costs.summarize(records)}
    rec = lambda stage, i, o, model=settings.GROQ_MODEL: {"provider": "groq", "model": model, "input_tokens": i,
                                                          "output_tokens": o, "ms": 1.0, "ok": True, "stage": stage}
    cases = [
        case("CASE-3", "WO-3", "INV-3", None, [rec("extract_invoice", 5, 1)]),
        case("CASE-2", "WO-2", "INV-2", "JOB-a", [rec("extract_invoice", 50, 5), rec("work_order", 20, 2)]),
        case("CASE-1", "WO-1", "INV-1", "JOB-a", [rec("match_lines", 30, 3, settings.GEMINI_MODEL)]),
        {"id": "CASE-0", "cost": {"llm_calls": 2, "input_tokens": 9, "output_tokens": 1, "by_model": []}},  # pre-tagging
    ]
    every = costs.token_usage(cases)
    assert every["cases"] == 4 and every["input_tokens"] == 114 and every["output_tokens"] == 12
    assert every["by_document"]["other"]["input_tokens"] == 9
    assert [b["job_id"] for b in every["batches"]] == ["JOB-a"] and every["batches"][0]["input_tokens"] == 100
    batch = costs.token_usage(cases, job_id="JOB-a")
    assert [r["wo"] for r in batch["rows"]] == ["WO-2", "WO-1"] and batch["rows"][0]["invoice_number"] == "INV-2"
    assert batch["rows"][0]["by_document"]["invoice"]["input_tokens"] == 50
    assert batch["rows"][0]["by_document"]["work_order"]["output_tokens"] == 2
    assert {m["model"]: m["input_tokens"] for m in batch["by_model"]} == {settings.GROQ_MODEL: 70, settings.GEMINI_MODEL: 30}
    res = client.get("/api/invoices/tokens")
    assert res.status_code == 200 and {"by_model", "by_document", "rows", "batches"} <= res.json().keys()
