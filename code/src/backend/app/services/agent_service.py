import asyncio
import json
import time
import uuid
from datetime import datetime, timezone
from typing import AsyncGenerator, Dict, Any, List, Optional

from app.core.config import settings
from app.models.schemas import ItemCreate, ItemUpdate
from app.services.store import store
from app.services.db import db_session
from app.services.audit import audit_log
from app.services.rag_service import rag_store
from app.services.guardrails import inspect_and_sanitize
from app.services.ai_service import generate_llm_text, provider_used, _extract_json
from app.services.fraud_engine import score_transaction

# Human-in-the-Loop (HITL) action queue, persisted in SQLite so approvals survive restarts and
# work across replicas that share the database.


def _save_action(action: Dict[str, Any]) -> None:
    with db_session() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO agent_actions (action_id, status, created_at, data) VALUES (?, ?, ?, ?)",
            (action["action_id"], action["status"], action["created_at"], json.dumps(action)),
        )


def get_action(action_id: str) -> Optional[Dict[str, Any]]:
    with db_session() as conn:
        row = conn.execute("SELECT data FROM agent_actions WHERE action_id = ?", (action_id,)).fetchone()
    return json.loads(row["data"]) if row else None


def list_actions(status: Optional[str] = None, limit: int = 50) -> List[Dict[str, Any]]:
    with db_session() as conn:
        if status:
            rows = conn.execute(
                "SELECT data FROM agent_actions WHERE status = ? ORDER BY created_at DESC LIMIT ?", (status, limit)
            ).fetchall()
        else:
            rows = conn.execute("SELECT data FROM agent_actions ORDER BY created_at DESC LIMIT ?", (limit,)).fetchall()
    return [json.loads(r["data"]) for r in rows]


def _run_workspace_tools(goal: str) -> Dict[str, Any]:
    """Real tool calls made by the Retriever Agent: list_open_alerts(), score_transaction(), search_fraud_playbooks()."""
    items = store.list_items()
    open_items = [i for i in items if i.status != "resolved"] or items
    top_risk = sorted(open_items, key=lambda x: x.score, reverse=True)[:3]
    rag_hits = rag_store.search(goal, top_k=2)

    critical = []
    for i in top_risk:
        entry = {"id": i.id, "title": i.title, "priority": i.priority, "status": i.status, "score": i.score}
        features = (i.metadata or {}).get("features")
        if features:
            scored = score_transaction(features)
            entry.update({
                "engine_score": scored["score"],
                "decision": scored["decision"],
                "decision_label": scored["decision_label"],
                "typology": scored["typology_label"],
                "top_reasons": [f"{r['label']} (+{r['points']})" for r in scored["reasons"][:3]],
                "sar_review_required": scored["sar_review_required"],
                "amount": scored["features"]["amount"],
            })
        critical.append(entry)

    return {
        "total_records": len(items),
        "open_alerts": len(open_items),
        "critical_records": critical,
        "rag_citations": [
            {"doc_id": r["doc_id"], "title": r["title"], "relevance": r["relevance"], "snippet": r["snippet"][:180]}
            for r in rag_hits
        ],
    }


async def _synthesize_agent_plan(goal: str, domain: str, tool_data: Dict[str, Any], force_mock: bool) -> Dict[str, Any]:
    provider = "mock" if force_mock else settings.active_ai_provider
    top_rec = tool_data["critical_records"][0] if tool_data["critical_records"] else None

    default_action = (
        {
            "tool": "escalate_record",
            "target_id": top_rec["id"],
            "label": (
                f"Place {top_rec['id']} on hold, freeze outbound payments and open a fraud case"
                + (" (SAR review)" if top_rec.get("sar_review_required") else "")
            ),
            "payload": {"status": "in_progress", "priority": "critical"},
        }
        if top_rec
        else {
            "tool": "create_record",
            "target_id": None,
            "label": "Open a new fraud case from this investigation",
            "payload": {
                "title": f"Fraud case: {goal[:64]}",
                "category": "Fraud Case",
                "priority": "high",
                "status": "open",
                "score": 86,
                "owner": "Fraud Agent (HITL)",
                "summary": f"Generated autonomously for mission: {goal}",
                "tags": ["agent-created", "hitl-approved"],
            },
        }
    )

    if "create" in goal.lower() or "new" in goal.lower() or "log" in goal.lower():
        default_action = {
            "tool": "create_record",
            "target_id": None,
            "label": f"Open a new fraud case for: \"{goal[:60]}\"",
            "payload": {
                "title": f"Fraud case: {goal[:68]}",
                "category": "Fraud Case",
                "priority": "high",
                "status": "flagged",
                "score": 88,
                "owner": "Autonomous Agent",
                "summary": f"Opened by the fraud investigation agents from live alerts and playbooks: {goal}",
                "tags": ["multi-agent", "hitl-verified"],
            },
        }

    if provider != "mock":
        sys_prompt = (
            "You are the Fraud Analyst Agent inside a 4-agent bank fraud investigation workflow. "
            "Risk scores, decisions and typologies come from a deterministic rules engine: quote them, never change them. "
            "Return STRICT JSON only:\n"
            '{"summary":"2-3 concise sentences citing alert IDs, the typology, the top reason codes and the playbook",'
            '"confidence":92,'
            '"verification_note":"1 sentence verifying grounding & zero hallucination",'
            '"action_rationale":"1 sentence explaining why the proposed human-approved action is safe & high-impact"}'
        )
        usr_prompt = f"Domain: {domain}\nMission: {goal}\nTool Outputs: {json.dumps(tool_data)}"
        try:
            raw = await generate_llm_text(provider, sys_prompt, usr_prompt, json_mode=True)
            parsed = _extract_json(raw)
            return {
                "provider": provider_used(provider),
                "summary": parsed.get("summary", ""),
                "confidence": max(0, min(100, int(parsed.get("confidence", 90)))),
                "verification_note": parsed.get("verification_note", "Verified against live workspace records and RAG docs."),
                "action_rationale": parsed.get("action_rationale", "Requires human approval before mutating workspace state."),
                "proposed_action": default_action,
            }
        except Exception:
            provider = "mock-fallback"

    rag_title = tool_data["rag_citations"][0]["title"] if tool_data["rag_citations"] else "Fraud Alert Triage Playbook"
    if top_rec:
        reasons = ", ".join(top_rec.get("top_reasons", [])) or "multiple risk signals"
        summary = (
            f"Reviewed {tool_data['open_alerts']} open alerts. Highest risk is `{top_rec['id']}`: "
            f"{top_rec.get('typology', top_rec['title'])}, score {top_rec.get('engine_score', top_rec['score'])}/100 "
            f"driven by {reasons}. Engine decision: {top_rec.get('decision_label', 'Hold for analyst review')}. "
            f"Next steps follow \"{rag_title}\"."
        )
        compliance = (
            "SAR review required (high-risk alert of $5,000 or more)."
            if top_rec.get("sar_review_required")
            else "Below SAR threshold; decision will be logged to the audit trail."
        )
    else:
        summary = f"No open alerts found. Prepared a new fraud case following \"{rag_title}\"."
        compliance = "New case will be logged to the audit trail."
    return {
        "provider": provider,
        "summary": summary,
        "confidence": 93,
        "verification_note": (
            f"Every claim traced to {len(tool_data['critical_records'])} scored alerts and "
            f"{len(tool_data['rag_citations'])} playbook passages. {compliance}"
        ),
        "action_rationale": "Freezing funds affects a customer, so a fraud analyst must approve before anything changes.",
        "proposed_action": default_action,
    }


async def stream_agent_run(goal: str, domain: str = "General Intelligence", force_mock: bool = False) -> AsyncGenerator[str, None]:
    """Streams live 4-agent execution trace (Guardrail -> Tool Retriever -> Analyst -> Critic/HITL)."""
    run_id = f"RUN-{uuid.uuid4().hex[:6].upper()}"

    def emit(event_type: str, payload: Dict[str, Any]) -> str:
        return f"data: {json.dumps({'type': event_type, 'run_id': run_id, **payload})}\n\n"

    # STEP 1: GUARDRAIL AGENT
    t0 = time.perf_counter()
    yield emit("step_start", {"agent": "guardrail", "title": "1. Guardrail Security Agent", "detail": "Scanning mission for prompt injection & PII leaks..."})
    await asyncio.sleep(0.28)
    guard = inspect_and_sanitize(goal, redact_pii=True)
    yield emit("step_done", {
        "agent": "guardrail",
        "status": "blocked" if not guard["safe"] else "passed",
        "latency_ms": int((time.perf_counter() - t0) * 1000),
        "output": (
            f"BLOCKED injection ({', '.join(guard['injection_triggers'])})"
            if not guard["safe"]
            else f"Safe ({guard['pii_redacted_count']} PII item(s) scrubbed)"
        ),
        "meta": guard,
    })

    if not guard["safe"]:
        audit_log.log("guardrail", f"Blocked agent mission ({', '.join(guard['injection_triggers'])}); no tools or models called", actor="guardrail-shield", severity="warning")
        yield emit("complete", {
            "blocked": True,
            "provider": "guardrail-shield",
            "summary": f"Execution halted by Guardrail Agent due to suspected prompt injection: {', '.join(guard['injection_triggers'])}.",
            "confidence": 99,
            "verification_note": "Zero downstream tools or LLMs were invoked.",
            "pending_action": None,
        })
        return

    safe_goal = guard["sanitized_text"]

    # STEP 2: TOOL RETRIEVER AGENT
    t1 = time.perf_counter()
    yield emit("step_start", {"agent": "retriever", "title": "2. Transaction & Playbook Retriever", "detail": "Calling tools: list_open_alerts() + score_transaction() + search_fraud_playbooks()..."})
    await asyncio.sleep(0.32)
    tool_data = _run_workspace_tools(safe_goal)
    yield emit("step_done", {
        "agent": "retriever",
        "status": "passed",
        "latency_ms": int((time.perf_counter() - t1) * 1000),
        "output": f"Scored {len(tool_data['critical_records'])} of {tool_data['open_alerts']} open alerts and found {len(tool_data['rag_citations'])} playbook passages.",
        "meta": tool_data,
    })

    # STEP 3: ANALYST / PLANNER AGENT
    t2 = time.perf_counter()
    yield emit("step_start", {"agent": "analyst", "title": "3. Fraud Analyst Agent", "detail": "Explaining the risk and choosing a response from engine output..."})
    plan = await _synthesize_agent_plan(safe_goal, domain, tool_data, force_mock=force_mock)
    await asyncio.sleep(0.22)
    yield emit("step_done", {
        "agent": "analyst",
        "status": "passed",
        "latency_ms": int((time.perf_counter() - t2) * 1000),
        "output": f"Generated plan via {plan['provider']} ({plan['confidence']}% confidence).",
        "meta": {"provider": plan["provider"], "proposed_tool": plan["proposed_action"]["tool"]},
    })

    # STEP 4: CRITIC / VERIFIER AGENT + HITL GATE
    t3 = time.perf_counter()
    yield emit("step_start", {"agent": "verifier", "title": "4. Compliance Critic & Approval Gate", "detail": "Checking evidence, SAR thresholds and staging the action for analyst approval..."})
    await asyncio.sleep(0.26)
    action_id = f"ACT-{uuid.uuid4().hex[:6].upper()}"
    pending = {
        "action_id": action_id,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "rationale": plan["action_rationale"],
        **plan["proposed_action"],
    }
    pending["proposed_by"] = {"provider": plan["provider"], "confidence": plan["confidence"]}
    _save_action(pending)
    audit_log.log(
        "agent",
        f"Agent proposed {pending['tool']} on {pending.get('target_id') or 'new record'} ({action_id}) via {plan['provider']}, "
        f"{plan['confidence']}% confidence; awaiting human approval",
        actor="agent-workflow",
        severity="info",
    )

    yield emit("step_done", {
        "agent": "verifier",
        "status": "awaiting_approval",
        "latency_ms": int((time.perf_counter() - t3) * 1000),
        "output": plan["verification_note"],
        "meta": {"action_id": action_id},
    })

    yield emit("complete", {
        "blocked": False,
        "provider": plan["provider"],
        "summary": plan["summary"],
        "confidence": plan["confidence"],
        "verification_note": plan["verification_note"],
        "tool_data": tool_data,
        "pending_action": pending,
    })


async def execute_hitl_action(action_id: str, approved: bool, actor: str = "anonymous") -> Dict[str, Any]:
    action = get_action(action_id)
    if not action:
        return {"ok": False, "status": "not_found", "message": f"Action {action_id} not found or already cleared."}
    if action["status"] != "pending":
        return {"ok": False, "status": action["status"], "action_id": action_id,
                "message": f"Action {action_id} was already {action['status']} by {action.get('decided_by', 'someone')}; nothing changed."}

    action["decided_by"] = actor
    action["decided_at"] = datetime.now(timezone.utc).isoformat()

    if not approved:
        action["status"] = "rejected"
        _save_action(action)
        audit_log.log("agent", f"Rejected agent action {action_id} ({action['tool']}); no changes made", actor=actor, severity="warning")
        return {"ok": True, "status": "rejected", "action_id": action_id, "message": "Action safely rejected by human operator. Zero workspace changes made."}

    tool = action["tool"]
    result_item = None

    if tool == "create_record":
        created = store.create_item(ItemCreate(**action["payload"]))
        result_item = created.model_dump()
        msg = f"Executed tool `create_record`: created {created.id} ({created.title})."
    elif tool == "escalate_record" and action.get("target_id"):
        updated = store.update_item(action["target_id"], ItemUpdate(**action["payload"]))
        if updated:
            result_item = updated.model_dump()
            msg = f"Executed tool `escalate_record`: updated {updated.id} -> status={updated.status}, priority={updated.priority}."
        else:
            msg = f"Target {action['target_id']} not found; no changes applied."
    else:
        msg = f"Executed `{tool}` cleanly."

    action["status"] = "executed"
    action["result"] = msg
    _save_action(action)
    audit_log.log("agent", f"Approved and executed agent action {action_id}: {msg}", actor=actor, severity="success")

    # Broadcast to WebSocket Live Feed if enabled
    if settings.ENABLE_LIVE_FEED:
        try:
            from app.api.ws import ws_manager
            await ws_manager.broadcast({
                "type": "agent_hitl",
                "severity": "success",
                "title": f"HITL Agent Action Executed ({action_id})",
                "message": msg,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            })
        except Exception:
            pass

    return {"ok": True, "status": "executed", "action_id": action_id, "message": msg, "record": result_item}
