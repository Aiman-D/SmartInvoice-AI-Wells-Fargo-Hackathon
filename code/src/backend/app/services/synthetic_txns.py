"""Deterministic, labelled synthetic transactions for benchmarking the fraud engine.

~2,000 rows over 30 days for 100 customers, with injected fraud (account takeover, card testing,
authorised push payment scams, synthetic-identity bust-outs) and realistic legitimate noise that
causes false positives (travel, big one-off purchases, new devices, new payees). All data is synthetic.
"""
import csv
import io
import random
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from typing import Any, Dict, List

COLUMNS = [
    "transaction_id", "customer_id", "timestamp", "amount", "merchant_category", "channel",
    "country", "device_id", "payee_id", "account_age_days", "failed_logins_24h", "is_fraud", "fraud_type",
]

EVERYDAY = [("groceries", 0.30), ("restaurants", 0.22), ("fuel", 0.12), ("online retail", 0.18), ("utilities", 0.08), ("pharmacy", 0.10)]
START = datetime(2026, 10, 1, tzinfo=timezone.utc)


def _pick(rng: random.Random, weighted):
    r, acc = rng.random(), 0.0
    for value, w in weighted:
        acc += w
        if r <= acc:
            return value
    return weighted[-1][0]


@lru_cache(maxsize=1)
def generate_rows(seed: int = 7, customers: int = 100, days: int = 30) -> List[Dict[str, Any]]:
    rng = random.Random(seed)
    rows: List[Dict[str, Any]] = []

    def add(cust, ts, amount, category, channel, country, device, payee="", fraud=0, ftype=""):
        rows.append({
            "customer_id": cust["id"], "timestamp": ts, "amount": round(amount, 2), "merchant_category": category,
            "channel": channel, "country": country, "device_id": device, "payee_id": payee,
            "account_age_days": cust["age"] + (ts - START).days, "failed_logins_24h": 0,
            "is_fraud": fraud, "fraud_type": ftype,
        })
        return rows[-1]

    custs = []
    for i in range(customers):
        custs.append({
            "id": f"C{1000 + i}",
            "avg": rng.lognormvariate(3.6, 0.6),  # typical spend ~$35-$150
            "age": rng.choice([rng.randint(400, 5000)] * 9 + [rng.randint(30, 120)]),
            "device": f"D{rng.randint(10000, 99999)}",
            "payees": [f"P{rng.randint(100, 999)}" for _ in range(rng.randint(1, 3))],
            "home": "US",
            "per_day": rng.uniform(0.2, 0.5),
            "investor": rng.random() < 0.25,  # legitimately buys crypto: a source of false positives
            "exchange": f"CX{rng.randint(100, 999)}",
        })

    # Legitimate activity
    for c in custs:
        travel_day = rng.randint(5, days - 5) if rng.random() < 0.12 else None
        new_device_day = rng.randint(3, days - 2) if rng.random() < 0.15 else None
        for d in range(days):
            for _ in range(sum(1 for _ in range(2) if rng.random() < c["per_day"])):
                ts = START + timedelta(days=d, hours=rng.randint(7, 22), minutes=rng.randint(0, 59))
                abroad = travel_day is not None and travel_day <= d < travel_day + 3
                device = c["device"] if new_device_day is None or d < new_device_day else c["device"] + "B"
                r = rng.random()
                if c["investor"] and r < 0.04:  # legit crypto purchase, sometimes large
                    add(c, ts, c["avg"] * rng.uniform(2, 20), "crypto exchange", "ach", c["home"], device, c["exchange"] if rng.random() < 0.6 else f"CX{rng.randint(1000, 9999)}")
                elif r < 0.06:  # pays a known payee (rent, family)
                    add(c, ts, c["avg"] * rng.uniform(2, 6), "money transfer", rng.choice(["ach", "p2p"]), c["home"], device, rng.choice(c["payees"]))
                elif r < 0.08:  # legit big one-off purchase
                    add(c, ts, c["avg"] * rng.uniform(5, 12), rng.choice(["electronics", "travel"]), "card", "FR" if abroad else c["home"], device)
                elif r < 0.09:  # legit new payee
                    add(c, ts, c["avg"] * rng.uniform(3, 8), "money transfer", "ach", c["home"], device, f"P{rng.randint(1000, 9999)}")
                else:
                    add(c, ts, max(1.5, rng.gauss(c["avg"], c["avg"] * 0.35)), _pick(rng, EVERYDAY),
                        rng.choice(["card", "card", "online"]), "FR" if abroad else c["home"], device)

    victims = rng.sample(custs, 33)
    ato, testing, scams, bustout = victims[:15], victims[15:21], victims[21:33], [c for c in custs if c["age"] < 130][:6]

    for c in ato:  # account takeover: failed logins, new device, wires to new payee, often abroad / at night
        ts = START + timedelta(days=rng.randint(8, days - 2), hours=rng.choice([1, 2, 3, 4, 14, 23]), minutes=rng.randint(0, 59))
        dev, payee = f"X{rng.randint(10000, 99999)}", f"M{rng.randint(100, 999)}"
        country = rng.choice(["US", "NG", "RO", "BR"])
        for k in range(rng.randint(1, 4)):
            row = add(c, ts + timedelta(minutes=8 * k), c["avg"] * rng.uniform(8, 40), "money transfer", "wire", country, dev, payee, 1, "account_takeover")
            row["failed_logins_24h"] = rng.randint(3, 8)

    for c in testing:  # card testing: burst of micro authorisations, then sometimes a big purchase
        ts = START + timedelta(days=rng.randint(5, days - 2), hours=rng.randint(0, 23), minutes=rng.randint(0, 30))
        dev = f"X{rng.randint(10000, 99999)}"
        for k in range(rng.randint(6, 12)):
            add(c, ts + timedelta(minutes=2 * k), rng.uniform(0.5, 1.99), "gift cards", "online", "US", dev, "", 1, "card_testing")
        if rng.random() < 0.6:
            add(c, ts + timedelta(minutes=45), c["avg"] * rng.uniform(6, 15), "electronics", "online", "US", dev, "", 1, "card_testing")

    for c in scams:  # APP scam: customer's own device, one big transfer to a new crypto payee
        ts = START + timedelta(days=rng.randint(6, days - 1), hours=rng.randint(9, 20), minutes=rng.randint(0, 59))
        add(c, ts, c["avg"] * rng.uniform(12, 30), "crypto exchange", rng.choice(["wire", "p2p"]), "US", c["device"], f"M{rng.randint(1000, 9999)}", 1, "app_scam")

    for c in bustout:  # synthetic identity bust-out: young account, rapid high-value electronics spend
        ts = START + timedelta(days=rng.randint(10, days - 1), hours=rng.randint(10, 21))
        for k in range(rng.randint(3, 5)):
            add(c, ts + timedelta(minutes=12 * k), c["avg"] * rng.uniform(6, 14), rng.choice(["electronics", "jewelry"]), "card", "US", c["device"], "", 1, "synthetic_identity")

    rows.sort(key=lambda r: r["timestamp"])
    for i, r in enumerate(rows):
        r["transaction_id"] = f"T{100000 + i}"
        r["timestamp"] = r["timestamp"].strftime("%Y-%m-%dT%H:%M:%SZ")
    return rows


def sample_csv() -> str:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=COLUMNS)
    writer.writeheader()
    for r in generate_rows():
        writer.writerow({k: r[k] for k in COLUMNS})
    return buf.getvalue()
