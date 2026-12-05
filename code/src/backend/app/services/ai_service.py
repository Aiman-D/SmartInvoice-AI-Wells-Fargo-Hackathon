import base64
import json
import time
import re
import asyncio
from contextlib import contextmanager
from contextvars import ContextVar
import logging
from typing import AsyncGenerator, Dict, Any, Iterator, List, Optional
import httpx

from app.core.config import settings
from app.services.audit import audit_log
from app.models.schemas import (
    AIAnalyzeRequest,
    AIAnalyzeResponse,
    AIFinding,
    AIChatRequest,
)
from app.services.guardrails import inspect_and_sanitize

logger = logging.getLogger(__name__)

_USAGE_METER: ContextVar[Optional[List[Dict[str, Any]]]] = ContextVar("llm_usage_meter", default=None)


@contextmanager
def meter() -> Iterator[List[Dict[str, Any]]]:
    records: List[Dict[str, Any]] = []
    token = _USAGE_METER.set(records)
    try:
        yield records
    finally:
        _USAGE_METER.reset(token)


_USAGE_STAGE: ContextVar[Optional[str]] = ContextVar("llm_usage_stage", default=None)


@contextmanager
def stage(name: str) -> Iterator[None]:
    """Label model calls made inside this block (e.g. the pipeline step) so usage can be attributed."""
    token = _USAGE_STAGE.set(name)
    try:
        yield
    finally:
        _USAGE_STAGE.reset(token)


def _record(provider: str, model: str, data_or_None: Optional[Dict[str, Any]], ms: float, ok: bool) -> None:
    records = _USAGE_METER.get()
    if records is None:
        return
    usage = (data_or_None or {}).get("usage") or (data_or_None or {}).get("usageMetadata") or {}
    records.append({
        "provider": provider, "model": model,
        "input_tokens": int(usage.get("prompt_tokens", usage.get("promptTokenCount", 0)) or 0),
        "output_tokens": int(usage.get("completion_tokens", usage.get("candidatesTokenCount", 0)) or 0),
        "ms": float(ms), "ok": bool(ok), "stage": _USAGE_STAGE.get(),
    })


ANALYZE_SYSTEM_PROMPT = """You are a senior fraud investigator AI inside a bank's fraud operations platform.
Analyze the transaction, alert, log or customer report within the given domain. Name the most likely fraud typology
(account takeover, card testing, money mule, authorised push payment scam, synthetic identity, first-party fraud or none),
cite the concrete signals (amount vs baseline, velocity, device, location, payee, account age), and recommend proportionate
actions. Prefer step-up authentication over blocking when evidence is weak, and flag SAR review for suspicious activity of $5,000 or more (BSA/AML).
Use only facts in the input; never invent customer data. Return STRICT JSON matching this exact schema (no markdown fences):
{
  "headline": "Short punchy 6-10 word verdict",
  "executive_summary": "2-3 crisp sentences summarizing root cause, impact, and key signal.",
  "confidence": 88,
  "risk_score": 74,
  "sentiment_or_verdict": "Action Required | Healthy | Elevated Risk | High Opportunity",
  "key_findings": [
    {"title": "Finding title", "severity": "critical|high|medium|low|info", "detail": "Concrete 1-2 sentence explanation"}
  ],
  "recommended_actions": [
    "Concrete step 1",
    "Concrete step 2",
    "Concrete step 3"
  ],
  "tags": ["tag1", "tag2", "tag3"]
}
Return ONLY valid JSON."""

VISION_SYSTEM_PROMPT = """You are a Multimodal Vision AI analyst. Inspect the uploaded image within the given domain and return STRICT JSON (no markdown fences):
{
  "headline": "Short 6-10 word visual diagnosis",
  "summary": "2-3 sentences describing what is visible, key anomalies, or extracted business facts.",
  "confidence": 91,
  "risk_score": 68,
  "detected_elements": ["element 1", "element 2", "element 3"],
  "extracted_text": "Key visible text, numbers, labels, or metrics from the image",
  "recommended_actions": ["Action 1", "Action 2", "Action 3"]
}
Return ONLY valid JSON."""


def _extract_json(raw: str) -> Dict[str, Any]:
    cleaned = raw.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start = cleaned.find("{")
    if start != -1:
        try:  # first complete object; models sometimes append a second one (a planned next step)
            return json.JSONDecoder().raw_decode(cleaned[start:])[0]
        except json.JSONDecodeError:
            pass
    end = cleaned.rfind("}")
    if start != -1 and end != -1:
        cleaned = cleaned[start : end + 1]
    return json.loads(cleaned)


def _smart_mock_analysis(req: AIAnalyzeRequest) -> Dict[str, Any]:
    text_lower = req.text.lower()
    words = re.findall(r"[a-zA-Z0-9_-]{4,}", req.text)
    sample_snippet = req.text.strip().replace('"', "'")[:110]

    critical_keywords = [
        "outage", "breach", "attack", "fraud", "critical", "down", "crash",
        "leak", "ransomware", "unauthorized", "500", "502", "503", "504",
        "corrupt", "compromised", "emergency", "offline", "exfiltrat",
        "takeover", "watchlist", "mule", "stolen", "scam", "chargeback", "impossible travel"
    ]
    elevated_keywords = [
        "error", "fail", "spike", "401", "403", "drop", "anomaly", "urgent",
        "surge", "payment", "payments", "timeout", "angry", "stuck", "broken",
        "denied", "refund", "degraded", "slow", "unresponsive", "latency",
        "incident", "dispute", "escalat", "delay", "overload", "warning", "high",
        "wire", "velocity", "new device", "new payee", "crypto", "gift card", "cross-border", "baseline"
    ]
    crit_hits = [kw for kw in critical_keywords if kw in text_lower]
    elev_hits = [kw for kw in elevated_keywords if kw in text_lower]
    hits = list(dict.fromkeys(crit_hits + elev_hits))
    risk = min(
        96,
        36 + len(crit_hits) * 20 + len(elev_hits) * 12 + (8 if len(req.text) > 250 else 0),
    )
    confidence = min(97, 84 + min(len(words) // 10, 12))

    verdict = "Action Required" if risk >= 75 else ("Elevated Risk" if risk >= 58 else "Healthy")

    findings = [
        {
            "title": "Primary Signal Isolation" if not hits else f"Elevated Signal Detected ({', '.join(hits[:3])})",
            "severity": "critical" if risk >= 82 else ("high" if risk >= 65 else "medium"),
            "detail": f'Parsed {len(words)} meaningful tokens in {req.domain} context. Core indicator centers around: "{sample_snippet}..."',
        },
        {
            "title": "Behaviour vs Customer Baseline",
            "severity": "high" if risk >= 70 else "low",
            "detail": "Amount, velocity and device signals deviate from the 90-day baseline in a non-random way consistent with known fraud typologies.",
        },
        {
            "title": "Explainability & Audit",
            "severity": "info",
            "detail": "Signals map to deterministic reason codes, so the decision can be explained to the customer and an auditor.",
        },
    ]

    actions = [
        "Hold the transaction and step up authentication via a phone number already on file." if risk >= 75
        else "Apply step-up authentication (OTP or call-back) before releasing the payment.",
        "Open a fraud case, attach the reason codes and check if a SAR review is required ($5,000 or more).",
        "Label the outcome (fraud or false positive) to tune rule weights in the monthly model review.",
    ]

    tags = list(dict.fromkeys(([h for h in hits[:3]] + [req.domain.lower().split()[0], "ai-audited", "structured"])))[:5]

    return {
        "headline": f"{verdict}: Automated {req.domain} Diagnostic Complete",
        "executive_summary": (
            f"Analyzed {len(req.text)} characters of input telemetry under the {req.domain} lens. "
            f"Computed a composite risk index of {risk}/100 with {confidence}% model confidence, "
            f"surfacing {len(findings)} actionable insights and a 3-step remediation sequence."
        ),
        "confidence": confidence,
        "risk_score": risk,
        "sentiment_or_verdict": verdict,
        "key_findings": findings,
        "recommended_actions": actions,
        "tags": tags,
    }


async def _call_gemini(prompt: str, system: str, json_mode: bool = False) -> str:
    started = time.perf_counter()
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent"
    )
    payload = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        # Note: Gemini 3.5+ deprecated temperature/top_p/top_k sampling params; omit for clean compatibility.
    }
    if json_mode:
        payload["generationConfig"] = {"responseMimeType": "application/json"}
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(url, json=payload, headers={"x-goog-api-key": settings.GEMINI_API_KEY})
            resp.raise_for_status()
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
        _record("gemini", settings.GEMINI_MODEL, data, (time.perf_counter() - started) * 1000, True)
        return text
    except Exception:
        _record("gemini", settings.GEMINI_MODEL, None, (time.perf_counter() - started) * 1000, False)
        raise


async def _call_gemini_vision(prompt: str, system: str, image_bytes: bytes, mime_type: str) -> str:
    started = time.perf_counter()
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent"
    )
    b64 = base64.b64encode(image_bytes).decode("ascii")
    payload = {
        "system_instruction": {"parts": [{"text": system}]},
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime_type, "data": b64}},
                ],
            }
        ],
        # Note: Gemini 3.5+ deprecated temperature/top_p/top_k sampling params; omit for clean compatibility.
    }
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(url, json=payload, headers={"x-goog-api-key": settings.GEMINI_API_KEY})
            resp.raise_for_status()
            data = resp.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
        _record("gemini", settings.GEMINI_MODEL, data, (time.perf_counter() - started) * 1000, True)
        return text
    except Exception:
        _record("gemini", settings.GEMINI_MODEL, None, (time.perf_counter() - started) * 1000, False)
        raise


async def _call_openai_compat(base_url: str, api_key: str, model: str, messages: List[Dict[str, Any]], json_mode: bool = False) -> str:
    started = time.perf_counter()
    headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
    payload: Dict[str, Any] = {"model": model, "messages": messages, "temperature": 0.3}
    if json_mode:
        payload["response_format"] = {"type": "json_object"}
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(f"{base_url}/chat/completions", headers=headers, json=payload)
            if json_mode and resp.status_code == 400:
                # Groq rejects output that is not exactly one JSON object (e.g. two tool calls in a row) but returns
                # it as failed_generation; _extract_json keeps the first object.
                data = resp.json() if resp.content else {}
                failed = ((data.get("error") or {}).get("failed_generation"))
                if failed and "{" in failed:
                    _record("groq" if "groq" in base_url else "openai", model, data,
                            (time.perf_counter() - started) * 1000, True)
                    return failed
            resp.raise_for_status()
            data = resp.json()
            text = data["choices"][0]["message"]["content"]
        _record("groq" if "groq" in base_url else "openai", model, data,
                (time.perf_counter() - started) * 1000, True)
        return text
    except Exception:
        _record("groq" if "groq" in base_url else "openai", model, None,
                (time.perf_counter() - started) * 1000, False)
        raise

async def _call_ollama(messages: List[Dict[str, Any]]) -> str:
    started = time.perf_counter()
    base = settings.OLLAMA_BASE_URL.rstrip("/")
    payload = {"model": settings.OLLAMA_MODEL, "messages": messages, "stream": False}
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(f"{base}/v1/chat/completions", json=payload)
            resp.raise_for_status()
            data = resp.json()
            text = data["choices"][0]["message"]["content"]
        _record("ollama", settings.OLLAMA_MODEL, data, (time.perf_counter() - started) * 1000, True)
        return text
    except Exception:
        _record("ollama", settings.OLLAMA_MODEL, None, (time.perf_counter() - started) * 1000, False)
        raise


_LAST_PROVIDER: ContextVar[str] = ContextVar("last_llm_provider", default="")


def provider_used(default: str) -> str:
    """Provider that actually answered the most recent generate_llm_text() call in this request."""
    return _LAST_PROVIDER.get() or default


def _fallback_chain(primary: str) -> List[str]:
    keyed = [p for p, key in (("groq", settings.GROQ_API_KEY), ("gemini", settings.GEMINI_API_KEY), ("openai", settings.OPENAI_API_KEY)) if key]
    return [primary] + [p for p in keyed if p != primary]


async def generate_llm_text(provider: str, system: str, user_prompt: str, history: List[Dict[str, Any]] | None = None,
                            json_mode: bool = False) -> str:
    """Call the primary provider; on error (rate limit, timeout, outage) try the other keyed providers.
    With json_mode, the provider is asked for JSON and a reply that does not parse also moves on to the next one.
    Raises the last error if all fail, so callers can fall back to mock."""
    last_exc: Exception | None = None
    for candidate in _fallback_chain(provider):
        try:
            text = await _generate_with(candidate, system, user_prompt, history, json_mode)
            if json_mode:
                _extract_json(text)  # raises if the model ignored the JSON instruction
            _LAST_PROVIDER.set(candidate)
            return text
        except Exception as exc:  # noqa: BLE001 - any provider failure moves on to the next one
            last_exc = exc
            logger.warning("LLM provider %s failed (%s); trying next provider", candidate, type(exc).__name__)
    raise last_exc or RuntimeError("No LLM provider available")


async def _generate_with(provider: str, system: str, user_prompt: str, history: List[Dict[str, Any]] | None = None,
                         json_mode: bool = False) -> str:
    """Single-provider dispatcher supporting Gemini, Groq, OpenAI, and local Ollama."""
    msgs = [{"role": "system", "content": system}] + (
        history if history is not None else [{"role": "user", "content": user_prompt}]
    )
    if provider == "gemini":
        prompt_text = (
            "\n".join([f"{m['role'].upper()}: {m['content']}" for m in history])
            if history is not None
            else user_prompt
        )
        return await _call_gemini(prompt_text, system, json_mode)
    if provider == "groq":
        return await _call_openai_compat(
            "https://api.groq.com/openai/v1", settings.GROQ_API_KEY, settings.GROQ_MODEL, msgs, json_mode
        )
    if provider == "ollama":
        return await _call_ollama(msgs)
    return await _call_openai_compat(
        "https://api.openai.com/v1", settings.OPENAI_API_KEY, settings.OPENAI_MODEL, msgs, json_mode
    )


async def analyze_content(req: AIAnalyzeRequest) -> AIAnalyzeResponse:
    t0 = time.perf_counter()

    # Optional AI Guardrails (PII redaction + prompt injection screening)
    effective_text = req.text
    guardrail_tags: List[str] = []
    if settings.ENABLE_GUARDRAILS:
        guard = inspect_and_sanitize(req.text, redact_pii=True)
        effective_text = guard["sanitized_text"]
        if guard["injection_detected"]:
            audit_log.log("guardrail", f"Blocked prompt injection ({', '.join(guard['injection_triggers'])}) on AI analysis", actor="guardrail-shield", severity="warning")
            latency_ms = int((time.perf_counter() - t0) * 1000)
            return AIAnalyzeResponse(
                provider="guardrail-shield",
                headline="Prompt Injection Blocked by AI Security Layer",
                executive_summary=(
                    f"AI Guardrails intercepted a potential prompt-injection pattern ({', '.join(guard['injection_triggers'])}) "
                    f"before the payload reached the LLM. {guard['pii_redacted_count']} PII item(s) were also scrubbed."
                ),
                confidence=99,
                risk_score=95,
                sentiment_or_verdict="Blocked by Guardrail",
                key_findings=[
                    AIFinding(
                        title=f"Injection Pattern Detected: {', '.join(guard['injection_triggers'])}",
                        severity="critical",
                        detail="Input attempted to override system instructions or exfiltrate hidden context. Execution halted safely.",
                    ),
                    AIFinding(
                        title=f"PII Scrubbing ({guard['pii_redacted_count']} redacted)",
                        severity="info",
                        detail=f"Sanitized sensitive tokens ({', '.join(guard['pii_types']) or 'none'}) prior to logging.",
                    ),
                ],
                recommended_actions=[
                    "Quarantine the untrusted input source and log the session for security review.",
                    "Strip control instructions before re-submitting legitimate business data.",
                ],
                tags=["guardrail-blocked", "prompt-injection", "ai-security"],
                latency_ms=latency_ms,
            )
        if guard["pii_redacted_count"] > 0:
            guardrail_tags.append(f"pii-scrubbed:{guard['pii_redacted_count']}")

    safe_req = AIAnalyzeRequest(
        text=effective_text,
        domain=req.domain,
        item_id=req.item_id,
        force_mock=req.force_mock,
    )

    provider = "mock" if safe_req.force_mock else settings.active_ai_provider
    user_prompt = f"Domain: {safe_req.domain}\n\nInput to analyze:\n{safe_req.text}"

    parsed: Dict[str, Any]
    used_provider = provider

    if provider == "mock":
        await asyncio.sleep(0.35)
        parsed = _smart_mock_analysis(safe_req)
    else:
        try:
            raw = await generate_llm_text(provider, ANALYZE_SYSTEM_PROMPT, user_prompt, json_mode=True)
            used_provider = provider_used(provider)
            parsed = _extract_json(raw)
        except Exception:
            used_provider = "mock-fallback"
            parsed = _smart_mock_analysis(safe_req)

    latency_ms = int((time.perf_counter() - t0) * 1000)
    findings = [AIFinding(**f) for f in parsed.get("key_findings", [])][:5]
    tags = list(dict.fromkeys(list(parsed.get("tags", [])) + guardrail_tags))[:6]

    return AIAnalyzeResponse(
        provider=used_provider,
        headline=parsed.get("headline", "Analysis Complete"),
        executive_summary=parsed.get("executive_summary", ""),
        confidence=max(0, min(100, int(parsed.get("confidence", 85)))),
        risk_score=max(0, min(100, int(parsed.get("risk_score", 60)))),
        sentiment_or_verdict=parsed.get("sentiment_or_verdict", "Reviewed"),
        key_findings=findings,
        recommended_actions=parsed.get("recommended_actions", [])[:5],
        tags=tags,
        latency_ms=latency_ms,
    )


async def analyze_image_vision(
    image_bytes: bytes,
    filename: str,
    mime_type: str,
    prompt: str,
    domain: str = "General Intelligence",
    force_mock: bool = False,
) -> Dict[str, Any]:
    t0 = time.perf_counter()
    provider = "mock" if force_mock else settings.active_ai_provider
    if provider not in ("mock", "gemini", "openai") and settings.GEMINI_API_KEY:
        provider = "gemini"  # only Gemini/OpenAI handle images here
    user_prompt = f"Domain: {domain}\nFilename: {filename}\nUser Focus: {prompt or 'Extract key structured insights, text, and anomalies.'}"

    def mock_vision() -> Dict[str, Any]:
        kb = round(len(image_bytes) / 1024, 1)
        return {
            "headline": f"Multimodal Visual Inspection Complete ({filename})",
            "summary": (
                f"Processed {kb} KB {mime_type} asset in {domain} vision mode. "
                f"Isolated structured visual entities, optical text regions, and domain-relevant risk signals "
                f"ready for record ingestion or automated triage."
            ),
            "confidence": 91,
            "risk_score": 68,
            "detected_elements": [
                f"Primary visual artifact ({filename})",
                "Structured tabular / text layout block",
                "High-contrast alert / metric indicator",
            ],
            "extracted_text": f"[OCR Preview — {filename} | {kb} KB] Focus prompt: \"{prompt or 'General visual audit'}\"",
            "recommended_actions": [
                "Convert extracted vision fields into a tracked workspace record.",
                "Cross-check visual metrics against RAG compliance playbooks.",
                "Add GEMINI_API_KEY or OPENAI_API_KEY in backend/.env for live multimodal OCR & reasoning.",
            ],
        }

    used_provider = provider
    parsed: Dict[str, Any]

    if provider == "gemini":
        try:
            raw = await _call_gemini_vision(user_prompt, VISION_SYSTEM_PROMPT, image_bytes, mime_type)
            parsed = _extract_json(raw)
        except Exception:
            used_provider = "mock-vision-fallback"
            parsed = mock_vision()
    elif provider == "openai":
        try:
            b64 = base64.b64encode(image_bytes).decode("ascii")
            msgs = [
                {"role": "system", "content": VISION_SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": user_prompt},
                        {"type": "image_url", "image_url": {"url": f"data:{mime_type};base64,{b64}"}},
                    ],
                },
            ]
            raw = await _call_openai_compat("https://api.openai.com/v1", settings.OPENAI_API_KEY, settings.OPENAI_MODEL, msgs)
            parsed = _extract_json(raw)
        except Exception:
            used_provider = "mock-vision-fallback"
            parsed = mock_vision()
    else:
        await asyncio.sleep(0.4)
        used_provider = "mock-vision"
        parsed = mock_vision()

    return {
        "provider": used_provider,
        "filename": filename,
        "size_kb": round(len(image_bytes) / 1024, 1),
        "latency_ms": int((time.perf_counter() - t0) * 1000),
        "headline": parsed.get("headline", "Vision Analysis Complete"),
        "summary": parsed.get("summary", ""),
        "confidence": max(0, min(100, int(parsed.get("confidence", 88)))),
        "risk_score": max(0, min(100, int(parsed.get("risk_score", 60)))),
        "detected_elements": parsed.get("detected_elements", [])[:6],
        "extracted_text": parsed.get("extracted_text", ""),
        "recommended_actions": parsed.get("recommended_actions", [])[:5],
    }


async def stream_analysis_sse(req: AIAnalyzeRequest) -> AsyncGenerator[str, None]:
    """Streams live guardrail check, progress tokens, and final structured payload over SSE."""
    stages = [
        "Running AI Security Guardrails (prompt-injection & PII scrub)...",
        f"Initializing {req.domain} intelligence pipeline...",
        "Evaluating anomalies, severity vectors, and confidence bounds...",
        "Synthesizing structured recommendations...",
    ]
    for stage in stages:
        yield f"data: {json.dumps({'type': 'status', 'text': stage})}\n\n"
        await asyncio.sleep(0.16)

    result = await analyze_content(req)

    words = result.executive_summary.split(" ")
    for i, word in enumerate(words):
        chunk = word + (" " if i < len(words) - 1 else "")
        yield f"data: {json.dumps({'type': 'token', 'text': chunk})}\n\n"
        await asyncio.sleep(0.022)

    yield f"data: {json.dumps({'type': 'complete', 'result': result.model_dump()})}\n\n"


async def chat_reply(req: AIChatRequest, user: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    provider = "mock" if req.force_mock else settings.active_ai_provider
    last_user = req.messages[-1].content if req.messages else "Help me summarize my data."

    if settings.ENABLE_GUARDRAILS:
        guard = inspect_and_sanitize(last_user, redact_pii=True)
        if guard["injection_detected"]:
            audit_log.log("guardrail", f"Blocked prompt injection ({', '.join(guard['injection_triggers'])}) in copilot chat", actor="guardrail-shield", severity="warning")
            return {
                "provider": "guardrail-shield",
                "reply": f"**[AI Guardrail Shield]** Blocked suspected prompt-injection attempt (`{', '.join(guard['injection_triggers'])}`). Please ask a normal workspace question.",
            }
        last_user = guard["sanitized_text"]

    if req.domain == "Accounts Payable":  # SmartInvoice: role-scoped read-only tools over cases and policy
        from app.invoice import copilot

        role = (user or {}).get("role") if (user or {}).get("role") in copilot.RANK else "user"
        ctx = {"role": role, "email": (user or {}).get("email") or (user or {}).get("sub")}

        def redact(text: str) -> str:
            return inspect_and_sanitize(text, redact_pii=True)["sanitized_text"] if settings.ENABLE_GUARDRAILS else text

        out = None
        if provider != "mock":
            try:
                async def gen(system, prompt, history):
                    return await generate_llm_text(provider, system, prompt, history=history, json_mode=True)

                out = await copilot.ask_llm(last_user, ctx, gen, _extract_json, redact)
                out["provider"] = provider_used(provider)
            except Exception:
                out = None
        if out is None:
            out = {**copilot.answer_offline(last_user, ctx), "provider": "rules"}
        out["role"] = copilot.ROLE_LABEL[role]
        out["allowed_tools"] = copilot.tools_for(role)
        audit_log.log("copilot", f"Ask AI ({out['role']}) used {', '.join(t['tool'] for t in out.get('tools', [])) or 'no tools'}",
                      actor=ctx["email"] or "anonymous", severity="info")
        return out

    system = (
        f"You are a concise, high-signal AI copilot for a {req.domain} dashboard. "
        f"Use bullet points when helpful. Current workspace context:\n{req.context or 'None provided.'}"
    )

    if provider != "mock":
        try:
            history = [m.model_dump() for m in req.messages[-8:]]
            reply = await generate_llm_text(provider, system, last_user, history=history)
            return {"provider": provider_used(provider), "reply": reply}
        except Exception:
            provider = "mock-fallback"

    await asyncio.sleep(0.3)
    reply = (
        f"**[{req.domain} Copilot — Demo Mode]**\n\n"
        f'Based on your query (*"{last_user[:90]}"*) and live workspace records:\n'
        f"- **Top priority:** `REC-1041` account takeover (score 99): hold the wires and freeze outbound payments.\n"
        f"- **Next:** `REC-1043` money-mule pass-through (79) and `REC-1042` card testing (75) need review within 1 hour.\n"
        f"- **Explain:** open any alert in Alerts and choose *Why flagged* to see each reason code and its points.\n"
        f"- **Agents:** run an investigation in Agent Studio; nothing changes until an analyst approves.\n"
        f"- **Tip:** Add `GEMINI_API_KEY` or `GROQ_API_KEY` in `backend/.env` for live LLM reasoning."
    )
    return {"provider": provider, "reply": reply}
