"""Estimated LLM and manual-processing costs for invoice cases."""
from __future__ import annotations

from typing import Any

from app.core.config import settings

from . import insights

BASIS = "Assumed list prices per 1M tokens in costs.PRICES; edit to match your provider contract."
MINUTES_PER_INVOICE = insights.MINUTES_PER_INVOICE
HOURLY_RATE_USD = 40.0
MONTHLY_INVOICES = 1500

# Assumed USD per 1M tokens; update these assumptions to match the provider contract.
PRICES = {
    settings.GROQ_MODEL: {"input": 0.15, "output": 0.60},
    settings.GROQ_VISION_MODEL: {"input": 0.20, "output": 0.60},
    settings.GEMINI_MODEL: {"input": 0.10, "output": 0.40},
    settings.OPENAI_MODEL: {"input": 0.15, "output": 0.60},
    settings.OLLAMA_MODEL: {"input": 0.0, "output": 0.0},
}


def _manual_usd() -> float:
    return round(MINUTES_PER_INVOICE / 60 * HOURLY_RATE_USD, 2)


def summarize(records: list[dict], steps: list[dict] | None = None,
              total_ms: float | None = None) -> dict:
    by_model: dict[tuple[str, str], dict] = {}
    for record in records:
        key = (str(record.get("provider", "")), str(record.get("model", "")))
        row = by_model.setdefault(key, {
            "provider": key[0], "model": key[1], "calls": 0, "input_tokens": 0,
            "output_tokens": 0, "ms": 0.0, "usd": 0.0,
        })
        input_tokens = int(record.get("input_tokens") or 0)
        output_tokens = int(record.get("output_tokens") or 0)
        price = PRICES.get(key[1], {"input": 0.0, "output": 0.0})
        row["calls"] += 1
        row["input_tokens"] += input_tokens
        row["output_tokens"] += output_tokens
        row["ms"] += float(record.get("ms") or 0.0)
        row["usd"] += input_tokens * price["input"] / 1_000_000 + output_tokens * price["output"] / 1_000_000
    grouped = sorted(by_model.values(), key=lambda row: (row["provider"], row["model"]))
    for row in grouped:
        row["ms"] = round(row["ms"], 3)
        row["usd"] = round(row["usd"], 6)
    cost = {
        "total_ms": round(float(total_ms or 0.0), 3),
        "llm_calls": len(records),
        "llm_failed": sum(not record.get("ok", True) for record in records),
        "input_tokens": sum(int(record.get("input_tokens") or 0) for record in records),
        "output_tokens": sum(int(record.get("output_tokens") or 0) for record in records),
        "by_model": grouped,
        "usd": round(sum(row["usd"] for row in grouped), 6),
        "basis": BASIS,
    }
    if steps is not None:
        cost["steps"] = [{"step": row["step"], "ms": round(float(row.get("ms") or 0.0), 3)} for row in steps]
        cost["manual_usd"] = _manual_usd()
    return cost


def _percentile(values: list[float], percentile: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    position = (len(ordered) - 1) * percentile
    lower = int(position)
    upper = min(lower + 1, len(ordered) - 1)
    return round(ordered[lower] + (ordered[upper] - ordered[lower]) * (position - lower), 3)


def aggregate(cases: list[dict]) -> dict[str, Any]:
    costed_cases = [case for case in cases if isinstance(case.get("cost"), dict)]
    measured = [case["cost"] for case in costed_cases]
    times = [float(cost.get("total_ms") or 0.0) for cost in measured]
    invoices = len(measured)
    avg_usd = sum(float(cost.get("usd") or 0.0) for cost in measured) / invoices if invoices else 0.0
    manual_usd = _manual_usd()
    step_times: dict[str, list[float]] = {}
    for cost in measured:
        for step in cost.get("steps") or []:
            step_times.setdefault(step["step"], []).append(float(step.get("ms") or 0.0))
    reviews = [(case.get("investigation") or {}).get("cost") for case in costed_cases]
    reviews = [cost for cost in reviews if isinstance(cost, dict)]
    review_usd = [float(cost.get("usd") or 0.0) for cost in reviews]
    review_ms = [float(cost.get("total_ms") or 0.0) for cost in reviews]
    return {
        "invoices": invoices,
        "p50_ms": _percentile(times, 0.50),
        "p95_ms": _percentile(times, 0.95),
        "avg_llm_calls": round(sum(int(cost.get("llm_calls") or 0) for cost in measured) / invoices, 3) if invoices else 0.0,
        "avg_tokens": round(sum(int(cost.get("input_tokens") or 0) + int(cost.get("output_tokens") or 0)
                                for cost in measured) / invoices, 3) if invoices else 0.0,
        "avg_usd": round(avg_usd, 6),
        "total_usd": round(sum(float(cost.get("usd") or 0.0) for cost in measured), 6),
        "manual_usd": manual_usd,
        "monthly_invoices": MONTHLY_INVOICES,
        "monthly_ai_usd": round(avg_usd * MONTHLY_INVOICES, 6),
        "monthly_manual_usd": round(MINUTES_PER_INVOICE / 60 * HOURLY_RATE_USD * MONTHLY_INVOICES, 2),
        "slowest_steps": sorted(
            [{"step": name, "avg_ms": round(sum(values) / len(values), 3)} for name, values in step_times.items()],
            key=lambda row: row["avg_ms"], reverse=True,
        )[:5],
        "review_agent": {
            "runs": len(reviews),
            "avg_usd": round(sum(review_usd) / len(reviews), 6) if reviews else 0.0,
            "avg_ms": round(sum(review_ms) / len(review_ms), 3) if reviews else 0.0,
        },
        "prices": {model: dict(price) for model, price in PRICES.items()},
        "basis": BASIS,
    }
