from app.core.config import settings


def test_self_register_forces_user_role(client):
    res = client.post(
        "/api/auth/register",
        json={
            "name": "Escalation Tester",
            "email": "attacker@test.dev",
            "password": "password123",
            "role": "admin",
        },
    )
    assert res.status_code == 201
    body = res.json()
    assert body["user"]["role"] == "user"
    user_token = body["access_token"]

    headers = {"Authorization": f"Bearer {user_token}"}
    assert client.get("/api/auth/users", headers=headers).status_code == 403
    assert client.get("/api/admin/overview", headers=headers).status_code == 403
    assert client.post("/api/items/reset", headers=headers).status_code == 403
    assert client.put("/api/items/REC-1041", json={"status": "resolved"}, headers=headers).status_code == 403
    assert client.delete("/api/items/REC-1041", headers=headers).status_code == 403


def test_user_role_forbidden_on_privileged_routes(client):
    res = client.post(
        "/api/auth/register",
        json={
            "name": "Privileged Route Tester",
            "email": "privileged-routes@test.dev",
            "password": "password123",
        },
    )
    assert res.status_code == 201
    headers = {"Authorization": f"Bearer {res.json()['access_token']}"}

    assert client.post("/api/items/reset", headers=headers).status_code == 403
    assert client.post("/api/agents/approve", headers=headers).status_code == 403
    assert client.delete("/api/rag/docs/some-id", headers=headers).status_code == 403
    assert client.get("/api/admin/overview", headers=headers).status_code == 403


def test_unauthenticated_mutations_return_401(client):
    assert client.put("/api/items/REC-1041", json={"status": "resolved"}).status_code == 401
    assert client.delete("/api/items/REC-1041").status_code == 401
    assert client.post("/api/items/reset").status_code == 401
    assert client.get("/api/admin/overview").status_code == 401


def test_unauthenticated_privileged_routes_return_401(client):
    assert client.post("/api/items/reset").status_code == 401
    assert client.post("/api/agents/approve").status_code == 401
    assert client.delete("/api/rag/docs/some-id").status_code == 401
    assert client.get("/api/admin/overview").status_code == 401


def test_demo_switch_gated_by_config_and_admin_role_promotion(client):
    settings.ALLOW_DEMO_ROLE_SWITCH = False
    assert client.post("/api/auth/demo-switch", json={"role": "admin"}).status_code == 403

    login_res = client.post("/api/auth/login", json={"email": "admin@demo.dev", "password": "admin123"})
    assert login_res.status_code == 200
    admin_headers = {"Authorization": f"Bearer {login_res.json()['access_token']}"}

    ov = client.get("/api/admin/overview", headers=admin_headers)
    assert ov.status_code == 200
    assert ov.json()["total_users"] >= 3

    promo = client.patch("/api/auth/users/user@demo.dev/role", json={"role": "company"}, headers=admin_headers)
    assert promo.status_code == 200
    assert promo.json()["role"] == "company"

    reset_res = client.post("/api/items/reset", headers=admin_headers)
    assert reset_res.status_code == 200


def test_register_requested_role_and_invite_code(client):
    # Without invite code, requesting 'company' starts as 'user' with requested_role recorded
    req_res = client.post(
        "/api/auth/register",
        json={
            "name": "Pending Approver",
            "email": "pending-approver@test.dev",
            "password": "password123",
            "role": "company",
        },
    )
    assert req_res.status_code == 201
    assert req_res.json()["user"]["role"] == "user"
    assert req_res.json()["user"]["requested_role"] == "company"

    # Wrong invite code is rejected
    bad_code = client.post(
        "/api/auth/register",
        json={
            "name": "Bad Code",
            "email": "badcode@test.dev",
            "password": "password123",
            "role": "company",
            "invite_code": "wrong-code",
        },
    )
    assert bad_code.status_code == 403

    # Valid server-configured invite code grants the selected role
    old = settings.APPROVER_INVITE_CODE
    settings.APPROVER_INVITE_CODE = "ap-invite-2026"
    try:
        ok_res = client.post(
            "/api/auth/register",
            json={
                "name": "Verified Approver",
                "email": "verified-approver@test.dev",
                "password": "password123",
                "role": "company",
                "invite_code": "ap-invite-2026",
            },
        )
        assert ok_res.status_code == 201
        assert ok_res.json()["user"]["role"] == "company"
        assert ok_res.json()["user"]["requested_role"] == ""
    finally:
        settings.APPROVER_INVITE_CODE = old


def test_self_register_defaults_to_user_role(client):
    res = client.post(
        "/api/auth/register",
        json={
            "name": "Default User",
            "email": "default-user@test.dev",
            "password": "password123",
        },
    )
    assert res.status_code == 201
    assert res.json()["user"]["role"] == "user"
    assert res.json()["user"]["requested_role"] == ""


def test_me_reflects_live_role_after_admin_change(client):
    reg = client.post(
        "/api/auth/register",
        json={"name": "Live Role", "email": "live-role@test.dev", "password": "password123", "role": "company"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    from app.services.db import db_session

    with db_session() as conn:
        conn.execute("UPDATE users SET role = 'company' WHERE email = ?", ("live-role@test.dev",))
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["role"] == "company"
