from app.core.config import settings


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


def test_register_assigns_selected_demo_role(client):
    for role in ("user", "company", "admin"):
        res = client.post(
            "/api/auth/register",
            json={
                "name": f"Demo {role}",
                "email": f"demo-{role}@test.dev",
                "password": "password123",
                "role": role,
            },
        )
        assert res.status_code == 201
        assert res.json()["user"]["role"] == role
        assert res.json()["user"]["requested_role"] == ""
