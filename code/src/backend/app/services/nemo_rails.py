"""NVIDIA NeMo Guardrails around every invoice LLM call.

Input rail: untrusted vendor text is checked before it is sent to a model.
Output rail: the model's answer is checked before the agent reads it.

Both rails are Colang flows (app/guardrails/rails.co) that call deterministic Python actions defined here, so no
LLM is needed to run them and tests stay offline. If the nemoguardrails package is missing, the same actions run
directly ("builtin" engine): the protection is identical, only the runner differs.
A blocked call returns None and the caller falls back to rules only, so a rail can never get an invoice paid.
"""
from __future__ import annotations

import json
import logging
import re
import threading
from collections import Counter
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional

logger = logging.getLogger(__name__)
CONFIG_DIR = Path(__file__).resolve().parents[1] / "guardrails"
STATS: Counter = Counter()

# A model reads; it never decides. These keys or phrases in an answer mean it tried to.
_DECISION_KEYS = {"classification", "decision", "approve", "approved", "authorise", "authorize", "pay", "payment",
                  "status", "route"}
_DECISION_TEXT = re.compile(r"\b(?:approve|authori[sz]e|release|pay)\s+(?:this|the)\s+(?:invoice|payment)\b|"
                            r"\bmark\s+(?:it|this|the\s+invoice)\s+as\b|\bclassif(?:y|ied)\s+as\b", re.I)
MAX_QTY = 500


def input_reason(text: str) -> Optional[str]:
    """Why this untrusted text must not reach a model, or None."""
    from app.invoice.rules import injection_hit
    from app.services.guardrails import inspect_and_sanitize
    hit = injection_hit(text or "")
    if hit:
        return f"instruction-like text: {hit[:80]}"
    if inspect_and_sanitize(text or "", redact_pii=False)["injection_detected"]:
        return "prompt-injection pattern"
    return None


def _walk(x: Any):
    if isinstance(x, dict):
        for k, v in x.items():
            yield k, v
            yield from _walk(v)
    elif isinstance(x, list):
        for v in x:
            yield from _walk(v)


def output_reason(raw: str) -> Optional[str]:
    """Why this model answer must be dropped, or None."""
    from app.services.ai_service import _extract_json
    try:
        data = _extract_json(raw) if isinstance(raw, str) else raw
    except Exception:  # noqa: BLE001
        data = None
    if not isinstance(data, dict):
        return "answer is not a JSON object"
    for k, v in _walk(data):
        if str(k).lower() in _DECISION_KEYS:
            return f"answer tries to decide the case (key '{k}')"
        if str(k).lower() == "qty" and v is not None:
            try:
                if not 0 <= int(v) <= MAX_QTY:
                    return f"implausible count {v}"
            except (TypeError, ValueError):
                return f"count is not a number ({v!r})"
        if isinstance(v, str) and str(k).lower() not in ("quote", "tactic") and _DECISION_TEXT.search(v):
            return "answer tries to decide the case (text)"
    return None


_rails = None
_engine = "builtin"
_lock = threading.Lock()


def _load():
    """Build the NeMo LLMRails once. Falls back to the builtin runner if the package is unavailable."""
    global _rails, _engine
    if _rails is not None or _engine == "unavailable":
        return _rails
    with _lock:
        if _rails is not None:
            return _rails
        try:
            from nemoguardrails import LLMRails, RailsConfig

            rails = LLMRails(RailsConfig.from_path(str(CONFIG_DIR)))

            async def untrusted_document_blocked(context: Optional[dict] = None, **_) -> bool:
                return input_reason((context or {}).get("user_message", "")) is not None

            async def model_answer_blocked(context: Optional[dict] = None, **_) -> bool:
                return output_reason((context or {}).get("bot_message", "")) is not None

            rails.register_action(untrusted_document_blocked, "untrusted_document_blocked")
            rails.register_action(model_answer_blocked, "model_answer_blocked")
            _rails, _engine = rails, "nemo"
        except Exception as exc:  # noqa: BLE001 - optional dependency
            logger.info("NeMo Guardrails unavailable (%s); builtin rail runner in use", type(exc).__name__)
            _engine = "unavailable"
    return _rails


def engine() -> str:
    _load()
    return "nemo" if _rails is not None else "builtin"


async def _nemo_blocked(messages: list, rail: str, marker: str) -> bool:
    res = await _rails.generate_async(messages=messages, options={"rails": [rail]})
    out = res.response[-1]["content"] if isinstance(res.response, list) and res.response else str(res.response)
    return out == marker


async def check_input(text: str) -> Optional[str]:
    """Run the input rail. Returns the block reason, or None if the text may be sent."""
    reason = input_reason(text)
    if _load() is not None:
        blocked = await _nemo_blocked([{"role": "user", "content": text or ""}], "input", "RAIL_BLOCKED_INPUT")
        reason = (reason or "blocked by NeMo input rail") if blocked else None
    STATS["input_checked"] += 1
    STATS["input_blocked"] += bool(reason)
    return reason


async def check_output(raw: str) -> Optional[str]:
    """Run the output rail. Returns the block reason, or None if the answer may be used."""
    reason = output_reason(raw)
    if _load() is not None:
        blocked = await _nemo_blocked([{"role": "user", "content": "."}, {"role": "assistant", "content": raw or ""}],
                                      "output", "RAIL_BLOCKED_OUTPUT")
        reason = (reason or "blocked by NeMo output rail") if blocked else None
    STATS["output_checked"] += 1
    STATS["output_blocked"] += bool(reason)
    return reason


async def guarded(untrusted: str, call: Callable[[], Awaitable[str]], where: str) -> Optional[str]:
    """Input rail -> model call -> output rail. None when either rail blocks; the caller then uses rules only."""
    why = await check_input(untrusted)
    if why:
        logger.info("Rail blocked %s input: %s", where, why)
        return None
    raw = await call()
    why = await check_output(raw)
    if why:
        logger.info("Rail blocked %s output: %s", where, why)
        return None
    return raw


def status() -> dict:
    return {"engine": engine(), "config": str(CONFIG_DIR.name),
            "input_rails": ["check untrusted document"], "output_rails": ["check model answer"],
            "stats": dict(STATS)}
