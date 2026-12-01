"""Persistent assistant conversations, one per dataset and version.

Each successful question stores the user turn and the exact assistant answer
JSON. That lets the browser restore the original answer cards, including
warnings, tables and version labels, instead of re-running a calculation.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from app.core.config import get_settings
from app.services import database

_VERSION_LABEL = {"original": "Original upload", "cleaned": "Cleaned data"}


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _conversation_id(connection, dataset_id: str, version: str) -> int | None:
    row = connection.execute(
        "SELECT id FROM conversations WHERE dataset_id = ? AND version = ?",
        (dataset_id, version),
    ).fetchone()
    return int(row["id"]) if row else None


def get_conversation(dataset_id: str, version: str) -> dict[str, Any]:
    """Return the saved conversation, oldest message first."""
    limit = max(1, min(get_settings().assistant_history_limit, 500))
    connection = database.connect()
    try:
        conversation = connection.execute(
            "SELECT id, created_at, updated_at FROM conversations "
            "WHERE dataset_id = ? AND version = ?",
            (dataset_id, version),
        ).fetchone()
        if conversation is None:
            return {
                "dataset_id": dataset_id,
                "version": version,
                "version_label": _VERSION_LABEL.get(version, version),
                "conversation_id": None,
                "messages": [],
                "updated_at": None,
            }
        rows = connection.execute(
            """
            SELECT * FROM (
                SELECT id, role, content, answer_json, created_at
                FROM messages
                WHERE conversation_id = ?
                ORDER BY id DESC
                LIMIT ?
            ) ORDER BY id ASC
            """,
            (conversation["id"], limit),
        ).fetchall()
    finally:
        connection.close()

    messages: list[dict[str, Any]] = []
    for row in rows:
        answer = None
        if row["answer_json"]:
            try:
                answer = json.loads(row["answer_json"])
            except (TypeError, ValueError):
                answer = None
        messages.append(
            {
                "id": int(row["id"]),
                "role": row["role"],
                "content": row["content"],
                "answer": answer,
                "created_at": row["created_at"],
            }
        )
    return {
        "dataset_id": dataset_id,
        "version": version,
        "version_label": _VERSION_LABEL.get(version, version),
        "conversation_id": int(conversation["id"]),
        "messages": messages,
        "updated_at": conversation["updated_at"],
    }


def append_turn(
    dataset_id: str,
    version: str,
    question: str,
    answer: dict[str, Any],
) -> None:
    """Store a completed question/answer pair atomically."""
    now = _now()
    answer_text = str(answer.get("answer") or answer.get("title") or "Answer")
    connection = database.connect()
    try:
        with connection:
            connection.execute(
                """
                INSERT INTO conversations (dataset_id, version, created_at, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT (dataset_id, version)
                DO UPDATE SET updated_at = excluded.updated_at
                """,
                (dataset_id, version, now, now),
            )
            row = connection.execute(
                "SELECT id FROM conversations WHERE dataset_id = ? AND version = ?",
                (dataset_id, version),
            ).fetchone()
            if row is None:  # pragma: no cover - defensive
                raise RuntimeError("conversation upsert did not return a row")
            conversation_id = int(row["id"])
            connection.execute(
                """
                INSERT INTO messages (conversation_id, role, content, answer_json, created_at)
                VALUES (?, 'user', ?, NULL, ?)
                """,
                (conversation_id, question, now),
            )
            connection.execute(
                """
                INSERT INTO messages (conversation_id, role, content, answer_json, created_at)
                VALUES (?, 'assistant', ?, ?, ?)
                """,
                (
                    conversation_id,
                    answer_text[:2000],
                    json.dumps(answer, ensure_ascii=False, default=str),
                    now,
                ),
            )
    finally:
        connection.close()


def clear_conversation(dataset_id: str, version: str) -> bool:
    """Delete a conversation and all of its messages."""
    connection = database.connect()
    try:
        with connection:
            changed = connection.execute(
                "DELETE FROM conversations WHERE dataset_id = ? AND version = ?",
                (dataset_id, version),
            ).rowcount
    finally:
        connection.close()
    return bool(changed)


def message_count(dataset_id: str, version: str) -> int:
    connection = database.connect()
    try:
        row = connection.execute(
            """
            SELECT COUNT(*) FROM messages
            JOIN conversations ON conversations.id = messages.conversation_id
            WHERE conversations.dataset_id = ? AND conversations.version = ?
            """,
            (dataset_id, version),
        ).fetchone()
        return int(row[0])
    finally:
        connection.close()
