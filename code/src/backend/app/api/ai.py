from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.security import get_optional_user
from app.models.schemas import AIAnalyzeRequest, AIAnalyzeResponse, AIChatRequest
from app.services.ai_service import (
    analyze_content,
    analyze_image_vision,
    stream_analysis_sse,
    chat_reply,
)
from app.services.guardrails import inspect_and_sanitize

router = APIRouter(prefix="/ai", tags=["AI Copilot & Vision"])


class GuardrailRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=15000)
    redact_pii: bool = True


@router.post("/analyze", response_model=AIAnalyzeResponse)
async def ai_analyze(payload: AIAnalyzeRequest):
    return await analyze_content(payload)


@router.post("/stream")
async def ai_stream(payload: AIAnalyzeRequest):
    return StreamingResponse(
        stream_analysis_sse(payload),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/chat")
async def ai_chat(payload: AIChatRequest, user=Depends(get_optional_user)):
    # SmartInvoice answers depend on the caller's role, so that domain needs a signed-in user.
    if payload.domain == "Accounts Payable" and settings.ENABLE_AUTH and not user:
        raise HTTPException(401, "Sign in to use Ask AI")
    return await chat_reply(payload, user)


@router.post("/guardrail-check")
async def guardrail_check(payload: GuardrailRequest):
    return inspect_and_sanitize(payload.text, redact_pii=payload.redact_pii)


@router.post("/vision")
async def ai_vision(
    file: UploadFile = File(...),
    prompt: str = Form(default=""),
    domain: str = Form(default="General Intelligence"),
    force_mock: bool = Form(default=False),
):
    raw = await file.read()
    mime = file.content_type or "image/png"
    return await analyze_image_vision(
        image_bytes=raw,
        filename=file.filename or "upload.png",
        mime_type=mime,
        prompt=prompt,
        domain=domain,
        force_mock=force_mock,
    )
