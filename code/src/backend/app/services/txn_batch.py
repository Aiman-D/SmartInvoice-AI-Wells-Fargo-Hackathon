"""Batch scoring: any transaction CSV -> engine features -> explainable scores (+ metrics when labelled).

1. auto_map() matches the CSV's headers to canonical fields using aliases (override with `mapping`).
2. derive_features() builds per-customer history in time order: amount vs the customer's own average,
   velocity in the last hour, micro-authorisation bursts, first-seen device / payee, country changes.
3. Every row is scored by fraud_engine.score_transaction(), so batch results explain themselves the
   same way single alerts do.
"""
import csv
import io
import math
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from app.services.fraud_engine import score_transaction

MAX_ROWS = 20_000

# canonical field -> header aliases (compared after lower-casing and stripping non-alphanumerics)
ALIASES: Dict[str, List[str]] = {
    "transaction_id": ["transactionid", "txnid", "txid", "id", "transid", "reference", "ref"],
    "customer_id": ["customerid", "custid", "customer", "client", "user", "acct", "accountno", "accountid", "account", "accountnumber", "userid", "clientid", "cardid", "cardnumber", "nameorig"],
    "timestamp": ["timestamp", "datetime", "transactiontime", "txntime", "time", "date", "transactiondate", "createdat", "trans_date_trans_time", "transdatetranstime"],
    "amount": ["amount", "amt", "txnamount", "transactionamount", "value", "amountusd", "sum"],
    "merchant_category": ["merchantcategory", "category", "mcc", "merchanttype", "mcccategory", "merchant", "type"],
    "channel": ["channel", "paymentmethod", "method", "txntype", "transactiontype", "paymenttype"],
    "country": ["country", "location", "countrycode", "merchantcountry", "city", "state", "region"],
    "latitude": ["latitude", "lat"],
    "longitude": ["longitude", "lon", "long", "lng"],
    "device_id": ["deviceid", "device", "devicefingerprint", "ip", "ipaddress"],
    "payee_id": ["payeeid", "payee", "beneficiary", "beneficiaryid", "recipient", "recipientid", "namedest", "counterparty"],
    "account_age_days": ["accountagedays", "accountage", "tenuredays", "daysopen"],
    "failed_logins_24h": ["failedlogins24h", "failedlogins", "loginfailures"],
    "beneficiary_watchlist": ["beneficiarywatchlist", "watchlist", "watchlisted", "sanctioned"],
    "is_fraud": ["isfraud", "fraud", "label", "isfraudulent", "fraudflag", "class", "target"],
}
FIELDS = list(ALIASES.keys())

HIGH_RISK_MCC = ("crypto", "gift", "gambl", "casino", "betting", "money transfer", "wire", "transfer", "remittance", "cash")
MED_RISK_MCC = ("electronic", "travel", "airline", "jewel", "luxury", "digital")
TRUTHY = {"1", "true", "yes", "y", "t", "fraud", "fraudulent"}


def _norm(h: str) -> str:
    return re.sub(r"[^a-z0-9_]", "", h.lower()).replace("_", "")


def auto_map(headers: List[str]) -> Dict[str, Optional[str]]:
    normed = {_norm(h): h for h in headers}
    used: set = set()
    mapping: Dict[str, Optional[str]] = {}
    for field in FIELDS:
        hit = None
        for alias in [field.replace("_", "")] + [a.replace("_", "") for a in ALIASES[field]]:
            if alias in normed and normed[alias] not in used:
                hit = normed[alias]
                break
        if hit:
            used.add(hit)
        mapping[field] = hit
    return mapping


def _amount(v: Any) -> float:
    try:
        return abs(float(re.sub(r"[^0-9.\-]", "", str(v)) or 0))
    except ValueError:
        return 0.0


def _ts(v: Any) -> Optional[datetime]:
    s = str(v or "").strip()
    if not s:
        return None
    if re.fullmatch(r"\d{9,13}(\.\d+)?", s):
        n = float(s)
        return datetime.fromtimestamp(n / 1000 if n > 1e11 else n, tz=timezone.utc)
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        dt = None
        for fmt in ("%d/%m/%Y %H:%M", "%m/%d/%Y %H:%M", "%d-%m-%Y %H:%M", "%Y/%m/%d %H:%M:%S", "%d/%m/%Y", "%m/%d/%Y"):
            try:
                dt = datetime.strptime(s, fmt)
                break
            except ValueError:
                continue
        if dt is None:
            return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _haversine(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    lat1, lon1, lat2, lon2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


def _mcc_risk(category: str) -> str:
    c = category.lower()
    if any(k in c for k in HIGH_RISK_MCC):
        return "high"
    if any(k in c for k in MED_RISK_MCC):
        return "medium"
    return "low"


def _is_new(value: str, key: str, prior: List[Dict[str, Any]], ts: Optional[datetime]) -> bool:
    """New = never seen for this customer, or first seen in the last 24h (not on the customer's first day)."""
    if not value or not prior:
        return False
    seen = [h for h in prior if h[key] == value]
    if not seen:
        return True
    first_seen, first_txn = seen[0]["ts"], prior[0]["ts"]
    if ts is None or first_seen is None or first_txn is None:
        return False
    return (ts - first_seen).total_seconds() <= 86400 and (first_seen - first_txn).total_seconds() > 86400


def parse_csv(content: bytes) -> Tuple[List[str], List[Dict[str, str]]]:
    text = content.decode("utf-8-sig", errors="replace")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    headers = [h for h in (reader.fieldnames or []) if h is not None]
    rows = []
    for i, row in enumerate(reader):
        if i >= MAX_ROWS:
            break
        rows.append({k: (v or "") for k, v in row.items() if k is not None})
    return headers, rows


def derive_features(rows: List[Dict[str, str]], mapping: Dict[str, Optional[str]]) -> List[Dict[str, Any]]:
    get = lambda row, f: row.get(mapping[f], "") if mapping.get(f) else ""  # noqa: E731
    prepared = []
    for idx, row in enumerate(rows):
        prepared.append({
            "idx": idx,
            "row": row,
            "cust": get(row, "customer_id") or "UNKNOWN",
            "ts": _ts(get(row, "timestamp")),
            "amount": _amount(get(row, "amount")),
        })
    # time order per customer; rows without timestamps keep file order
    prepared.sort(key=lambda p: (p["cust"], p["ts"] or datetime.min.replace(tzinfo=timezone.utc), p["idx"]))

    history: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    out: List[Dict[str, Any]] = [None] * len(prepared)  # type: ignore
    for p in prepared:
        row, prior = p["row"], history[p["cust"]]
        amounts = [h["amount"] for h in prior]
        f: Dict[str, Any] = {"amount": p["amount"], "avg_amount_90d": (sum(amounts) / len(amounts)) if len(amounts) >= 3 else 0.0}

        if p["ts"] is not None:
            window = [h for h in prior if h["ts"] is not None and 0 <= (p["ts"] - h["ts"]).total_seconds() <= 3600]
            f["txn_count_1h"] = len(window) + 1
            f["small_auths_1h"] = sum(1 for h in window if h["amount"] < 2) + (1 if p["amount"] < 2 else 0)
            first = next((h["ts"] for h in prior if h["ts"] is not None), None)
            span_h = max(24.0, (p["ts"] - first).total_seconds() / 3600) if first else 0
            f["baseline_txn_per_hour"] = round(len(prior) / span_h, 4) if span_h else 0.5
            f["hour_of_day"] = p["ts"].hour
            last = next((h for h in reversed(prior) if h["ts"] is not None), None)
            if last:
                f["hours_since_last_txn"] = max((p["ts"] - last["ts"]).total_seconds() / 3600, 0.01)
        else:
            f["txn_count_1h"] = 1

        device, payee = get(row, "device_id"), get(row, "payee_id")
        f["new_device"] = _is_new(device, "device", prior, p["ts"])
        f["new_payee"] = _is_new(payee, "payee", prior, p["ts"])

        country = get(row, "country")
        lat, lon = get(row, "latitude"), get(row, "longitude")
        coords = (_amount(lat), _amount(lon)) if lat and lon else None
        if coords and prior and prior[-1]["coords"]:
            f["geo_distance_km"] = _haversine(prior[-1]["coords"], coords)
        elif country and prior:
            home = Counter(h["country"] for h in prior if h["country"]).most_common(1)
            if home and country != home[0][0]:
                f["geo_distance_km"] = 5000.0

        if mapping.get("merchant_category"):
            f["mcc_risk"] = _mcc_risk(get(row, "merchant_category"))
        if mapping.get("channel"):
            f["channel"] = (get(row, "channel") or "card").lower()
        if mapping.get("account_age_days") and get(row, "account_age_days"):
            f["account_age_days"] = int(_amount(get(row, "account_age_days")))
        if mapping.get("failed_logins_24h"):
            f["failed_logins_24h"] = int(_amount(get(row, "failed_logins_24h")))
        if mapping.get("beneficiary_watchlist"):
            f["beneficiary_watchlist"] = get(row, "beneficiary_watchlist").strip().lower() in TRUTHY

        history[p["cust"]].append({"amount": p["amount"], "ts": p["ts"], "device": device, "payee": payee, "country": country, "coords": coords})
        out[p["idx"]] = f
    return out


def confusion(scores: List[int], labels: List[int], amounts: List[float], threshold: int) -> Dict[str, Any]:
    tp = fp = tn = fn = 0
    caught = total_fraud_amt = 0.0
    for s, y, a in zip(scores, labels, amounts):
        flagged = s >= threshold
        if y:
            total_fraud_amt += a
            if flagged:
                tp += 1
                caught += a
            else:
                fn += 1
        elif flagged:
            fp += 1
        else:
            tn += 1
    n = len(scores) or 1
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    return {
        "threshold": threshold, "tp": tp, "fp": fp, "tn": tn, "fn": fn,
        "precision": round(precision, 4), "recall": round(recall, 4),
        "f1": round(2 * precision * recall / (precision + recall), 4) if precision + recall else 0.0,
        "false_positive_rate": round(fp / (fp + tn), 4) if fp + tn else 0.0,
        "alerts_per_1000": round(1000 * (tp + fp) / n, 1),
        "fraud_amount_caught_pct": round(caught / total_fraud_amt, 4) if total_fraud_amt else 0.0,
    }


def score_rows(headers: List[str], rows: List[Dict[str, str]], mapping: Optional[Dict[str, Optional[str]]] = None,
               threshold: int = 65, top: int = 500) -> Dict[str, Any]:
    auto = auto_map(headers)
    if mapping:
        auto.update({k: (v if v in headers else None) for k, v in mapping.items() if k in FIELDS})
    mapping = auto
    if not mapping.get("amount"):
        raise ValueError("Could not find an amount column. Map it manually.")

    features = derive_features(rows, mapping)
    results = []
    for i, (row, f) in enumerate(zip(rows, features)):
        r = score_transaction(f)
        label = None
        if mapping.get("is_fraud"):
            label = 1 if row.get(mapping["is_fraud"], "").strip().lower() in TRUTHY else 0
        results.append({
            "row": i + 1,
            "transaction_id": row.get(mapping["transaction_id"], "") if mapping.get("transaction_id") else f"ROW-{i + 1}",
            "customer_id": row.get(mapping["customer_id"], "") if mapping.get("customer_id") else "",
            "timestamp": row.get(mapping["timestamp"], "") if mapping.get("timestamp") else "",
            "amount": f["amount"],
            "score": r["score"], "band": r["band"], "priority": r["priority"], "decision": r["decision"],
            "decision_label": r["decision_label"], "typology": r["typology"], "typology_label": r["typology_label"],
            "reasons": r["reasons"], "sar_review_required": r["sar_review_required"],
            "compliance_note": r["compliance_note"], "base_points": r["base_points"], "model": r["model"],
            "features": r["features"], "label": label,
        })

    bands = Counter(r["band"] for r in results)
    labelled = mapping.get("is_fraud") is not None
    scores = [r["score"] for r in results]
    out: Dict[str, Any] = {
        "mapping": mapping,
        "headers": headers,
        "row_count": len(results),
        "truncated": len(rows) >= MAX_ROWS,
        "by_band": {b: bands.get(b, 0) for b in ("critical", "high", "medium", "low")},
        "flagged": sum(1 for s in scores if s >= threshold),
        "threshold": threshold,
        "labelled": labelled,
        "results": sorted(results, key=lambda r: r["score"], reverse=True)[:top],
    }
    if labelled:
        labels = [r["label"] or 0 for r in results]
        amounts = [r["amount"] for r in results]
        out["metrics"] = confusion(scores, labels, amounts, threshold)
        out["evaluation"] = {"scores": scores, "labels": labels, "amounts": amounts}
    return out


def score_csv(content: bytes, mapping: Optional[Dict[str, Optional[str]]] = None, threshold: int = 65) -> Dict[str, Any]:
    headers, rows = parse_csv(content)
    if not headers or not rows:
        raise ValueError("The file has no header row or no data rows.")
    return score_rows(headers, rows, mapping, threshold)
