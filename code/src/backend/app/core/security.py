import base64
import hashlib
import hmac
import json
import os
import time
from typing import Dict, Any, Optional, Callable
from fastapi import Header, HTTPException, Depends

from app.core.config import settings


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt_hex = salt or os.urandom(16).hex()
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 100_000)
    return f"{salt_hex}${dk.hex()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        salt_hex, expected_hex = stored.split("$", 1)
        candidate = hash_password(password, salt=salt_hex).split("$", 1)[1]
        return hmac.compare_digest(candidate, expected_hex)
    except Exception:
        return False


def create_access_token(payload: Dict[str, Any], expires_minutes: Optional[int] = None) -> str:
    exp_mins = expires_minutes or settings.JWT_EXPIRE_MINUTES
    header = {"alg": "HS256", "typ": "JWT"}
    body = {
        **payload,
        "iat": int(time.time()),
        "exp": int(time.time()) + exp_mins * 60,
    }
    h_enc = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    b_enc = _b64url_encode(json.dumps(body, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_enc}.{b_enc}".encode("ascii")
    sig = hmac.new(settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{h_enc}.{b_enc}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> Dict[str, Any]:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Malformed JWT")
        h_enc, b_enc, s_enc = parts
        signing_input = f"{h_enc}.{b_enc}".encode("ascii")
        expected_sig = hmac.new(
            settings.JWT_SECRET.encode("utf-8"), signing_input, hashlib.sha256
        ).digest()
        actual_sig = _b64url_decode(s_enc)
        if not hmac.compare_digest(expected_sig, actual_sig):
            raise ValueError("Invalid signature")
        payload = json.loads(_b64url_decode(b_enc).decode("utf-8"))
        if payload.get("exp", 0) < int(time.time()):
            raise ValueError("Token expired")
        return payload
    except Exception as exc:
        raise HTTPException(status_code=401, detail=f"Invalid or expired token: {exc}")


async def get_current_user(authorization: str = Header(default="")) -> Dict[str, Any]:
    """FastAPI dependency: add `user = Depends(get_current_user)` to require a valid JWT and resolve live DB role."""
    if not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing Bearer token")
    token = authorization.split(" ", 1)[1].strip()
    payload = decode_access_token(token)
    email = str(payload.get("sub") or "").strip().lower()
    if email:
        from app.services.db import db_session

        with db_session() as conn:
            row = conn.execute(
                "SELECT role, name, org, status FROM users WHERE email = ?",
                (email,),
            ).fetchone()
        if row:
            if row["status"] != "active":
                raise HTTPException(status_code=403, detail="User account is inactive")
            payload["role"] = row["role"]
            payload["name"] = row["name"]
            payload["org"] = row["org"]
    return payload


async def get_optional_user(authorization: str = Header(default="")) -> Optional[Dict[str, Any]]:
    if not authorization.startswith("Bearer "):
        return None
    try:
        return decode_access_token(authorization.split(" ", 1)[1].strip())
    except HTTPException:
        return None


def require_roles(*allowed_roles: str) -> Callable:
    """Strict RBAC guard: `Depends(require_roles("company", "admin"))` -> 401/403 if denied."""
    async def _checker(user: Dict[str, Any] = Depends(get_current_user)) -> Dict[str, Any]:
        role = user.get("role", "user")
        if role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: role '{role}' cannot access this endpoint. Required: {', '.join(allowed_roles)}",
            )
        return user
    return _checker


def require_roles_if_rbac(*allowed_roles: str) -> Callable:
    """Enforces RBAC whenever ENABLE_AUTH and ENABLE_RBAC are true; skips cleanly if disabled."""
    async def _checker(authorization: str = Header(default="")) -> Optional[Dict[str, Any]]:
        if not (settings.ENABLE_AUTH and settings.ENABLE_RBAC):
            return None
        user = await get_current_user(authorization=authorization)
        role = user.get("role", "user")
        if role not in allowed_roles:
            raise HTTPException(
                status_code=403,
                detail=f"Forbidden: role '{role}' cannot perform this action. Required: {', '.join(allowed_roles)}",
            )
        return user
    return _checker
