import asyncio

import pytest

from app.core.config import settings
from app.services import ai_service


def test_llm_falls_back_to_next_keyed_provider(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "x")
    monkeypatch.setattr(settings, "GROQ_API_KEY", "y")
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "")
    calls = []

    async def fake(provider, system, prompt, history=None, json_mode=False):
        calls.append(provider)
        if provider == "gemini":
            raise RuntimeError("429 rate limited")
        return f"answer from {provider}"

    monkeypatch.setattr(ai_service, "_generate_with", fake)

    async def run():
        text = await ai_service.generate_llm_text("gemini", "sys", "hi")
        return text, ai_service.provider_used("gemini")

    text, used = asyncio.run(run())
    assert calls == ["gemini", "groq"]
    assert text == "answer from groq" and used == "groq"


def test_llm_raises_when_every_provider_fails(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "x")
    monkeypatch.setattr(settings, "GROQ_API_KEY", "")
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "")

    async def boom(*args, **kwargs):
        raise RuntimeError("down")

    monkeypatch.setattr(ai_service, "_generate_with", boom)
    with pytest.raises(RuntimeError):
        asyncio.run(ai_service.generate_llm_text("gemini", "sys", "hi"))


def test_json_mode_moves_on_when_reply_is_not_json(monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY", "x")
    monkeypatch.setattr(settings, "GROQ_API_KEY", "y")
    monkeypatch.setattr(settings, "OPENAI_API_KEY", "")

    async def fake(provider, system, prompt, history=None, json_mode=False):
        return "Sure! Here is my analysis..." if provider == "gemini" else '{"headline": "ok"}'

    monkeypatch.setattr(ai_service, "_generate_with", fake)

    async def run():
        text = await ai_service.generate_llm_text("gemini", "sys", "hi", json_mode=True)
        return text, ai_service.provider_used("gemini")

    text, used = asyncio.run(run())
    assert used == "groq" and '"headline"' in text
