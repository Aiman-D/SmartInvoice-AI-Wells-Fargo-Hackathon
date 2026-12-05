"""Client for the BetterAuth credential service (code/src/auth). Used when AUTH_SERVICE_URL is set."""
import httpx
from fastapi import HTTPException

from app.core.config import settings


async def _post(path: str, body: dict) -> httpx.Response:
    try:
        async with httpx.AsyncClient(base_url=settings.AUTH_SERVICE_URL, timeout=10, trust_env=False) as client:
            res = await client.post(path, json=body)
    except httpx.HTTPError:
        raise HTTPException(status_code=503, detail="Sign-in service is unavailable")
    if res.status_code >= 500:
        raise HTTPException(status_code=503, detail="Sign-in service is unavailable")
    return res


async def sign_in(email: str, password: str) -> bool:
    return (await _post("/sign-in", {"email": email, "password": password})).status_code == 200


async def sign_up(name: str, email: str, password: str) -> None:
    res = await _post("/sign-up", {"name": name, "email": email, "password": password})
    if res.status_code != 200:
        raise HTTPException(status_code=400, detail=res.json().get("message") or "Could not create the account")
    # With auto sign-in off, BetterAuth answers 200 for an email it already holds and keeps the old password.
    if not await sign_in(email, password):
        raise HTTPException(status_code=409, detail="This email already has sign-in details. Use the original password.")
