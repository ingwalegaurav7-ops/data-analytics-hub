"""Persistence and conversation regression tests for the Stage 4.2 preparation.

These exercise the SQLite metadata store, on-disk original/cleaned files,
per-dataset/version chat history, cascade deletion and the distinct refusal
categories. ``store.clear_cache()`` stands in for a backend process restart:
the in-memory objects disappear while the database and files remain.
"""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import app
from app.services import conversations
from app.services.storage import store

client = TestClient(app)

EMPTY_FILTERS = {"date": None, "categories": [], "numeric": []}

SALES_CSV = (
    "Order_ID,Order_Date,Product,Category,City,Unit_Price_INR,Quantity\n"
    "A1,2024-01-01,Notebook,Stationery,Delhi,100,1\n"
    "A2,2024-02-01,Pen,Stationery,Mumbai,250,2\n"
    "A2,2024-02-01,Pen,Stationery,Mumbai,250,2\n"
    "A3,2024-03-01,Chair,Furniture,Delhi,1000,1\n"
)

NO_DATE_CSV = (
    "item,score,group\n"
    "A,12,control\n"
    "B,18,control\n"
    "C,9,treatment\n"
)


def upload(filename: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (filename, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def suggestions(dataset_id: str) -> dict:
    response = client.get(f"/api/datasets/{dataset_id}/analytics/columns")
    assert response.status_code == 200, response.text
    return response.json()["suggestions"]


def ask(dataset_id: str, mapping: dict, question: str, version: str = "cleaned") -> dict:
    response = client.post(
        f"/api/datasets/{dataset_id}/assistant/query",
        json={
            "version": version,
            "mapping": mapping,
            "filters": EMPTY_FILTERS,
            "question": question,
            "history": [],
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def clean_request(**overrides) -> dict:
    body = {
        "trim_whitespace": False,
        "standardize_text": False,
        "normalize_categories": False,
        "standardize_dates": False,
        "convert_types": True,
        "remove_duplicates": False,
        "numeric_missing": {"strategy": "none", "columns": []},
        "text_missing": {"strategy": "none", "columns": []},
        "outliers": {"strategy": "none", "columns": []},
        "rename_columns": [],
        "drop_columns": [],
    }
    body.update(overrides)
    return body


def delete(dataset_id: str) -> None:
    response = client.delete(f"/api/datasets/{dataset_id}")
    assert response.status_code == 200, response.text


def test_library_persists_original_cleaned_and_metadata_after_cache_clear() -> None:
    dataset_id = upload("library-persistence.csv", SALES_CSV)
    mapping = suggestions(dataset_id)

    listing = client.get("/api/datasets").json()
    saved = next(item for item in listing["datasets"] if item["id"] == dataset_id)
    assert saved["filename"] == "library-persistence.csv"
    assert saved["rows"] == 4
    assert saved["columns"] == 7
    assert saved["has_cleaned"] is False
    assert Path(get_settings().dataset_storage_path / dataset_id / "original.csv").is_file()

    applied = client.post(
        f"/api/datasets/{dataset_id}/cleaning/apply",
        json=clean_request(remove_duplicates=True),
    )
    assert applied.status_code == 200, applied.text
    assert applied.json()["dataset"]["rows"] == 3

    listing = client.get("/api/datasets").json()
    saved = next(item for item in listing["datasets"] if item["id"] == dataset_id)
    assert saved["has_cleaned"] is True
    assert saved["cleaning_steps"] == 1
    assert saved["rows"] == 3
    assert saved["original_rows"] == 4
    assert Path(get_settings().dataset_storage_path / dataset_id / "cleaned.csv").is_file()

    # Simulate a backend restart: no in-memory record, only SQLite + files.
    store.clear_cache()

    metadata = client.get(f"/api/datasets/{dataset_id}")
    assert metadata.status_code == 200, metadata.text
    assert metadata.json()["dataset"]["rows"] == 3
    assert metadata.json()["dataset"]["original_rows"] == 4

    cleaned = client.get(f"/api/datasets/{dataset_id}/preview", params={"version": "cleaned"})
    original = client.get(f"/api/datasets/{dataset_id}/preview", params={"version": "original"})
    assert cleaned.status_code == 200 and cleaned.json()["total_rows"] == 3
    assert original.status_code == 200 and original.json()["total_rows"] == 4
    assert cleaned.json()["version_label"] == "Cleaned data"
    assert original.json()["version_label"] == "Original upload"

    # The assistant and analytics endpoints can also use the reloaded record.
    revenue = ask(dataset_id, mapping, "What is my total revenue?")
    assert revenue["supported"] is True
    assert revenue["data_source"]["rows_analysed"] == 3

    delete(dataset_id)
    assert not Path(get_settings().dataset_storage_path / dataset_id).exists()
    assert all(item["id"] != dataset_id for item in client.get("/api/datasets").json()["datasets"])


def test_conversations_are_saved_per_dataset_and_version_and_cascade() -> None:
    dataset_id = upload("conversation-sales.csv", SALES_CSV)
    mapping = suggestions(dataset_id)

    empty = client.get(
        f"/api/datasets/{dataset_id}/assistant/conversation",
        params={"version": "cleaned"},
    )
    assert empty.status_code == 200
    assert empty.json()["messages"] == []

    first = ask(dataset_id, mapping, "What is my total revenue?")
    second = ask(dataset_id, mapping, "Summarize this dataset.")

    saved = client.get(
        f"/api/datasets/{dataset_id}/assistant/conversation",
        params={"version": "cleaned"},
    ).json()
    assert [message["role"] for message in saved["messages"]] == [
        "user",
        "assistant",
        "user",
        "assistant",
    ]
    assert saved["messages"][0]["content"] == "What is my total revenue?"
    assert saved["messages"][1]["answer"]["answer"] == first["answer"]
    assert saved["messages"][3]["answer"]["intent"] == second["intent"]
    assert saved["version_label"] == "Cleaned data"

    original = client.get(
        f"/api/datasets/{dataset_id}/assistant/conversation",
        params={"version": "original"},
    ).json()
    assert original["messages"] == []

    other_id = upload("conversation-other.csv", NO_DATE_CSV)
    other_mapping = suggestions(other_id)
    ask(other_id, other_mapping, "How many rows are there?")
    other_saved = client.get(
        f"/api/datasets/{other_id}/assistant/conversation",
        params={"version": "cleaned"},
    ).json()
    assert len(other_saved["messages"]) == 2
    assert other_saved["messages"][0]["content"] == "How many rows are there?"

    cleared = client.delete(
        f"/api/datasets/{dataset_id}/assistant/conversation",
        params={"version": "cleaned"},
    )
    assert cleared.status_code == 200
    assert cleared.json()["cleared"] is True
    assert conversations.message_count(dataset_id, "cleaned") == 0
    assert (
        client.get(
            f"/api/datasets/{dataset_id}/assistant/conversation",
            params={"version": "cleaned"},
        ).json()["messages"]
        == []
    )

    # Deleting the dataset cascades to the other version's saved messages.
    ask(dataset_id, mapping, "How many rows are there?", version="original")
    assert conversations.message_count(dataset_id, "original") == 2
    delete(dataset_id)
    assert conversations.message_count(dataset_id, "original") == 0
    assert (
        client.get(
            f"/api/datasets/{dataset_id}/assistant/conversation",
            params={"version": "original"},
        ).status_code
        == 404
    )


def test_distinct_refusal_categories_and_available_columns() -> None:
    dataset_id = upload("refusal-sales.csv", SALES_CSV)
    mapping = suggestions(dataset_id)

    prediction = ask(dataset_id, mapping, "What will my sales be next month?")
    assert prediction["supported"] is False
    assert prediction["error_kind"] == "prediction_request"
    assert "Stage 4.3" in prediction["answer"]
    assert "forecast" in prediction["answer"].lower()

    advice = ask(dataset_id, mapping, "Should I fire my sales team?")
    assert advice["error_kind"] == "advice_request"
    assert "recommend" in advice["answer"].lower()
    assert "prediction" not in advice["answer"].lower()

    missing = ask(dataset_id, mapping, "What is the average of NotAColumn?")
    assert missing["error_kind"] == "missing_column"
    assert "notacolumn" in missing["answer"].lower()
    assert "Order_Date" in missing["answer"]

    ambiguous = ask(dataset_id, mapping, "What is the average?")
    assert ambiguous["error_kind"] == "ambiguous_mapping"
    assert "Unit_Price_INR" in ambiguous["answer"]

    no_date_id = upload("refusal-no-date.csv", NO_DATE_CSV)
    no_date_mapping = suggestions(no_date_id)
    no_date = ask(no_date_id, no_date_mapping, "Show monthly sales trends.")
    assert no_date["error_kind"] == "missing_date_column"
    assert "score" in no_date["answer"]
    assert "item" in no_date["answer"]

    unsupported = ask(dataset_id, mapping, "What is the median of Product?")
    assert unsupported["error_kind"] == "unsupported_calculation"

    missing_dataset = client.post(
        f"/api/datasets/{'z' * 24}/assistant/query",
        json={
            "version": "cleaned",
            "mapping": mapping,
            "filters": EMPTY_FILTERS,
            "question": "What is my total revenue?",
            "history": [],
        },
    )
    assert missing_dataset.status_code == 404
    assert "local library" in missing_dataset.json()["detail"]
