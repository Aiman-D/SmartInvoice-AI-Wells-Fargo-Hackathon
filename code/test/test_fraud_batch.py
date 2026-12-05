import json

from app.services.txn_batch import auto_map, score_csv


def test_auto_map_handles_common_header_names():
    m = auto_map(["Txn ID", "Account Number", "Date", "Amt", "MCC", "Device", "Beneficiary", "Is Fraud"])
    assert m["transaction_id"] == "Txn ID"
    assert m["customer_id"] == "Account Number"
    assert m["timestamp"] == "Date"
    assert m["amount"] == "Amt"
    assert m["merchant_category"] == "MCC"
    assert m["device_id"] == "Device"
    assert m["payee_id"] == "Beneficiary"
    assert m["is_fraud"] == "Is Fraud"


def test_batch_detects_card_testing_burst_from_raw_csv():
    lines = ["id,customer,time,amount,category,device"]
    for d in range(1, 6):  # normal history
        lines.append(f"N{d},C1,2026-11-0{d}T12:00:00Z,\"$45.00\",groceries,DEV1")
    for k in range(12):  # burst of micro authorisations from a new device
        lines.append(f"B{k},C1,2026-11-06T03:{k * 2:02d}:00Z,$1.00,gift cards,BOT9")
    result = score_csv("\n".join(lines).encode())
    top = result["results"][0]
    assert top["typology"] == "card_testing"
    assert top["score"] >= 65
    assert result["labelled"] is False and "metrics" not in result


def test_batch_sample_metrics_and_overrides(client):
    res = client.post("/api/fraud/batch", data={"use_sample": "true"})
    assert res.status_code == 200
    body = res.json()
    assert body["labelled"] is True
    assert body["metrics"]["recall"] >= 0.6
    assert body["metrics"]["precision"] >= 0.8
    assert len(body["results"]) <= 500
    assert body["results"][0]["score"] >= body["results"][-1]["score"]

    # unmapping the label column turns metrics off
    res = client.post("/api/fraud/batch", data={"use_sample": "true", "mapping": json.dumps({"is_fraud": None})})
    assert res.status_code == 200 and "metrics" not in res.json()


def test_batch_rejects_bad_input(client):
    assert client.post("/api/fraud/batch").status_code == 422
    no_amount = client.post("/api/fraud/batch", files={"file": ("x.csv", b"name,city\nA,B\n", "text/csv")})
    assert no_amount.status_code == 422
    bad_map = client.post("/api/fraud/batch", data={"use_sample": "true", "mapping": "[1,2]"})
    assert bad_map.status_code == 422


def test_performance_threshold_tradeoff_and_sample_download(client):
    low = client.get("/api/fraud/performance", params={"threshold": 30}).json()["metrics"]
    high = client.get("/api/fraud/performance", params={"threshold": 65}).json()["metrics"]
    assert low["recall"] >= high["recall"]
    assert low["false_positive_rate"] >= high["false_positive_rate"]

    csv_res = client.get("/api/fraud/sample.csv")
    assert csv_res.status_code == 200
    assert csv_res.text.startswith("transaction_id,customer_id,timestamp,amount")
