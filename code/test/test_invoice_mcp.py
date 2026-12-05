"""Offline tests for the SmartInvoice MCP JSON-RPC endpoint and stdio handler."""
import json
from app.invoice import copilot
from app.invoice.mcp_server import PROTOCOL_VERSION, SERVER_INFO, handle


def _headers(client, role):
    response = client.post("/api/auth/demo-switch", json={"role": role})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def _rpc(client, method, params=None, role="user", request_id=1):
    body = {"jsonrpc": "2.0", "id": request_id, "method": method}
    if params is not None:
        body["params"] = params
    return client.post("/api/mcp", json=body, headers=_headers(client, role))


def test_initialize_and_stdio_handler():
    response = handle(
        {"jsonrpc": "2.0", "id": 1, "method": "initialize",
         "params": {"protocolVersion": "2025-03-26"}},
        {"role": "user", "email": "processor@example.com"},
    )
    assert response["result"]["serverInfo"] == SERVER_INFO
    assert response["result"]["protocolVersion"] == "2025-03-26"
    assert response["result"]["capabilities"] == {"tools": {"listChanged": False}}

    init = handle({"jsonrpc": "2.0", "id": 2, "method": "initialize"}, {"role": "user"})
    assert init["result"]["protocolVersion"] == PROTOCOL_VERSION
    listed = handle({"jsonrpc": "2.0", "id": 3, "method": "tools/list"}, {"role": "user"})
    assert {tool["name"] for tool in listed["result"]["tools"]} == {
        "list_cases", "case_detail", "search_policy",
    }


def test_tools_list_is_role_scoped_and_read_only(client):
    user = _rpc(client, "tools/list").json()["result"]["tools"]
    company = _rpc(client, "tools/list", role="company").json()["result"]["tools"]
    admin = _rpc(client, "tools/list", role="admin").json()["result"]["tools"]
    assert {tool["name"] for tool in user} == {"list_cases", "case_detail", "search_policy"}
    assert "vendor_risk" in {tool["name"] for tool in company}
    assert {tool["name"] for tool in admin} == set(copilot.TOOLS)
    assert all(tool["annotations"]["readOnlyHint"] is True for tool in admin)
    assert all(tool["annotations"]["destructiveHint"] is False for tool in admin)


def test_tool_calls_redact_and_enforce_role(client):
    policy = _rpc(
        client, "tools/call",
        {"name": "search_policy", "arguments": {"query": "vendor bank change"}},
    ).json()["result"]
    assert "AP-POL-4.3" in policy["content"][0]["text"]
    assert policy["structuredContent"]["clauses"]

    denied = _rpc(client, "tools/call", {"name": "audit_log", "arguments": {}}, role="user").json()["result"]
    assert denied["isError"] is True
    assert "cannot see" in denied["content"][0]["text"]

    verified = _rpc(client, "tools/call", {"name": "verify_audit", "arguments": {}}, role="admin").json()["result"]
    assert verified["structuredContent"]["ok"] is True


def test_tool_result_text_redacts_pii_and_call_is_audited(client, monkeypatch):
    from app.services.audit import audit_log

    monkeypatch.setattr(copilot, "run_tool", lambda *args: {"contact": "ap@example.com"})
    response = _rpc(
        client, "tools/call", {"name": "verify_audit", "arguments": {}}, role="admin",
    ).json()["result"]
    assert "[REDACTED_EMAIL]" in response["content"][0]["text"]
    assert "ap@example.com" not in response["content"][0]["text"]
    assert any(
        event["category"] == "mcp" and "verify_audit by" in event["action"]
        for event in audit_log.list_events()
    )


def test_json_rpc_errors_and_notifications(client):
    unknown = _rpc(client, "made_up_method").json()
    assert unknown["error"]["code"] == -32601

    bad_request = client.post("/api/mcp", json={"jsonrpc": "1.0", "id": 2, "method": "ping"},
                              headers=_headers(client, "user")).json()
    assert bad_request["error"]["code"] == -32600
    invalid_params = _rpc(client, "tools/call", {"name": "search_policy", "arguments": {}}).json()
    assert invalid_params["error"]["code"] == -32602

    batch = client.post(
        "/api/mcp",
        json=[
            {"jsonrpc": "2.0", "id": 3, "method": "ping"},
            {"jsonrpc": "2.0", "method": "notifications/initialized"},
        ],
        headers=_headers(client, "user"),
    )
    assert batch.status_code == 200 and batch.json() == [{"jsonrpc": "2.0", "id": 3, "result": {}}]

    response = client.post(
        "/api/mcp",
        json={"jsonrpc": "2.0", "method": "notifications/initialized"},
        headers=_headers(client, "user"),
    )
    assert response.status_code == 202 and not response.content


def test_mcp_requires_bearer_token(client):
    response = client.post("/api/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"


def test_get_mcp_is_not_supported(client):
    response = client.get("/api/mcp", headers=_headers(client, "user"))
    # 405 from the API router; 404 in Docker, where the SPA catch-all GET route answers first. Either way no GET.
    assert response.status_code in (404, 405)


def test_structured_content_is_redacted_too(monkeypatch):
    from app.invoice import copilot, mcp_server

    monkeypatch.setitem(copilot.TOOLS, "search_policy",
                        ("user", lambda ctx, **a: {"note": "call 202-555-0147 or jane.doe@vendor.example"}, "x"))
    out = mcp_server.handle({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                             "params": {"name": "search_policy", "arguments": {"query": "q"}}},
                            {"role": "user", "email": "u@x"})["result"]
    assert "jane.doe@vendor.example" not in out["content"][0]["text"]
    assert "jane.doe@vendor.example" not in json.dumps(out.get("structuredContent", {}))
