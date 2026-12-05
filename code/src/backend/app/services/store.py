import copy
import json
from typing import List, Optional

from app.models.schemas import Item, ItemCreate, ItemUpdate
from app.core.mock_data import INITIAL_ITEMS
from app.services.db import db_session


class SQLiteItemStore:
    """Thread-safe SQLite-backed store (zero external ORM deps, parameterized queries)."""

    def __init__(self):
        self._ensure_seeded()

    def _row_to_item(self, row) -> Item:
        return Item(
            id=row["id"],
            title=row["title"],
            category=row["category"],
            priority=row["priority"],
            status=row["status"],
            score=int(row["score"]),
            owner=row["owner"],
            submitted_by=row["submitted_by"],
            organization=row["organization"],
            summary=row["summary"],
            tags=json.loads(row["tags_json"] or "[]"),
            metadata=json.loads(row["metadata_json"] or "{}"),
            created_at=row["created_at"],
        )

    def _insert_item(self, conn, item: Item) -> None:
        conn.execute(
            """
            INSERT OR REPLACE INTO items
            (id, title, category, priority, status, score, owner, submitted_by, organization, summary, tags_json, metadata_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                item.id,
                item.title,
                item.category,
                item.priority,
                item.status,
                item.score,
                item.owner,
                item.submitted_by,
                item.organization,
                item.summary,
                json.dumps(item.tags),
                json.dumps(item.metadata),
                item.created_at,
            ),
        )

    def _ensure_seeded(self) -> None:
        with db_session() as conn:
            count = conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]
            if count == 0:
                for row in INITIAL_ITEMS:
                    self._insert_item(conn, Item(**copy.deepcopy(row)))

    def reset(self) -> List[Item]:
        with db_session() as conn:
            conn.execute("DELETE FROM items")
            for row in INITIAL_ITEMS:
                self._insert_item(conn, Item(**copy.deepcopy(row)))
        return self.list_items()

    def list_items(self) -> List[Item]:
        self._ensure_seeded()
        with db_session() as conn:
            rows = conn.execute("SELECT * FROM items ORDER BY created_at DESC").fetchall()
            return [self._row_to_item(r) for r in rows]

    def get_item(self, item_id: str) -> Optional[Item]:
        with db_session() as conn:
            row = conn.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
            return self._row_to_item(row) if row else None

    def create_item(self, data: ItemCreate) -> Item:
        item = Item(**data.model_dump())
        with db_session() as conn:
            self._insert_item(conn, item)
        return item

    def bulk_create(self, rows: List[ItemCreate]) -> List[Item]:
        created: List[Item] = []
        with db_session() as conn:
            for row in rows:
                item = Item(**row.model_dump())
                self._insert_item(conn, item)
                created.append(item)
        return created

    def update_item(self, item_id: str, patch: ItemUpdate) -> Optional[Item]:
        existing = self.get_item(item_id)
        if not existing:
            return None
        updated_data = existing.model_dump()
        for k, v in patch.model_dump(exclude_unset=True).items():
            updated_data[k] = v
        updated = Item(**updated_data)
        with db_session() as conn:
            self._insert_item(conn, updated)
        return updated

    def delete_item(self, item_id: str) -> bool:
        with db_session() as conn:
            cur = conn.execute("DELETE FROM items WHERE id = ?", (item_id,))
            return cur.rowcount > 0


store = SQLiteItemStore()
