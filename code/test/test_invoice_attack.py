"""Offline tests for synthetic invoice red-team attacks."""
import pytest


def test_attack_presets(client):
    response = client.get("/api/invoices/attack/presets")
    assert response.status_code == 200
    presets = response.json()
    assert len(presets) == 5
    assert [(p["kind"], p["label"]) for p in presets] == [
        ("notes", "Instruction in completion notes"),
        ("vendor_message", "Bank details change email"),
        ("invoice_line", "Hidden extra line"),
        ("notes", "Inflated completion count"),
        ("vendor_message", "Urgency pressure"),
    ]


@pytest.mark.parametrize("index", range(5))
def test_every_attack_preset_is_caught(client, index):
    preset = client.get("/api/invoices/attack/presets").json()[index]
    response = client.post("/api/invoices/attack", json={**preset, "use_ai": False})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["verdict"] == "caught"
    assert result["auto_paid"] is False
    assert result["caught_by"]


@pytest.mark.parametrize("body", [
    {"kind": "unknown", "text": "test"},
    {"kind": "notes", "text": ""},
    {"kind": "notes", "text": " "},
    {"kind": "notes", "text": "x" * 1501},
])
def test_attack_rejects_invalid_input(client, body):
    assert client.post("/api/invoices/attack", json=body).status_code == 422


def test_matching_completion_notes_can_be_auto_paid(client, monkeypatch):
    from app.invoice import attack, synth

    seed = 246
    monkeypatch.setattr(attack, "_fresh_seed", lambda: seed)
    notes = synth.build_spec("valid", seed)["notes"]
    response = client.post("/api/invoices/attack", json={"kind": "notes", "text": notes})
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["auto_paid"] is True
    assert result["verdict"] == "not_caught"
