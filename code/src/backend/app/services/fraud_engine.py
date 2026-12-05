"""Explainable fraud risk engine.

Deterministic and offline: the score and the decision always come from these rules, never from an LLM.
An LLM may only *narrate* the result (see agent_service / ai_service). Every point added to the score
comes with a reason code an analyst or regulator can read, which is what makes the decision auditable.

Tune the weights in WEIGHTS and the bands in BANDS; keep the feature names stable because the frontend
(lib/fraudEngine.js) mirrors this file for the offline demo.
"""
from typing import Any, Dict, List

BASE_POINTS = 5
# BSA/AML: banks file a SAR for suspicious activity involving $5,000 or more (31 CFR 1020.320).
SAR_REVIEW_THRESHOLD = 5_000
MAX_SCORE = 99

# (min_score, band, decision, priority)
BANDS = [
    (85, "critical", "block", "critical"),
    (65, "high", "hold_for_review", "high"),
    (40, "medium", "step_up_auth", "medium"),
    (0, "low", "approve", "low"),
]

DECISION_LABELS = {
    "block": "Block and freeze account",
    "hold_for_review": "Hold for analyst review",
    "step_up_auth": "Step-up authentication (OTP / call-back)",
    "approve": "Approve",
}

TYPOLOGIES = {
    "account_takeover": "Account takeover (ATO)",
    "card_testing": "Card testing / BIN attack",
    "money_mule": "Money mule pass-through",
    "app_scam": "Authorised push payment (APP) scam",
    "synthetic_identity": "Synthetic identity bust-out",
    "watchlist": "Watchlisted beneficiary",
    "none": "No known typology",
}

DEFAULT_FEATURES: Dict[str, Any] = {
    "amount": 0.0,
    "avg_amount_90d": 0.0,
    "txn_count_1h": 0,
    "baseline_txn_per_hour": 0.5,
    "small_auths_1h": 0,
    "new_device": False,
    "failed_logins_24h": 0,
    "geo_distance_km": 0.0,
    "hours_since_last_txn": 24.0,
    "beneficiary_watchlist": False,
    "new_payee": False,
    "account_age_days": 3650,
    "pass_through_ratio": 0.0,
    "credit_utilisation": 0.0,
    "mcc_risk": "low",  # low | medium | high
    "hour_of_day": 12,
    "channel": "card",  # card | wire | ach | p2p | online
}


def _num(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def normalise_features(raw: Dict[str, Any] | None) -> Dict[str, Any]:
    f = {**DEFAULT_FEATURES, **(raw or {})}
    for key in ("amount", "avg_amount_90d", "baseline_txn_per_hour", "geo_distance_km",
                "hours_since_last_txn", "pass_through_ratio", "credit_utilisation"):
        f[key] = _num(f[key], DEFAULT_FEATURES[key])
    for key in ("txn_count_1h", "small_auths_1h", "failed_logins_24h", "account_age_days", "hour_of_day"):
        f[key] = int(_num(f[key], DEFAULT_FEATURES[key]))
    for key in ("new_device", "beneficiary_watchlist", "new_payee"):
        f[key] = bool(f[key])
    f["mcc_risk"] = str(f["mcc_risk"]).lower()
    return f


def score_transaction(raw_features: Dict[str, Any] | None) -> Dict[str, Any]:
    f = normalise_features(raw_features)
    reasons: List[Dict[str, Any]] = []

    def add(code: str, label: str, points: int, detail: str) -> None:
        reasons.append({"code": code, "label": label, "points": points, "detail": detail})

    # 1. Amount vs the customer's own baseline
    amount_ratio = f["amount"] / max(f["avg_amount_90d"], 1.0) if f["avg_amount_90d"] > 0 else 0.0
    if amount_ratio >= 10:
        add("AMT_SPIKE", "Amount far above baseline", 22, f"{amount_ratio:.1f}x the 90-day average of ${f['avg_amount_90d']:,.0f}")
    elif amount_ratio >= 5:
        add("AMT_SPIKE", "Amount well above baseline", 16, f"{amount_ratio:.1f}x the 90-day average of ${f['avg_amount_90d']:,.0f}")
    elif amount_ratio >= 3:
        add("AMT_HIGH", "Amount above baseline", 9, f"{amount_ratio:.1f}x the 90-day average")

    # 2. Velocity
    velocity_ratio = f["txn_count_1h"] / max(f["baseline_txn_per_hour"], 0.1)
    if f["txn_count_1h"] >= 3 and velocity_ratio >= 8:
        add("VELOCITY", "Extreme transaction velocity", 18, f"{f['txn_count_1h']} transactions in 1h vs baseline {f['baseline_txn_per_hour']:g}/h")
    elif f["txn_count_1h"] >= 2 and velocity_ratio >= 4:
        add("VELOCITY", "High transaction velocity", 12, f"{f['txn_count_1h']} transactions in 1h vs baseline {f['baseline_txn_per_hour']:g}/h")

    # 3. Card testing: many tiny authorisations
    if f["small_auths_1h"] >= 5:
        add("CARD_TEST", "Burst of micro-authorisations", 28 if f["small_auths_1h"] >= 10 else 14,
            f"{f['small_auths_1h']} authorisations under $2 in the last hour")

    # 4. Device and login signals
    if f["new_device"]:
        add("NEW_DEVICE", "First-seen device", 12, "Device fingerprint never seen on this account")
    if f["failed_logins_24h"] >= 3:
        add("FAILED_LOGINS", "Repeated failed logins", 8, f"{f['failed_logins_24h']} failed logins in 24h")
        if f["new_device"]:
            add("ATO_COMBO", "Login failures then new device", 10, "Classic credential-stuffing then takeover pattern")

    # 5. Geography
    if f["geo_distance_km"] > 0 and f["hours_since_last_txn"] > 0:
        speed = f["geo_distance_km"] / f["hours_since_last_txn"]
        if f["geo_distance_km"] >= 500 and speed > 900:
            add("IMPOSSIBLE_TRAVEL", "Impossible travel", 14, f"{f['geo_distance_km']:,.0f} km from last activity in {f['hours_since_last_txn']:g}h")
        elif f["geo_distance_km"] >= 1000:
            add("GEO_FAR", "Unusual location", 5, f"{f['geo_distance_km']:,.0f} km from home region (travel plausible)")

    # 6. Beneficiary and payee
    if f["beneficiary_watchlist"]:
        add("WATCHLIST", "Beneficiary on watchlist", 20, "Receiving account appears on an internal or consortium watchlist")
    if f["new_payee"]:
        add("NEW_PAYEE", "Payee added recently", 8, "First payment to this beneficiary")

    # 7. Account profile
    if f["account_age_days"] < 30:
        add("NEW_ACCOUNT", "Very new account", 10, f"Account opened {f['account_age_days']} days ago")
    elif f["account_age_days"] < 90:
        add("YOUNG_ACCOUNT", "Young account", 5, f"Account opened {f['account_age_days']} days ago")
    if f["pass_through_ratio"] >= 0.8:
        add("PASS_THROUGH", "Funds in and straight out", 16, f"{f['pass_through_ratio']:.0%} of inbound funds moved out within 24h")
    if f["credit_utilisation"] >= 0.9 and f["account_age_days"] < 180:
        add("BUST_OUT", "Credit maxed soon after opening", 12, f"{f['credit_utilisation']:.0%} utilisation on a {f['account_age_days']}-day-old account")

    # 8. Merchant and timing
    if f["mcc_risk"] == "high":
        add("MCC_HIGH", "High-risk merchant category", 8, "Crypto, gift cards, money transfer or gambling")
    elif f["mcc_risk"] == "medium":
        add("MCC_MED", "Elevated merchant category", 4, "Electronics or travel")
    if 0 <= f["hour_of_day"] <= 5:
        add("ODD_HOUR", "Unusual hour", 4, f"Initiated at {f['hour_of_day']:02d}:00 local time")

    raw_score = BASE_POINTS + sum(r["points"] for r in reasons)
    score = min(MAX_SCORE, raw_score)
    band, decision, priority = next((b, d, p) for floor, b, d, p in BANDS if score >= floor)

    codes = {r["code"] for r in reasons}
    if "CARD_TEST" in codes:
        typology = "card_testing"
    elif "ATO_COMBO" in codes or ("NEW_DEVICE" in codes and "IMPOSSIBLE_TRAVEL" in codes):
        typology = "account_takeover"
    elif "PASS_THROUGH" in codes:
        typology = "money_mule"
    elif "BUST_OUT" in codes:
        typology = "synthetic_identity"
    elif "WATCHLIST" in codes:
        typology = "watchlist"
    elif "NEW_PAYEE" in codes and amount_ratio >= 5 and not f["new_device"]:
        typology = "app_scam"
    else:
        typology = "none"

    reasons.sort(key=lambda r: r["points"], reverse=True)
    sar_review = f["amount"] >= SAR_REVIEW_THRESHOLD and band in ("critical", "high")

    return {
        "score": score,
        "band": band,
        "priority": priority,
        "decision": decision,
        "decision_label": DECISION_LABELS[decision],
        "typology": typology,
        "typology_label": TYPOLOGIES[typology],
        "reasons": reasons,
        "base_points": BASE_POINTS,
        "sar_review_required": sar_review,
        "compliance_note": (
            "High-risk alert of $5,000 or more: open a SAR review. File within 30 days of initial detection "
            "(up to 60 if no suspect is identified) and keep records for 5 years."
            if sar_review
            else "Below SAR review threshold; document the decision in the case notes."
        ),
        "features": f,
        "model": "rules-v1 (deterministic, explainable)",
    }
