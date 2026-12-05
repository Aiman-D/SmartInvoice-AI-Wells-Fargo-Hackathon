import csv
import io
import json
from collections import Counter
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, HTTPException, UploadFile, File, Depends
from app.services.audit import audit_log
from app.core.security import require_roles_if_rbac

from app.core.config import settings
from app.models.schemas import Item, ItemCreate, ItemUpdate, DashboardMetrics, MetricPoint
from app.services.store import store
from app.core.mock_data import TREND_SERIES

router = APIRouter(tags=["Records & Metrics"])


def _actor_email(actor) -> str:
    return (actor.get("email") or actor.get("sub") or "anonymous") if isinstance(actor, dict) else "anonymous"


async def _emit_live_event(severity: str, title: str, message: str):
    if not settings.ENABLE_LIVE_FEED:
        return
    try:
        from app.api.ws import ws_manager
        await ws_manager.broadcast({
            "type": "crud",
            "severity": severity,
            "title": title,
            "message": message,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })
    except Exception:
        pass


@router.get("/items", response_model=List[Item])
async def list_items(
    search: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
    submitted_by: Optional[str] = None,
):
    items = store.list_items()
    if search:
        q = search.lower()
        items = [
            i for i in items
            if q in i.title.lower()
            or q in i.summary.lower()
            or q in i.category.lower()
            or any(q in t.lower() for t in i.tags)
        ]
    if status and status != "all":
        items = [i for i in items if i.status == status]
    if priority and priority != "all":
        items = [i for i in items if i.priority == priority]
    if submitted_by:
        sb = submitted_by.lower()
        items = [i for i in items if (i.submitted_by or "").lower() == sb]
    return items


@router.get("/items/{item_id}", response_model=Item)
async def get_item(item_id: str):
    item = store.get_item(item_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"Record {item_id} not found")
    return item


@router.post("/items", response_model=Item, status_code=201)
async def create_item(payload: ItemCreate):
    item = store.create_item(payload)
    await _emit_live_event(item.priority, f"Record Created ({item.id})", f"{item.title} [score {item.score}/100]")
    return item


@router.put("/items/{item_id}", response_model=Item)
async def update_item(item_id: str, payload: ItemUpdate, _actor=Depends(require_roles_if_rbac("company", "admin"))):
    updated = store.update_item(item_id, payload)
    if not updated:
        raise HTTPException(status_code=404, detail=f"Record {item_id} not found")
    changes = ", ".join(f"{k}={v}" for k, v in payload.model_dump(exclude_unset=True).items() if k not in ("metadata", "summary"))
    audit_log.log("records", f"Updated {item_id}: {changes or 'details'}", actor=_actor_email(_actor), severity="info")
    await _emit_live_event("info", f"Record Updated ({updated.id})", f"{updated.title} -> status: {updated.status}")
    return updated


@router.delete("/items/{item_id}")
async def delete_item(item_id: str, _actor=Depends(require_roles_if_rbac("company", "admin"))):
    deleted = store.delete_item(item_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Record {item_id} not found")
    audit_log.log("records", f"Deleted {item_id}", actor=_actor_email(_actor), severity="warning")
    await _emit_live_event("warning", f"Record Deleted ({item_id})", f"Removed record {item_id} from workspace")
    return {"deleted": True, "id": item_id}


@router.post("/items/reset", response_model=List[Item])
async def reset_demo_data(_actor=Depends(require_roles_if_rbac("admin"))):
    items = store.reset()
    audit_log.log("records", f"Reset demo data to {len(items)} seed records", actor=_actor_email(_actor), severity="warning")
    await _emit_live_event("info", "Demo Reset", f"Restored {len(items)} baseline records")
    return items


@router.get("/metrics", response_model=DashboardMetrics)
async def get_metrics():
    items = store.list_items()
    total = len(items)
    critical = sum(1 for i in items if i.priority == "critical" or i.status == "flagged")
    avg_score = round(sum(i.score for i in items) / total, 1) if total else 0.0
    resolved = sum(1 for i in items if i.status == "resolved")
    resolved_rate = round((resolved / total) * 100, 1) if total else 0.0

    cat_counts = Counter(i.category for i in items)
    by_category = [MetricPoint(label=k, value=v) for k, v in cat_counts.most_common(6)]
    trend = [MetricPoint(**pt) for pt in TREND_SERIES]

    return DashboardMetrics(
        total_records=total,
        critical_count=critical,
        avg_score=avg_score,
        resolved_rate=resolved_rate,
        trend=trend,
        by_category=by_category,
    )


@router.post("/upload")
async def upload_file(file: UploadFile = File(...)):
    """Ingests CSV, JSON, or plain text/log files for instant demo population or AI inspection."""
    raw_bytes = await file.read()
    text = raw_bytes.decode("utf-8", errors="replace")
    filename = file.filename or "upload.txt"
    imported: List[Item] = []

    if filename.lower().endswith(".csv"):
        reader = csv.DictReader(io.StringIO(text))
        to_create: List[ItemCreate] = []
        for idx, row in enumerate(reader):
            if idx >= 25:
                break
            title = row.get("title") or row.get("name") or next(iter(row.values()), f"CSV Row {idx + 1}")
            to_create.append(
                ItemCreate(
                    title=str(title)[:140],
                    category=str(row.get("category") or "Imported CSV")[:60],
                    priority=row.get("priority") if row.get("priority") in {"low", "medium", "high", "critical"} else "medium",
                    status=row.get("status") if row.get("status") in {"open", "in_progress", "resolved", "flagged"} else "open",
                    score=int(row["score"]) if str(row.get("score", "")).isdigit() else 75,
                    owner=str(row.get("owner") or "Import Bot")[:60],
                    summary=str(row.get("summary") or json.dumps(row))[:500],
                    tags=["csv-import"],
                )
            )
        imported = store.bulk_create(to_create)

    elif filename.lower().endswith(".json"):
        data = json.loads(text)
        rows = data if isinstance(data, list) else [data]
        to_create = []
        for idx, row in enumerate(rows[:25]):
            if isinstance(row, dict):
                to_create.append(
                    ItemCreate(
                        title=str(row.get("title") or row.get("name") or f"JSON Record {idx + 1}")[:140],
                        category=str(row.get("category") or "Imported JSON")[:60],
                        priority="high" if idx == 0 else "medium",
                        summary=str(row.get("summary") or json.dumps(row))[:500],
                        tags=["json-import"],
                    )
                )
        imported = store.bulk_create(to_create)

    if imported:
        await _emit_live_event("success", "Bulk File Ingested", f"Imported {len(imported)} records from {filename}")

    return {
        "filename": filename,
        "bytes": len(raw_bytes),
        "imported_count": len(imported),
        "preview_text": text[:4000],
        "items": [i.model_dump() for i in imported],
    }
