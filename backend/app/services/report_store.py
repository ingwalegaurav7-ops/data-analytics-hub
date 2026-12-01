"""SQLite persistence for saved reports.

A report row stores the *configuration* only — dataset id, version, mapping,
filters, template, sections and chart definitions. Numbers are recalculated
whenever the report is opened or exported, so a reopened report never shows
stale rows as if they were current.

``reports.dataset_id`` intentionally has no foreign key to ``datasets``: a
report should survive its dataset being deleted so the library can explain the
situation and let the user delete or repoint it, rather than silently losing
the report.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from typing import Any

from app.core.config import get_settings
from app.core.session import current_session_or_anonymous
from app.services import database

logger = logging.getLogger(__name__)


class ReportStoreError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_config(raw: str) -> dict[str, Any]:
    try:
        config = json.loads(raw)
    except (TypeError, ValueError) as exc:
        raise ReportStoreError(
            "This saved report configuration is unreadable. Edit or recreate the report."
        ) from exc
    if not isinstance(config, dict):
        raise ReportStoreError(
            "This saved report configuration is unreadable. Edit or recreate the report."
        )
    return config


def _dataset_available(dataset_id: str) -> bool:
    connection = database.connect()
    try:
        row = connection.execute(
            "SELECT 1 FROM datasets WHERE id = ?", (dataset_id,)
        ).fetchone()
    finally:
        connection.close()
    return row is not None


def _isolation_enabled() -> bool:
    return get_settings().session_isolation_enabled


def _current_session() -> str:
    return current_session_or_anonymous()


def _row_session(row) -> str:
    try:
        return (row["session_id"] or "") if "session_id" in row.keys() else ""
    except Exception:
        return ""


def summary(row) -> dict[str, Any]:
    config = _parse_config(row["config_json"])
    return {
        "id": int(row["id"]),
        "dataset_id": row["dataset_id"],
        "dataset_filename": row["dataset_filename"],
        "dataset_available": _dataset_available(row["dataset_id"]),
        "name": row["name"],
        "description": row["description"],
        "template": row["template"],
        "version": row["version"],
        "sections": config.get("sections") or [],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
        "calculation_mode": "live",
    }


def list_reports(dataset_id: str | None = None) -> list[dict[str, Any]]:
    database.initialize()
    connection = database.connect()
    try:
        clauses = []
        params: list[Any] = []
        if dataset_id:
            clauses.append("dataset_id = ?")
            params.append(dataset_id)
        if _isolation_enabled():
            clauses.append("session_id = ?")
            params.append(_current_session())
        where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
        rows = connection.execute(
            f"SELECT * FROM reports{where} ORDER BY updated_at DESC, id DESC",
            tuple(params),
        ).fetchall()
    finally:
        connection.close()
    items: list[dict[str, Any]] = []
    for row in rows:
        try:
            items.append(summary(row))
        except ReportStoreError:
            logger.warning("Skipping unreadable saved report %s", row["id"])
    return items


def get_report(report_id: int) -> dict[str, Any]:
    database.initialize()
    connection = database.connect()
    try:
        row = connection.execute(
            "SELECT * FROM reports WHERE id = ?", (report_id,)
        ).fetchone()
    finally:
        connection.close()
    if row is None:
        raise ReportStoreError("That saved report no longer exists. Refresh the list.")
    if _isolation_enabled():
        row_session = (row["session_id"] or "") if "session_id" in row.keys() else ""
        if row_session and row_session != _current_session():
            raise ReportStoreError("That saved report no longer exists. Refresh the list.")
    return {
        **summary(row),
        "config": _parse_config(row["config_json"]),
        "mapping": json.loads(row["mapping_json"]),
        "filters": json.loads(row["filters_json"]),
    }


def save_report(
    *,
    dataset_id: str,
    dataset_filename: str,
    config: dict[str, Any],
) -> dict[str, Any]:
    database.initialize()
    now = _now()
    connection = database.connect()
    try:
        with connection:
            cursor = connection.execute(
                """
                INSERT INTO reports (
                    dataset_id, dataset_filename, name, description, template,
                    version, mapping_json, filters_json, config_json,
                    created_at, updated_at, session_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    dataset_id,
                    dataset_filename,
                    config["title"],
                    config.get("description") or "",
                    config.get("template") or "custom",
                    config.get("version") or "cleaned",
                    json.dumps(config.get("mapping") or {}, ensure_ascii=False),
                    json.dumps(config.get("filters") or {}, ensure_ascii=False),
                    json.dumps(config, ensure_ascii=False),
                    now,
                    now,
                    _current_session(),
                ),
            )
            report_id = int(cursor.lastrowid)
    finally:
        connection.close()
    return get_report(report_id)


def update_report(
    report_id: int,
    *,
    name: str | None = None,
    config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    existing = get_report(report_id)
    next_config = config if config is not None else existing["config"]
    if name:
        next_config = {**next_config, "title": name}
    now = _now()
    connection = database.connect()
    try:
        with connection:
            changed = connection.execute(
                """
                UPDATE reports
                SET name = ?, description = ?, template = ?, version = ?,
                    mapping_json = ?, filters_json = ?, config_json = ?, updated_at = ?
                WHERE id = ?
                """,
                (
                    next_config["title"],
                    next_config.get("description") or "",
                    next_config.get("template") or "custom",
                    next_config.get("version") or "cleaned",
                    json.dumps(next_config.get("mapping") or {}, ensure_ascii=False),
                    json.dumps(next_config.get("filters") or {}, ensure_ascii=False),
                    json.dumps(next_config, ensure_ascii=False),
                    now,
                    report_id,
                ),
            ).rowcount
    finally:
        connection.close()
    if not changed:
        raise ReportStoreError("That saved report no longer exists. Refresh the list.")
    return get_report(report_id)


def duplicate_report(report_id: int) -> dict[str, Any]:
    existing = get_report(report_id)
    base = existing["config"].get("title") or existing["name"]
    connection = database.connect()
    try:
        rows = connection.execute("SELECT name FROM reports").fetchall()
    finally:
        connection.close()
    existing_names = {row["name"].lower() for row in rows}
    candidate = f"{base} (copy)"[:120]
    number = 2
    while candidate.lower() in existing_names:
        candidate = f"{base} (copy {number})"[:120]
        number += 1
    config = {**existing["config"], "title": candidate}
    return save_report(
        dataset_id=existing["dataset_id"],
        dataset_filename=existing["dataset_filename"],
        config=config,
    )


def delete_report(report_id: int) -> None:
    # Ownership check (raises if not allowed).
    if _isolation_enabled():
        get_report(report_id)
    database.initialize()
    if _isolation_enabled():
        connection = database.connect()
        try:
            with connection:
                changed = connection.execute(
                    "DELETE FROM reports WHERE id = ? AND session_id = ?",
                    (report_id, _current_session()),
                ).rowcount
        finally:
            connection.close()
    else:
        connection = database.connect()
        try:
            with connection:
                changed = connection.execute(
                    "DELETE FROM reports WHERE id = ?", (report_id,)
                ).rowcount
        finally:
            connection.close()
    if not changed:
        raise ReportStoreError("That saved report no longer exists. Refresh the list.")
