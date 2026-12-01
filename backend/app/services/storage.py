"""Persistent local dataset storage.

Dataset metadata lives in SQLite and the original upload plus an optional
cleaned CSV live under ``DATA_DIR/datasets/<id>/``. The public store API keeps
returning the same ``DatasetRecord`` objects, so analytics, cleaning, exports
and the assistant do not need to know whether a record came from memory or was
reloaded after a backend restart.

Every token is random and validated before it is used in a filesystem path.
Stored paths are relative and are checked against the dataset's own directory,
so a corrupted or tampered database row cannot read outside the data folder.
"""

from __future__ import annotations

import json
import logging
import os
import re
import secrets
import shutil
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

from app.core.config import get_settings
from app.core.session import current_session_or_anonymous
from app.services import database
from app.services.parsing import ParseError, parse_dataset

logger = logging.getLogger(__name__)

_ID_ALPHABET_RE = r"^[A-Za-z0-9_-]{16,64}$"
_ID_RE = re.compile(_ID_ALPHABET_RE)
_EXTENSIONS = {"CSV": ".csv", "XLSX": ".xlsx", "XLS": ".xls"}


class DatasetNotFound(Exception):
    """Raised when a token is unknown or no longer has stored data."""


class DatasetLimitError(Exception):
    """Raised when the local dataset library is full."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


@dataclass
class DatasetRecord:
    id: str
    filename: str
    file_type: str
    size_bytes: int
    uploaded_at: datetime
    original: pd.DataFrame
    steps: list[dict] = field(default_factory=list)
    convert_types: bool = True
    last_used: float = field(default_factory=time.time)
    lock: threading.RLock = field(default_factory=threading.RLock)
    updated_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))
    original_rows: int = 0
    original_columns: int = 0
    current_rows: int = 0
    current_columns: int = 0
    session_id: str = ""

    def current(self) -> pd.DataFrame:
        """Replay recorded steps onto the original. Never mutates the original."""
        if not self.steps:
            return self.original.copy(deep=True)

        # Imported lazily: the cleaning module is heavier than storage.
        from app.services import cleaning

        frame, _ = cleaning.replay(self.original, self.steps)
        return frame

    def summary(self) -> dict:
        return {
            "id": self.id,
            "filename": self.filename,
            "file_type": self.file_type,
            "size_bytes": self.size_bytes,
            "uploaded_at": self.uploaded_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
            "convert_types": self.convert_types,
            "cleaning_steps": len(self.steps),
            "rows": int(self.current_rows),
            "columns": int(self.current_columns),
            "original_rows": int(self.original_rows),
            "original_columns": int(self.original_columns),
            "has_cleaned": bool(self.steps),
        }


def _iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat()


def _relative(path: Path) -> str:
    return path.relative_to(get_settings().data_path).as_posix()


class DatasetStore:
    def __init__(self) -> None:
        self._records: dict[str, DatasetRecord] = {}
        self._lock = threading.RLock()

    # --- persistence helpers ------------------------------------------------

    def _dataset_dir(self, dataset_id: str) -> Path:
        return get_settings().dataset_storage_path / dataset_id

    def _safe_stored_path(self, dataset_id: str, stored: str | None) -> Path | None:
        if not stored:
            return None
        base = self._dataset_dir(dataset_id).resolve()
        candidate = (get_settings().data_path / stored).resolve()
        try:
            candidate.relative_to(base)
        except ValueError as exc:
            raise DatasetNotFound(dataset_id) from exc
        return candidate

    def _write_atomic(self, path: Path, data: bytes) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_name(f".{path.name}.tmp")
        temporary.write_bytes(data)
        os.replace(temporary, path)

    def _load(self, dataset_id: str) -> DatasetRecord:
        connection = database.connect()
        try:
            row = connection.execute(
                "SELECT * FROM datasets WHERE id = ?", (dataset_id,)
            ).fetchone()
        finally:
            connection.close()
        if row is None:
            raise DatasetNotFound(dataset_id)

        original_path = self._safe_stored_path(dataset_id, row["original_path"])
        if original_path is None or not original_path.is_file():
            logger.error("Stored original file is missing for dataset %s", dataset_id)
            raise DatasetNotFound(dataset_id)

        try:
            frame, _ = parse_dataset(row["filename"], original_path.read_bytes())
        except (ParseError, OSError):
            logger.exception("Stored dataset %s could not be reloaded", dataset_id)
            raise DatasetNotFound(dataset_id) from None

        try:
            steps = json.loads(row["steps_json"] or "[]")
            if not isinstance(steps, list):
                raise ValueError("steps must be a list")
        except (TypeError, ValueError):
            logger.exception("Invalid cleaning metadata for dataset %s", dataset_id)
            steps = []

        uploaded_at = datetime.fromisoformat(row["uploaded_at"])
        updated_at = datetime.fromisoformat(row["updated_at"])
        return DatasetRecord(
            id=row["id"],
            filename=row["filename"],
            file_type=row["file_type"],
            size_bytes=int(row["size_bytes"]),
            uploaded_at=uploaded_at,
            original=frame,
            steps=steps,
            convert_types=bool(row["convert_types"]),
            updated_at=updated_at,
            original_rows=int(row["original_rows"]),
            original_columns=int(row["original_columns"]),
            current_rows=int(row["current_rows"]),
            current_columns=int(row["current_columns"]),
            session_id=(row["session_id"] or "") if "session_id" in row.keys() else "",
        )

    # --- public API ---------------------------------------------------------

    def create(
        self,
        *,
        filename: str,
        file_type: str,
        size_bytes: int,
        frame: pd.DataFrame,
        data: bytes,
    ) -> DatasetRecord:
        settings = get_settings()
        database.initialize()
        connection = database.connect()
        try:
            count = int(connection.execute("SELECT COUNT(*) FROM datasets").fetchone()[0])
        finally:
            connection.close()
        if count >= settings.max_saved_datasets:
            raise DatasetLimitError(
                f"The local dataset library already holds {count} datasets, which is the "
                f"limit of {settings.max_saved_datasets}. Delete a dataset you no longer "
                "need, then upload this file again."
            )

        session_id = current_session_or_anonymous()
        dataset_id = secrets.token_urlsafe(24)
        folder = self._dataset_dir(dataset_id)
        extension = _EXTENSIONS.get(file_type, ".csv")
        original_path = folder / f"original{extension}"
        uploaded_at = datetime.now(timezone.utc)
        original = frame.copy(deep=True)
        summary_rows = int(original.shape[0])
        summary_columns = int(original.shape[1])

        try:
            folder.mkdir(parents=True, exist_ok=False)
            self._write_atomic(original_path, data)
            connection = database.connect()
            try:
                with connection:
                    connection.execute(
                        """
                        INSERT INTO datasets (
                            id, filename, file_type, size_bytes, uploaded_at, updated_at,
                            steps_json, convert_types, original_path, cleaned_path,
                            original_rows, original_columns, current_rows, current_columns,
                            session_id
                        ) VALUES (?, ?, ?, ?, ?, ?, '[]', 1, ?, NULL, ?, ?, ?, ?, ?)
                        """,
                        (
                            dataset_id,
                            filename,
                            file_type,
                            size_bytes,
                            _iso(uploaded_at),
                            _iso(uploaded_at),
                            _relative(original_path),
                            summary_rows,
                            summary_columns,
                            summary_rows,
                            summary_columns,
                            session_id,
                        ),
                    )
            finally:
                connection.close()
        except Exception:
            logger.exception("Could not persist upload %s", filename)
            shutil.rmtree(folder, ignore_errors=True)
            raise

        record = DatasetRecord(
            id=dataset_id,
            filename=filename,
            file_type=file_type,
            size_bytes=size_bytes,
            uploaded_at=uploaded_at,
            original=original,
            updated_at=uploaded_at,
            original_rows=summary_rows,
            original_columns=summary_columns,
            current_rows=summary_rows,
            current_columns=summary_columns,
            session_id=session_id,
        )
        with self._lock:
            self._records[record.id] = record
        return record

    def get(self, dataset_id: str) -> DatasetRecord:
        if not dataset_id or not _ID_RE.match(dataset_id):
            raise DatasetNotFound(dataset_id)
        with self._lock:
            record = self._records.get(dataset_id)
        if record is None:
            record = self._load(dataset_id)
            with self._lock:
                record = self._records.setdefault(dataset_id, record)
        settings = get_settings()
        if settings.session_isolation_enabled and record.session_id not in (
            "",
            current_session_or_anonymous(),
        ):
            raise DatasetNotFound(dataset_id)
        record.last_used = time.time()
        return record

    def persist(self, record: DatasetRecord) -> None:
        """Save the current cleaning state and cleaned CSV snapshot."""
        with record.lock:
            frame = record.current()
            folder = self._dataset_dir(record.id)
            cleaned_path = folder / "cleaned.csv"
            if record.steps:
                self._write_atomic(cleaned_path, frame.to_csv(index=False).encode("utf-8"))
                cleaned_stored: str | None = _relative(cleaned_path)
            else:
                cleaned_path.unlink(missing_ok=True)
                cleaned_stored = None

            record.current_rows = int(frame.shape[0])
            record.current_columns = int(frame.shape[1])
            record.original_rows = int(record.original.shape[0])
            record.original_columns = int(record.original.shape[1])
            record.updated_at = datetime.now(timezone.utc)

            connection = database.connect()
            try:
                with connection:
                    changed = connection.execute(
                        """
                        UPDATE datasets
                        SET steps_json = ?, convert_types = ?, cleaned_path = ?,
                            current_rows = ?, current_columns = ?, updated_at = ?
                        WHERE id = ?
                        """,
                        (
                            json.dumps(record.steps, ensure_ascii=False),
                            1 if record.convert_types else 0,
                            cleaned_stored,
                            record.current_rows,
                            record.current_columns,
                            _iso(record.updated_at),
                            record.id,
                        ),
                    ).rowcount
            finally:
                connection.close()
            if not changed:
                with self._lock:
                    self._records.pop(record.id, None)
                raise DatasetNotFound(record.id)

    def list_datasets(self) -> list[dict]:
        database.initialize()
        connection = database.connect()
        try:
            settings = get_settings()
            if settings.session_isolation_enabled:
                rows = connection.execute(
                    "SELECT * FROM datasets WHERE session_id = ? ORDER BY uploaded_at DESC, id DESC",
                    (current_session_or_anonymous(),),
                ).fetchall()
            else:
                rows = connection.execute(
                    "SELECT * FROM datasets ORDER BY uploaded_at DESC, id DESC"
                ).fetchall()
        finally:
            connection.close()
        items: list[dict] = []
        for row in rows:
            steps = []
            try:
                steps = json.loads(row["steps_json"] or "[]")
            except (TypeError, ValueError):
                steps = []
            items.append(
                {
                    "id": row["id"],
                    "filename": row["filename"],
                    "file_type": row["file_type"],
                    "size_bytes": int(row["size_bytes"]),
                    "uploaded_at": row["uploaded_at"],
                    "updated_at": row["updated_at"],
                    "convert_types": bool(row["convert_types"]),
                    "cleaning_steps": len(steps) if isinstance(steps, list) else 0,
                    "rows": int(row["current_rows"]),
                    "columns": int(row["current_columns"]),
                    "original_rows": int(row["original_rows"]),
                    "original_columns": int(row["original_columns"]),
                    "has_cleaned": bool(row["cleaned_path"]) and bool(steps),
                }
            )
        return items

    def drop(self, dataset_id: str) -> None:
        if not dataset_id or not _ID_RE.match(dataset_id):
            return
        settings = get_settings()
        if settings.session_isolation_enabled:
            try:
                record = self.get(dataset_id)
            except DatasetNotFound:
                return
            if record.session_id not in ("", current_session_or_anonymous()):
                return
        database.initialize()
        connection = database.connect()
        try:
            with connection:
                connection.execute("DELETE FROM datasets WHERE id = ?", (dataset_id,))
        finally:
            connection.close()
        with self._lock:
            self._records.pop(dataset_id, None)
        shutil.rmtree(self._dataset_dir(dataset_id), ignore_errors=True)

    def sweep(self) -> int:
        """Retained for API compatibility; persisted datasets never expire."""
        return 0

    def count(self) -> int:
        database.initialize()
        connection = database.connect()
        try:
            return int(connection.execute("SELECT COUNT(*) FROM datasets").fetchone()[0])
        finally:
            connection.close()

    def clear_cache(self) -> None:
        """For tests and diagnostics; does not delete persisted datasets."""
        with self._lock:
            self._records.clear()


store = DatasetStore()


def missing_dataset() -> DatasetNotFound:
    return DatasetNotFound("missing")
