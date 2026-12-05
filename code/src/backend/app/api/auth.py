import secrets
from typing import Dict, Any, List, Literal, Optional
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field

from app.core.config import settings
from app.core.security import (
    hash_password,
    verify_password,
    create_access_token,
    get_current_user,
    require_roles,
)
from app.services.db import db_session
from app.services.audit import audit_log
from app.services import better_auth

router = APIRouter(prefix="/auth", tags=["Auth & RBAC"])

# password_hash value for accounts whose password is held by BetterAuth (never verifies locally)
_EXTERNAL = "better-auth"

RoleType = Literal["user", "company", "admin"]


def _seed_users_if_empty() -> None:
    with db_session() as conn:
        count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
        if count > 0:
            return
        defaults = [
            ("user@demo.dev", "Maya Lin", "user", "Facilities Operations", "active", hash_password("user123")),
            ("company@demo.dev", "Jordan Vance", "company", "Accounts Payable", "active", hash_password("company123")),
            ("admin@demo.dev", "Aiman Admin", "admin", "Finance Controls", "active", hash_password("admin123")),
        ]
        conn.executemany(
            "INSERT OR IGNORE INTO users (email, name, role, org, status, password_hash) VALUES (?, ?, ?, ?, ?, ?)",
            defaults,
        )


def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    _seed_users_if_empty()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM users WHERE email = ?", (email.strip().lower(),)).fetchone()
        return dict(row) if row else None


def list_all_users() -> List[Dict[str, Any]]:
    _seed_users_if_empty()
    with db_session() as conn:
        rows = conn.execute("SELECT email, name, role, org, status, requested_role FROM users ORDER BY email ASC").fetchall()
        return [dict(r) for r in rows]


def _public_user(u: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "email": u["email"],
        "name": u["name"],
        "role": u["role"],
        "org": u.get("org", "Workspace"),
        "status": u.get("status", "active"),
        "requested_role": u.get("requested_role", ""),
    }


def _issue_for_user(u: Dict[str, Any]) -> Dict[str, Any]:
    token = create_access_token({
        "sub": u["email"],
        "name": u["name"],
        "role": u["role"],
        "org": u.get("org", "Workspace"),
    })
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": _public_user(u),
    }


class LoginRequest(BaseModel):
    email: str = Field(..., min_length=3)
    password: str = Field(..., min_length=3)


class RegisterRequest(BaseModel):
    """Self-registration assigns role='user' unless a valid server-configured invite_code is supplied."""
    name: str = Field(..., min_length=2, max_length=80)
    email: str = Field(..., min_length=3, max_length=120)
    password: str = Field(..., min_length=4, max_length=120)
    org: str = Field(default="Individual Member", max_length=80)
    role: Optional[RoleType] = None
    invite_code: str = Field(default="", max_length=80)


class DemoSwitchRequest(BaseModel):
    role: RoleType


class UpdateRoleRequest(BaseModel):
    role: RoleType


async def _check_password(user: Dict[str, Any], password: str) -> bool:
    if not settings.AUTH_SERVICE_URL:
        return verify_password(password, user["password_hash"])
    if user["password_hash"] == _EXTERNAL:
        return await better_auth.sign_in(user["email"], password)
    # Account created before BetterAuth (including the seeded demo users): check the old hash once, then move it.
    if not verify_password(password, user["password_hash"]):
        return False
    if not await better_auth.sign_in(user["email"], password):
        await better_auth.sign_up(user["name"], user["email"], password)
    with db_session() as conn:
        conn.execute("UPDATE users SET password_hash = ? WHERE email = ?", (_EXTERNAL, user["email"]))
    return True


@router.post("/login")
async def login(payload: LoginRequest):
    email = payload.email.strip().lower()
    user = get_user_by_email(email)
    if not user or not await _check_password(user, payload.password):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    audit_log.log("auth", f"Signed in as {user['role']}", actor=email, severity="info")
    return _issue_for_user(user)


@router.post("/register", status_code=201)
async def register(payload: RegisterRequest):
    email = payload.email.strip().lower()
    if get_user_by_email(email):
        raise HTTPException(status_code=409, detail="Email already registered")

    desired = payload.role if payload.role in ("company", "admin") else ""
    code = payload.invite_code.strip()
    assigned_role: RoleType = "user"
    requested_role = ""

    if desired == "company":
        expected = settings.APPROVER_INVITE_CODE.strip()
        if code:
            if not expected or not secrets.compare_digest(code, expected):
                raise HTTPException(status_code=403, detail="Invalid invite code for Approver role")
            assigned_role = "company"
        else:
            requested_role = "company"
    elif desired == "admin":
        expected = settings.ADMIN_INVITE_CODE.strip()
        if code:
            if not expected or not secrets.compare_digest(code, expected):
                raise HTTPException(status_code=403, detail="Invalid invite code for Auditor / Admin role")
            assigned_role = "admin"
        else:
            requested_role = "admin"

    user = {
        "email": email,
        "name": payload.name.strip(),
        "role": assigned_role,
        "org": payload.org.strip() or "Individual Member",
        "status": "active",
        "password_hash": _EXTERNAL if settings.AUTH_SERVICE_URL else hash_password(payload.password),
        "requested_role": requested_role,
    }
    if settings.AUTH_SERVICE_URL:
        await better_auth.sign_up(user["name"], email, payload.password)
    with db_session() as conn:
        conn.execute(
            "INSERT INTO users (email, name, role, org, status, password_hash, requested_role) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user["email"], user["name"], user["role"], user["org"], user["status"], user["password_hash"], user["requested_role"]),
        )
    msg = (
        f"Registered new user account (role={assigned_role}"
        + (f", requested={requested_role}" if requested_role else "")
        + ")"
    )
    audit_log.log("auth", msg, actor=email, severity="success")
    return _issue_for_user(user)


@router.post("/demo-switch")
async def demo_switch(payload: DemoSwitchRequest):
    """Gated by ALLOW_DEMO_ROLE_SWITCH (set false in production!)."""
    if not settings.ALLOW_DEMO_ROLE_SWITCH:
        raise HTTPException(
            status_code=403,
            detail="Demo role switching is disabled in this environment. Use /api/auth/login instead.",
        )
    target_email = f"{payload.role}@demo.dev"
    user = get_user_by_email(target_email)
    if not user:
        raise HTTPException(status_code=404, detail=f"Demo user for role '{payload.role}' not found")
    audit_log.log("rbac", f"Demo portal switched to {payload.role.upper()} view", actor=target_email, severity="info")
    return _issue_for_user(user)


@router.get("/me")
async def me(user: Dict[str, Any] = Depends(get_current_user)):
    email = str(user.get("sub") or "").strip().lower()
    db_user = get_user_by_email(email) if email else None
    if db_user:
        return _public_user(db_user)
    return {
        "email": user.get("sub"),
        "name": user.get("name"),
        "role": user.get("role", "user"),
        "org": user.get("org", "Workspace"),
    }


@router.get("/users")
async def list_users(admin: Dict[str, Any] = Depends(require_roles("admin"))):
    return list_all_users()


@router.patch("/users/{email}/role")
async def update_user_role(
    email: str,
    payload: UpdateRoleRequest,
    admin: Dict[str, Any] = Depends(require_roles("admin")),
):
    key = email.strip().lower()
    target = get_user_by_email(key)
    if not target:
        raise HTTPException(status_code=404, detail=f"User {email} not found")
    old_role = target["role"]
    with db_session() as conn:
        conn.execute("UPDATE users SET role = ?, requested_role = '' WHERE email = ?", (payload.role, key))
    target["role"] = payload.role
    target["requested_role"] = ""
    audit_log.log(
        "rbac",
        f"Changed {key} role: {old_role} -> {payload.role}",
        actor=admin.get("sub", "admin@demo.dev"),
        severity="warning",
    )
    return _public_user(target)
