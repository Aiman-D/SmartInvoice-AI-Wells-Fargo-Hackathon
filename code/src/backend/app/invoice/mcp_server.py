"""Plain JSON-RPC MCP server for SmartInvoice's role-scoped, read-only Ask AI tools.

The stdio entry point is intended for a local trusted user. The HTTP endpoint at
``/api/mcp`` is the role-enforced path and requires a valid Bearer JWT.
"""
from __future__ import annotations

import json
import os
import sys
from typing import Any, Optional

from app.invoice import agent, copilot
from app.services.audit import audit_log
from app.services.guardrails import inspect_and_sanitize

SERVER_INFO = {"name": "smartinvoice", "version": "1.0.0"}
PROTOCOL_VERSION = "2025-06-18"
_SUPPORTED_PROTOCOL_VERSIONS = {PROTOCOL_VERSION, "2025-03-26", "2024-11-05"}
_INSTRUCTIONS = (
    "SmartInvoice tools are read-only and scoped to the caller's role. "
    "They cannot approve, pay, or change invoices."
)


def _object_schema(properties: dict[str, dict[str, Any]], required: list[str] | None = None) -> dict:
    schema: dict[str, Any] = {
        "type": "object",
        "properties": properties,
        "additionalProperties": False,
    }
    if required:
        schema["required"] = required
    return schema


INPUT_SCHEMAS = {
    "list_cases": _object_schema({
        "classification": {"type": "string", "enum": agent.CLASSES},
        "status": {"type": "string"},
    }),
    "case_detail": _object_schema({"case": {"type": "string"}}, ["case"]),
    "search_policy": _object_schema({"query": {"type": "string"}}, ["query"]),
    "review_recommendation": _object_schema({"case": {"type": "string"}}, ["case"]),
    "payment_request": _object_schema({"case": {"type": "string"}}, ["case"]),
    "vendor_risk": _object_schema({"vendor": {"type": "string"}}),
    "audit_log": _object_schema({"case": {"type": "string"}}),
    "overrides": _object_schema({}),
    "verify_audit": _object_schema({}),
}


def _error(request_id: Any, code: int, message: str) -> dict:
    return {"jsonrpc": "2.0", "id": request_id, "error": {"code": code, "message": message}}


def _valid_arguments(name: str, arguments: dict) -> bool:
    schema = INPUT_SCHEMAS.get(name)
    if schema is None:
        return True
    properties = schema["properties"]
    if any(key not in properties for key in arguments):
        return False
    if any(key not in arguments for key in schema.get("required", [])):
        return False
    for key, value in arguments.items():
        definition = properties[key]
        if not isinstance(value, str):
            return False
        if "enum" in definition and value not in definition["enum"]:
            return False
    return True


def _audit_call(ctx: dict, name: Any) -> None:
    role = ctx.get("role") or "user"
    email = ctx.get("email") or "unknown"
    audit_log.log("mcp", f"{name} by {email} ({role})", email)


def handle(msg: dict, ctx: dict) -> Optional[dict]:
    """Handle one MCP JSON-RPC message; return None for notifications."""
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
        return _error(None, -32600, "Invalid Request")

    method = msg["method"]
    if method.startswith("notifications/") or "id" not in msg:
        return None

    request_id = msg["id"]
    if isinstance(request_id, bool) or not isinstance(request_id, (str, int, float, type(None))):
        return _error(None, -32600, "Invalid Request")
    params = msg.get("params", {})
    if not isinstance(params, dict):
        if method == "tools/call":
            _audit_call(ctx, None)
        return _error(request_id, -32602, "Invalid params")

    if method == "initialize":
        requested_version = params.get("protocolVersion")
        version = (
            requested_version
            if isinstance(requested_version, str) and requested_version in _SUPPORTED_PROTOCOL_VERSIONS
            else PROTOCOL_VERSION
        )
        return {
            "jsonrpc": "2.0",
            "id": request_id,
            "result": {
                "protocolVersion": version,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": SERVER_INFO,
                "instructions": _INSTRUCTIONS,
            },
        }
    if method == "ping":
        return {"jsonrpc": "2.0", "id": request_id, "result": {}}
    if method == "tools/list":
        tools = [
            {
                "name": name,
                "description": copilot.TOOLS[name][2],
                "inputSchema": INPUT_SCHEMAS[name],
                "annotations": {
                    "readOnlyHint": True,
                    "destructiveHint": False,
                    "openWorldHint": False,
                },
            }
            for name in copilot.tools_for(ctx.get("role") or "user")
        ]
        return {"jsonrpc": "2.0", "id": request_id, "result": {"tools": tools}}
    if method == "tools/call":
        name = params.get("name")
        _audit_call(ctx, name)
        if not isinstance(name, str) or not isinstance(params.get("arguments", {}), dict):
            return _error(request_id, -32602, "Invalid params")
        arguments = params.get("arguments", {})
        if not _valid_arguments(name, arguments):
            return _error(request_id, -32602, "Invalid params")

        result = copilot.run_tool(ctx, name, arguments)
        text = inspect_and_sanitize(json.dumps(result, default=str), redact_pii=True)["sanitized_text"]
        response_result: dict[str, Any] = {"content": [{"type": "text", "text": text}]}
        try:  # structured copy comes from the redacted text, so PII never leaves by this path either
            response_result["structuredContent"] = json.loads(text)
        except json.JSONDecodeError:
            pass
        if "denied" in result or "error" in result:
            response_result["isError"] = True
        return {"jsonrpc": "2.0", "id": request_id, "result": response_result}
    return _error(request_id, -32601, "Method not found")


def main() -> None:
    """Serve newline-delimited JSON-RPC on stdin/stdout for local MCP clients."""
    ctx = {
        "role": os.environ.get("SMARTINVOICE_MCP_ROLE", "user"),
        "email": os.environ.get("SMARTINVOICE_MCP_EMAIL"),
    }
    for line in sys.stdin:
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            response = _error(None, -32700, "Parse error")
        else:
            response = handle(message, ctx)
        if response is not None:
            sys.stdout.write(json.dumps(response, default=str) + "\n")
            sys.stdout.flush()


if __name__ == "__main__":
    main()
