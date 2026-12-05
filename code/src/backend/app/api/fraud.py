from typing import Any, Dict

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.services.fraud_engine import DEFAULT_FEATURES, score_transaction
from app.services.store import store
from app.services.audit import audit_log

router = APIRouter(prefix="/fraud", tags=["Explainable Fraud Scoring"])


class ScoreRequest(BaseModel):
    features: Dict[str, Any] = Field(default_factory=dict, description="Transaction features; missing keys use safe defaults")


@router.get("/features")
def feature_schema():
    """Feature names and defaults the engine understands (used by the Risk Simulator UI)."""
    return {"defaults": DEFAULT_FEATURES}


@router.post("/score")
def score(payload: ScoreRequest):
    """Score one transaction. Deterministic: same input, same score, with a reason code for every point."""
    return score_transaction(payload.features)


@router.get("/explain/{item_id}")
def explain(item_id: str):
    """Re-score a stored alert from its `metadata.features` so analysts can see why it was flagged."""
    item = store.get_item(item_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"{item_id} not found")
    features = (item.metadata or {}).get("features")
    if not features:
        raise HTTPException(status_code=422, detail=f"{item_id} has no transaction features to explain")
    return {"item_id": item.id, "stored_score": item.score, **score_transaction(features)}


# --- Batch scoring & model performance -------------------------------------------------------
import json  # noqa: E402
from functools import lru_cache  # noqa: E402

from fastapi import File, Form, UploadFile  # noqa: E402
from fastapi.responses import Response  # noqa: E402

from app.services.synthetic_txns import generate_rows, sample_csv  # noqa: E402
from app.services.txn_batch import FIELDS, confusion, score_csv  # noqa: E402

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
DEFAULT_THRESHOLD = 40  # engine bands: 40+ = step-up auth or stronger


@router.get("/sample.csv")
def download_sample():
    """Labelled synthetic transactions (~2,200 rows) for demos and benchmarking."""
    return Response(
        content=sample_csv(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="sentinel_sample_transactions.csv"'},
    )


@router.post("/batch")
async def batch_score(
    file: UploadFile | None = File(default=None),
    mapping: str = Form(default=""),
    threshold: int = Form(default=DEFAULT_THRESHOLD),
    use_sample: bool = Form(default=False),
):
    """Score every row of a transaction CSV. Columns are matched automatically; pass `mapping`
    (JSON {field: header}) to override. Returns the top 500 rows, counts, and metrics if a label column exists."""
    if use_sample:
        content = sample_csv().encode()
        filename = "sentinel_sample_transactions.csv"
    elif file is not None:
        content = await file.read()
        filename = file.filename or "upload.csv"
        if len(content) > MAX_UPLOAD_BYTES:
            raise HTTPException(status_code=413, detail="File is larger than 5 MB. Upload a sample of the data.")
    else:
        raise HTTPException(status_code=422, detail="Upload a CSV file or set use_sample=true.")

    try:
        overrides = json.loads(mapping) if mapping else None
        if overrides is not None and not isinstance(overrides, dict):
            raise ValueError("mapping must be a JSON object")
        result = score_csv(content, overrides, max(0, min(99, threshold)))
    except (ValueError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    audit_log.log(
        "model",
        f"Batch-scored {result['row_count']} transactions from {filename} with rules-v1: {result['flagged']} alerts at threshold {result['threshold']}"
        + (f", recall {result['metrics']['recall']:.0%}, precision {result['metrics']['precision']:.0%}" if result.get("metrics") else ""),
        actor="fraud-engine",
        severity="info",
    )
    return {"filename": filename, "fields": FIELDS, **result}


@lru_cache(maxsize=1)
def _benchmark():
    result = score_csv(sample_csv().encode(), None, DEFAULT_THRESHOLD)
    types = [r["fraud_type"] for r in generate_rows()]
    return result, types


@router.get("/performance")
def performance(threshold: int = DEFAULT_THRESHOLD):
    """Detection performance of the rules engine on the labelled synthetic benchmark."""
    result, types = _benchmark()
    ev = result["evaluation"]
    t = max(0, min(99, threshold))
    by_type: Dict[str, Dict[str, int]] = {}
    for ftype, s, y in zip(types, ev["scores"], ev["labels"]):
        if y:
            d = by_type.setdefault(ftype, {"total": 0, "caught": 0})
            d["total"] += 1
            d["caught"] += int(s >= t)
    return {
        "dataset": "Synthetic labelled benchmark (fraud-enriched)",
        "rows": result["row_count"],
        "fraud_rows": sum(ev["labels"]),
        "metrics": confusion(ev["scores"], ev["labels"], ev["amounts"], t),
        "by_type": by_type,
        "evaluation": ev,
        "types": types,
    }
