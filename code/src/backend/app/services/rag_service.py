import json
import math
import re
import uuid
from collections import Counter
from datetime import datetime, timezone
from typing import List, Dict, Any

from app.core.config import settings
from app.services.db import db_session
from app.services.ai_service import generate_llm_text, provider_used

SEED_DOCS = [
    {
        "id": "DOC-PLAYBOOK-01",
        "title": "Fraud Alert Triage & SLA Playbook",
        "source": "fraud_triage_playbook.md",
        "content": (
            "Alerts with a fraud risk score of 85 or above are critical and must be triaged within 15 minutes; "
            "scores 65 to 84 within 1 hour; scores 40 to 64 trigger step-up authentication automatically. "
            "Step 1: Confirm the reason codes against the customer's 90-day baseline (amount, velocity, device, location). "
            "Step 2: For critical alerts, hold the transaction and freeze outbound payments, then contact the customer "
            "on a phone number already on file, never one supplied in the session. "
            "Step 3: If the customer confirms fraud, block the card or credentials, reverse what can be recalled and open a case."
        ),
        "created_at": "2026-11-27T08:00:00+00:00",
    },
    {
        "id": "DOC-ATO-02",
        "title": "Account Takeover & Card Testing Response",
        "source": "ato_card_testing.md",
        "content": (
            "Account takeover pattern: repeated failed logins followed by a first-seen device, a password or phone change, "
            "a new payee and an urgent high-value wire. Response: kill active sessions, reset credentials, revoke the new device "
            "and recall wires through the correspondent bank within 24 hours. "
            "Card testing pattern: bursts of authorisations under $2 at gift-card or digital merchants from bots. Response: "
            "decline further card-not-present attempts, reissue the card and add the merchant to the velocity watch list."
        ),
        "created_at": "2026-11-27T08:05:00+00:00",
    },
    {
        "id": "DOC-AML-03",
        "title": "Money Mule, Scam & SAR Filing Policy",
        "source": "aml_sar_policy.md",
        "content": (
            "Money mule indicators: a new account (under 90 days) receiving many credits from unrelated senders and moving "
            "80% or more out within 24 hours. Authorised push payment scams: an established customer on their usual device "
            "sends an unusually large first payment to a new payee, often crypto, after contact from an 'advisor' or 'bank officer'. "
            "Suspicious activity involving $5,000 or more requires a Suspicious Activity Report (SAR), filed within 30 days "
            "of initial detection (up to 60 days if no suspect is identified). Evidence and analyst decisions must be retained for 5 years. Never tip off the subject of a SAR."
        ),
        "created_at": "2026-11-27T08:10:00+00:00",
    },
    {
        "id": "DOC-FP-04",
        "title": "False Positive Handling & Customer Experience",
        "source": "false_positive_guide.md",
        "content": (
            "Target a false positive rate under 5% for holds. Before blocking, check travel notices, known devices and payee "
            "history. Legitimate customers cleared after step-up authentication must not be asked again for the same payee "
            "within 30 days. Every cleared alert is labelled and fed back to tune rule weights in the monthly model review."
        ),
        "created_at": "2026-11-27T08:15:00+00:00",
    },
]


def _tokenize(text: str) -> List[str]:
    stop = {"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "into", "your", "must"}
    return [t for t in re.findall(r"[a-z0-9_-]{2,}", text.lower()) if t not in stop]


def _chunk_text(text: str, chunk_size: int = 420, overlap: int = 60) -> List[str]:
    cleaned = re.sub(r"\s+", " ", text).strip()
    if len(cleaned) <= chunk_size:
        return [cleaned] if cleaned else []
    chunks = []
    start = 0
    while start < len(cleaned):
        end = start + chunk_size
        chunks.append(cleaned[start:end].strip())
        start += max(1, chunk_size - overlap)
    return chunks


class SQLiteRagStore:
    """Zero-dependency SQLite local RAG engine with TF-IDF cosine retrieval + LLM synthesis."""

    def __init__(self):
        self._ensure_seeded()

    def _ensure_seeded(self) -> None:
        with db_session() as conn:
            count = conn.execute("SELECT COUNT(*) FROM rag_docs").fetchone()[0]
            if count == 0:
                for d in SEED_DOCS:
                    chunks = _chunk_text(d["content"])
                    conn.execute(
                        "INSERT OR IGNORE INTO rag_docs (id, title, source, content, chunks_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                        (d["id"], d["title"], d["source"], d["content"], json.dumps(chunks), d["created_at"]),
                    )

    def list_docs(self) -> List[Dict[str, Any]]:
        self._ensure_seeded()
        with db_session() as conn:
            rows = conn.execute("SELECT * FROM rag_docs ORDER BY created_at DESC").fetchall()
            out = []
            for r in rows:
                chunks = json.loads(r["chunks_json"] or "[]")
                out.append({
                    "id": r["id"],
                    "title": r["title"],
                    "source": r["source"],
                    "chunk_count": len(chunks),
                    "char_count": len(r["content"]),
                    "preview": r["content"][:180],
                    "created_at": r["created_at"],
                })
            return out

    def ingest(self, title: str, content: str, source: str = "manual") -> Dict[str, Any]:
        doc_id = f"DOC-{uuid.uuid4().hex[:6].upper()}"
        clipped = content[:50000]
        chunks = _chunk_text(clipped)
        created_at = datetime.now(timezone.utc).isoformat()
        with db_session() as conn:
            conn.execute(
                "INSERT INTO rag_docs (id, title, source, content, chunks_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (doc_id, title.strip()[:140], source, clipped, json.dumps(chunks), created_at),
            )
        return {
            "id": doc_id,
            "title": title.strip()[:140],
            "source": source,
            "chunk_count": len(chunks),
            "char_count": len(clipped),
            "preview": clipped[:180],
            "created_at": created_at,
        }

    def delete_doc(self, doc_id: str) -> bool:
        with db_session() as conn:
            cur = conn.execute("DELETE FROM rag_docs WHERE id = ?", (doc_id,))
            return cur.rowcount > 0

    def search(self, query: str, top_k: int = 4) -> List[Dict[str, Any]]:
        self._ensure_seeded()
        q_tokens = _tokenize(query)
        if not q_tokens:
            return []

        all_chunks: List[Dict[str, Any]] = []
        with db_session() as conn:
            rows = conn.execute("SELECT id, title, source, chunks_json FROM rag_docs").fetchall()
            for r in rows:
                chunks = json.loads(r["chunks_json"] or "[]")
                for idx, ch in enumerate(chunks):
                    tokens = _tokenize(f"{r['title']} {ch}")
                    all_chunks.append({
                        "doc_id": r["id"],
                        "title": r["title"],
                        "source": r["source"],
                        "chunk_index": idx,
                        "text": ch,
                        "tokens": tokens,
                    })

        if not all_chunks:
            return []

        n_docs = len(all_chunks)
        df = Counter()
        for ch in all_chunks:
            for tok in set(ch["tokens"]):
                df[tok] += 1

        def tfidf_vec(tokens: List[str]) -> Dict[str, float]:
            tf = Counter(tokens)
            return {
                tok: (1 + math.log(cnt)) * (math.log((n_docs + 1) / (df.get(tok, 0) + 1)) + 1.0)
                for tok, cnt in tf.items()
            }

        q_vec = tfidf_vec(q_tokens)
        q_norm = math.sqrt(sum(v * v for v in q_vec.values())) or 1.0

        scored = []
        for ch in all_chunks:
            c_vec = tfidf_vec(ch["tokens"])
            c_norm = math.sqrt(sum(v * v for v in c_vec.values())) or 1.0
            dot = sum(q_vec[t] * c_vec.get(t, 0.0) for t in q_vec)
            sim = dot / (q_norm * c_norm)
            if sim >= 0.08:
                scored.append({
                    "doc_id": ch["doc_id"],
                    "title": ch["title"],
                    "source": ch["source"],
                    "chunk_index": ch["chunk_index"],
                    "snippet": ch["text"],
                    "relevance": min(99, max(20, int(round(sim * 150)))),
                    "_raw_sim": sim,
                })

        scored.sort(key=lambda x: x["_raw_sim"], reverse=True)
        return [{k: v for k, v in item.items() if k != "_raw_sim"} for item in scored[:top_k]]

    async def answer_query(self, query: str, top_k: int = 4, domain: str = "General Intelligence", force_mock: bool = False) -> Dict[str, Any]:
        sources = self.search(query, top_k=top_k)
        provider = "mock" if force_mock else settings.active_ai_provider

        context_block = "\n\n".join(
            [f"[{i + 1}] {s['title']} ({s['doc_id']}): {s['snippet']}" for i, s in enumerate(sources)]
        )
        system = (
            f"You are a grounded RAG assistant for {domain}. Answer ONLY using the provided context snippets. "
            f"Cite sources inline using [1], [2], etc. Be concise and actionable."
        )
        user_prompt = f"Question: {query}\n\nRetrieved Context:\n{context_block}"

        if provider != "mock" and sources:
            try:
                ans = await generate_llm_text(provider, system, user_prompt)
                return {"provider": provider_used(provider), "answer": ans, "sources": sources}
            except Exception:
                provider = "mock-fallback"

        if not sources:
            return {
                "provider": provider,
                "answer": "No high-confidence match found in the indexed Knowledge Base for this topic. Upload a relevant `.txt`/`.md`/`.csv` playbook on the left (or customize `SEED_DOCS` in `rag_service.py` for your hackathon theme).",
                "sources": [],
            }

        bullets = "\n".join(
            [f"- **[{i + 1}] {s['title']} ({s['relevance']}% match):** {s['snippet'][:210]}..." for i, s in enumerate(sources[:3])]
        )
        answer = (
            f"**Grounded Answer ({domain} — {len(sources)} source chunks retrieved):**\n\n"
            f'Based on your indexed knowledge base for *"{query}"*, the highest-relevance guidance is:\n\n'
            f"{bullets}\n\n"
            f"*Recommended action:* Follow the protocol in **[1] {sources[0]['title']}** first, and attach `{sources[0]['doc_id']}` as audit evidence."
        )
        return {"provider": provider, "answer": answer, "sources": sources}


rag_store = SQLiteRagStore()
