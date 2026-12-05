from fastapi import APIRouter, HTTPException, UploadFile, File, Depends
from app.core.security import require_roles_if_rbac
from pydantic import BaseModel, Field

from app.services.rag_service import rag_store

router = APIRouter(prefix="/rag", tags=["RAG Knowledge Base (Optional Module)"])


class RagIngestRequest(BaseModel):
    title: str = Field(..., min_length=2, max_length=140)
    content: str = Field(..., min_length=10, max_length=50000)
    source: str = Field(default="manual")


class RagQueryRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=1000)
    top_k: int = Field(default=4, ge=1, le=8)
    domain: str = Field(default="General Intelligence")
    force_mock: bool = False


@router.get("/docs")
async def list_rag_docs():
    return rag_store.list_docs()


@router.post("/ingest", status_code=201)
async def ingest_text(payload: RagIngestRequest):
    return rag_store.ingest(title=payload.title, content=payload.content, source=payload.source)


@router.post("/upload", status_code=201)
async def upload_rag_file(file: UploadFile = File(...)):
    raw = await file.read()
    text = raw.decode("utf-8", errors="replace")
    filename = file.filename or "document.txt"
    return rag_store.ingest(title=filename, content=text, source=filename)


@router.delete("/docs/{doc_id}")
async def delete_rag_doc(doc_id: str, _actor=Depends(require_roles_if_rbac("company", "admin"))):
    if not rag_store.delete_doc(doc_id):
        raise HTTPException(status_code=404, detail=f"Document {doc_id} not found")
    return {"deleted": True, "id": doc_id}


@router.post("/query")
async def query_rag(payload: RagQueryRequest):
    return await rag_store.answer_query(
        query=payload.query,
        top_k=payload.top_k,
        domain=payload.domain,
        force_mock=payload.force_mock,
    )
