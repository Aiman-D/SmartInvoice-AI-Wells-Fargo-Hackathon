"""Public vendor reply endpoints (no login): the vendor opens the link from the exception email,
sees the issues and may upload a corrected invoice and/or a message. The token is the credential."""
from typing import Optional

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile

from app.invoice import agent

router = APIRouter(prefix="/vendor", tags=["Vendor reply"])

MAX_UPLOAD = 10 * 1024 * 1024
_MAGIC = (b"%PDF", b"\x89PNG", b"\xff\xd8\xff")


@router.get("/reply/{token}")
def reply_status(token: str):
    try:
        return agent.vendor_reply_view(token)
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)


@router.post("/reply/{token}")
async def reply_submit(token: str, request: Request, message: str = Form(""),
                       corrected_invoice: Optional[UploadFile] = File(None)):
    # Check the token before reading any upload so bad links cost nothing.
    from app.invoice import repository as repo
    tok = repo.get_vendor_token(token)
    if not tok:
        raise HTTPException(404, "This reply link is not valid.")
    if tok["used_at"] or tok["expired"]:
        raise HTTPException(410, "This reply link has already been used or has expired.")
    corrected = None
    if corrected_invoice is not None and corrected_invoice.filename:
        data = await corrected_invoice.read(MAX_UPLOAD + 1)
        if len(data) > MAX_UPLOAD:
            raise HTTPException(413, "Corrected invoice is larger than 10 MB")
        if not data.startswith(_MAGIC):
            raise HTTPException(415, "Corrected invoice must be a PDF, PNG or JPEG file")
        corrected = (data, corrected_invoice.filename)
    try:
        return await agent.vendor_reply(token, message, corrected, str(request.base_url).rstrip("/"))
    except agent.CaseError as exc:
        raise HTTPException(exc.status, exc.message)
