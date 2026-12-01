"""SQLite connection and schema helpers.

The dataset library and assistant conversations share one local SQLite file.
Connections are short-lived (one per operation) because FastAPI runs sync
handlers in a thread pool; SQLite WAL mode plus a busy timeout keeps concurrent
reads and writes safe without holding a process-wide connection.
"""

from __future__ import annotations

import sqlite3
import threading
from pathlib import Path

from app.core.config import get_settings

_SCHEMA = """
CREATE TABLE IF NOT EXISTS datasets (
    id TEXT PRIMARY KEY,
    filename TEXT NOT NULL,
    file_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    uploaded_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    steps_json TEXT NOT NULL DEFAULT '[]',
    convert_types INTEGER NOT NULL DEFAULT 1,
    original_path TEXT NOT NULL,
    cleaned_path TEXT,
    original_rows INTEGER NOT NULL,
    original_columns INTEGER NOT NULL,
    current_rows INTEGER NOT NULL,
    current_columns INTEGER NOT NULL,
    session_id TEXT
);

CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    version TEXT NOT NULL CHECK (version IN ('original', 'cleaned')),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (dataset_id, version)
);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    answer_json TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dashboards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    version TEXT NOT NULL CHECK (version IN ('original', 'cleaned')),
    mapping_json TEXT NOT NULL,
    filters_json TEXT NOT NULL,
    widgets_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    session_id TEXT
);

CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dataset_id TEXT NOT NULL,
    dataset_filename TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    template TEXT NOT NULL,
    version TEXT NOT NULL CHECK (version IN ('original', 'cleaned')),
    mapping_json TEXT NOT NULL,
    filters_json TEXT NOT NULL,
    config_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    session_id TEXT
);

CREATE TABLE IF NOT EXISTS recommendation_reviews (
    dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
    version TEXT NOT NULL CHECK (version IN ('original', 'cleaned')),
    recommendation_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('open', 'acknowledged', 'dismissed')),
    reviewed_at TEXT NOT NULL,
    PRIMARY KEY (dataset_id, version, recommendation_id)
);

CREATE INDEX IF NOT EXISTS idx_datasets_uploaded_at
    ON datasets (uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conversation
    ON messages (conversation_id, id);
CREATE INDEX IF NOT EXISTS idx_dashboards_dataset
    ON dashboards (dataset_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_dataset
    ON reports (dataset_id, updated_at DESC);
"""

_lock = threading.Lock()
_initialized: set[str] = set()


def database_path() -> Path:
    """Absolute path to the SQLite file, with its parent created."""
    path = get_settings().database_path
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def initialize() -> None:
    """Create the database and every table exactly once per path."""
    path = database_path()
    key = str(path)
    with _lock:
        if key in _initialized:
            return
        connection = sqlite3.connect(path, timeout=15)
        try:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.execute("PRAGMA foreign_keys = ON")
            connection.executescript(_SCHEMA)
            # Backward-compatible column migrations for session isolation.
            for table in ("datasets", "reports", "dashboards"):
                columns = {
                    row[1] for row in connection.execute(f"PRAGMA table_info({table})")
                }
                if "session_id" not in columns:
                    connection.execute(
                        f"ALTER TABLE {table} ADD COLUMN session_id TEXT"
                    )
            connection.commit()
        finally:
            connection.close()
        _initialized.add(key)


def connect() -> sqlite3.Connection:
    """A foreign-key-enabled connection with row access by name."""
    initialize()
    connection = sqlite3.connect(database_path(), timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 15000")
    return connection


def reset_for_tests() -> None:
    """Forget the initialization cache after a test changes DATA_DIR."""
    with _lock:
        _initialized.clear()
