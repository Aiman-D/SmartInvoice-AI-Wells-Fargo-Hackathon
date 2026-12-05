"""Authenticated JSON-response MCP endpoint for SmartInvoice."""
from __future__ import annotations

import json
from json import JSONDecodeError
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, Response

from app.core.security import get_optional_user
from app.invoice import copilot
from app.invoice.mcp_server import handle

router = APIRouter()


def _parse_error() -> dict:
    return {"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "Parse error"}}


@router.post("/mcp")
async def post_mcp(request: Request, user: dict | None = Depends(get_optional_user)):
    if user is None:
        raise HTTPException(
            status_code=401,
            detail="Bearer token required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    role = user.get("role") if user.get("role") in copilot.RANK else "user"
    ctx = {
        "role": role,
        "email": user.get("email") or user.get("sub") or "authenticated-user",
    }
    try:
        message: Any = await request.json()
    except (JSONDecodeError, UnicodeDecodeError):
        return JSONResponse(_parse_error(), media_type="application/json")

    if isinstance(message, list):
        if not message:
            response: Any = handle({}, ctx)
        else:
            response = [reply for item in message if (reply := handle(item, ctx)) is not None]
            if not response:
                return Response(status_code=202)
    else:
        response = handle(message, ctx)
        if response is None:
            return Response(status_code=202)

    return JSONResponse(response, media_type="application/json")
