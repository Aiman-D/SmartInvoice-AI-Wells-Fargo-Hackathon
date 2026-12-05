def _get_token(client, role: str) -> str:
    res = client.post("/api/auth/demo-switch", json={"role": role})
    assert res.status_code == 200
    return res.json()["access_token"]


def test_health_endpoint(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["ai_provider"] == "mock"
    assert body["features"]["rbac"] is True
    assert body["record_count"] >= 6


def test_sqlite_items_crud_and_metrics(client):
    company_token = _get_token(client, "company")
    headers = {"Authorization": f"Bearer {company_token}"}

    create_res = client.post(
        "/api/items",
        json={
            "title": "Suspicious Wire Transfer Spike",
            "category": "Fraud",
            "priority": "critical",
            "status": "flagged",
            "score": 95,
            "owner": "Risk Desk",
            "submitted_by": "user@demo.dev",
            "summary": "7 rapid wires exceeded baseline by 600%.",
            "tags": ["wire", "fraud"],
        },
    )
    assert create_res.status_code == 201
    item_id = create_res.json()["id"]

    list_res = client.get("/api/items", params={"search": "Wire Transfer", "priority": "critical"})
    assert list_res.status_code == 200
    assert any(i["id"] == item_id for i in list_res.json())

    upd_res = client.put(
        f"/api/items/{item_id}",
        json={"status": "resolved", "score": 40},
        headers=headers,
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["status"] == "resolved"

    m_res = client.get("/api/metrics")
    assert m_res.status_code == 200
    assert m_res.json()["total_records"] >= 7

    del_res = client.delete(f"/api/items/{item_id}", headers=headers)
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] is True


def test_csv_upload_ingestion(client):
    csv_bytes = (
        b"title,category,priority,status,score,owner,summary\n"
        b"Dormant Account Takeover,Fraud,critical,flagged,93,SOC,Sudden login from new device.\n"
    )
    res = client.post(
        "/api/upload",
        files={"file": ("alerts.csv", csv_bytes, "text/csv")},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["imported_count"] == 1
    assert body["items"][0]["title"] == "Dormant Account Takeover"
