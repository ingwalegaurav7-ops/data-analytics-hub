"""Stage 2 tests: upload, preview, profiling, cleaning, undo/reset and export.

Run from the backend directory:
    .venv/Scripts/python.exe -m pytest tests -q
"""

from __future__ import annotations

import io

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

CLEAN_CSV = (
    "name,amount,region,joined\n"
    "Asha,1200,North,2024-01-05\n"
    "Ravi,850,South,2024-01-06\n"
    "Meera,2400,West,2024-02-11\n"
    "Kabir,1750,East,2024-02-12\n"
)

MESSY_CSV = (
    "customer_id,customer,amount,region,signup,note\n"
    "001,Asha,1200, North ,2024-01-05, ok \n"
    "002,Ravi,,north,2024-03-04,ok\n"
    "002,Ravi,,north,2024-03-04,ok\n"
    "003,Meera,2400,WEST,2024-03-05,\n"
    "004,Kabir,1750,West,not-a-date,fine\n"
)

AMBIGUOUS_DATE_CSV = (
    "order,placed_on,total\n"
    "A-1,01/02/2024,120\n"
    "A-2,03/04/2024,150\n"
)


def upload(filename: str, content: bytes | str, content_type: str = "text/csv") -> dict:
    if isinstance(content, str):
        content = content.encode("utf-8")
    response = client.post(
        "/api/datasets",
        files={"file": (filename, content, content_type)},
    )
    assert response.status_code == 200, response.text
    return response.json()


def dataset_id(payload: dict) -> str:
    return payload["dataset"]["id"]


def clean_request(**overrides) -> dict:
    body = {
        "trim_whitespace": True,
        "standardize_text": False,
        "normalize_categories": False,
        "standardize_dates": True,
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


# --- Upload + preview ------------------------------------------------------


def test_upload_clean_csv() -> None:
    payload = upload("sales.csv", CLEAN_CSV)
    meta = payload["dataset"]

    assert meta["filename"] == "sales.csv"
    assert meta["file_type"] == "CSV"
    assert meta["rows"] == 4
    assert meta["columns"] == 4
    assert meta["size_bytes"] == len(CLEAN_CSV.encode())
    kinds = {column["name"]: column["kind"] for column in meta["column_types"]}
    assert kinds["amount"] == "numeric"
    assert kinds["joined"] == "date"
    assert kinds["name"] == "text"

    preview = payload["preview"]
    assert preview["total_rows"] == 4
    assert preview["rows"][0] == ["Asha", "1200", "North", "2024-01-05"]
    assert preview["columns"][1]["kind"] == "numeric"

    profile = payload["profile"]
    assert profile["summary"]["duplicate_rows"] == 0
    assert profile["summary"]["missing_cells"] == 0
    assert profile["summary"]["quality_score"] == 100.0
    amount = next(c for c in profile["columns"] if c["name"] == "amount")
    assert amount["numeric"]["mean"] == pytest.approx(1550.0)
    assert amount["missing_count"] == 0


def test_preview_pagination() -> None:
    sid = dataset_id(upload("sales.csv", CLEAN_CSV))
    page = client.get(f"/api/datasets/{sid}/preview", params={"page": 2, "page_size": 5})
    assert page.status_code == 200
    body = page.json()
    assert body["total_rows"] == 4
    assert body["total_pages"] == 1
    assert body["page"] == 1  # clamped to the last available page

    wide = CLEAN_CSV + "".join(f"Person{i},{i * 10},North,2024-03-0{(i % 9) + 1}\n" for i in range(1, 30))
    sid2 = dataset_id(upload("wide.csv", wide))
    second = client.get(f"/api/datasets/{sid2}/preview", params={"page": 2, "page_size": 10}).json()
    assert second["page"] == 2
    assert len(second["rows"]) == 10
    assert second["total_rows"] == 33


def test_profile_messy_csv() -> None:
    payload = upload("messy.csv", MESSY_CSV)
    profile = payload["profile"]
    columns = {column["name"]: column for column in profile["columns"]}

    assert profile["summary"]["duplicate_rows"] == 1
    # Two rows have a blank amount (the duplicated Ravi row accounts for both).
    assert columns["amount"]["missing_count"] == 2
    assert columns["amount"]["missing_pct"] == 40.0
    assert columns["region"]["whitespace_issues"] == 1
    assert columns["region"]["categories"]["inconsistent_groups"] >= 1
    assert columns["signup"]["kind"] == "date"
    assert columns["signup"]["date"]["invalid_count"] == 1
    assert columns["customer_id"]["identifier_like"] is True
    assert any("missing" in issue.lower() for issue in profile["summary"]["issues"])


def test_upload_xlsx() -> None:
    frame = pd.DataFrame(
        {
            "item": ["Pen", "Notebook"],
            "qty": [3, 5],
            "price": [20.5, 99.0],
            "bought_on": pd.to_datetime(["2024-05-01", "2024-05-02"]),
        }
    )
    buffer = io.BytesIO()
    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        frame.to_excel(writer, index=False, sheet_name="Sheet1")

    payload = upload(
        "stock.xlsx",
        buffer.getvalue(),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    meta = payload["dataset"]
    assert meta["file_type"] == "XLSX"
    assert meta["rows"] == 2
    assert payload["preview"]["rows"][0][:3] == ["Pen", "3", "20.5"]
    kinds = {column["name"]: column["kind"] for column in meta["column_types"]}
    assert kinds["qty"] == "numeric"
    assert kinds["bought_on"] == "date"


def test_upload_rejects_bad_inputs() -> None:
    unsupported = client.post(
        "/api/datasets", files={"file": ("notes.txt", b"hello", "text/plain")}
    )
    assert unsupported.status_code == 400
    assert "Unsupported file type" in unsupported.json()["detail"]

    empty = client.post("/api/datasets", files={"file": ("empty.csv", b"", "text/csv")})
    assert empty.status_code == 400
    assert "empty" in empty.json()["detail"].lower()

    header_only = client.post(
        "/api/datasets", files={"file": ("headers.csv", b"a,b\n", "text/csv")}
    )
    assert header_only.status_code == 400
    assert "no data rows" in header_only.json()["detail"].lower()

    corrupt = client.post(
        "/api/datasets",
        files={"file": ("broken.xlsx", b"PK\x03\x04not really a workbook", "application/octet-stream")},
    )
    assert corrupt.status_code == 400
    assert "excel" in corrupt.json()["detail"].lower()


def test_unknown_and_traversal_tokens_are_rejected() -> None:
    for token in ("abc", "../../etc/passwd", "..%2F..%2Fetc", "x" * 40):
        response = client.get(f"/api/datasets/{token}")
        assert response.status_code in {404, 400}, response.text


# --- Cleaning --------------------------------------------------------------


def test_cleaning_preview_does_not_change_data() -> None:
    payload = upload("messy.csv", MESSY_CSV)
    sid = dataset_id(payload)
    before = client.get(f"/api/datasets/{sid}/profile").json()["profile"]["summary"]

    preview = client.post(
        f"/api/datasets/{sid}/cleaning/preview",
        json=clean_request(remove_duplicates=True),
    )
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["applied"] == 0
    assert body["after_rows"] == 4
    assert body["comparison"]["rows_removed"] == 1
    assert body["history"] if "history" in body else True

    after = client.get(f"/api/datasets/{sid}/profile").json()["profile"]["summary"]
    assert after == before, "Preview must not modify the stored dataset"

    history = client.get(f"/api/datasets/{sid}/history").json()
    assert history["history"] == []


def test_clean_apply_missing_values_duplicates_and_formatting() -> None:
    payload = upload("messy.csv", MESSY_CSV)
    sid = dataset_id(payload)

    response = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(
            remove_duplicates=True,
            normalize_categories=True,
            numeric_missing={"strategy": "median", "columns": ["amount"]},
            text_missing={"strategy": "custom", "columns": ["note"], "custom_value": "n/a"},
        ),
    )
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["applied"] >= 4
    assert body["dataset"]["rows"] == 4
    assert body["dataset"]["columns"] == 6
    assert body["comparison"]["before"]["missing_cells"] > body["comparison"]["after"]["missing_cells"]

    profile = client.get(f"/api/datasets/{sid}/profile").json()["profile"]
    columns = {column["name"]: column for column in profile["columns"]}
    assert columns["amount"]["missing_count"] == 0
    assert columns["note"]["missing_count"] == 0
    assert columns["region"]["whitespace_issues"] == 0
    # 'North ' and 'north' collapse to "North"; 'WEST' and 'West' collapse to "West".
    assert columns["region"]["unique_count"] == 2
    assert len(client.get(f"/api/datasets/{sid}/history").json()["history"]) == body["applied"]


def test_identifiers_are_never_averaged() -> None:
    payload = upload("messy.csv", MESSY_CSV)
    sid = dataset_id(payload)

    response = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(
            numeric_missing={"strategy": "mean", "columns": ["customer_id", "amount"]}
        ),
    )
    assert response.status_code == 200
    body = response.json()
    warnings = " ".join(
        warning for result in body["results"] for warning in result.get("warnings", [])
    )
    assert "identifier" in warnings.lower()

    preview = client.get(f"/api/datasets/{sid}/preview").json()
    id_index = [c["name"] for c in preview["columns"]].index("customer_id")
    assert [row[id_index] for row in preview["rows"]] == ["001", "002", "002", "003", "004"]


def test_ambiguous_dates_are_left_alone() -> None:
    payload = upload("orders.csv", AMBIGUOUS_DATE_CSV)
    sid = dataset_id(payload)
    profile = payload["profile"]
    placed = next(c for c in profile["columns"] if c["name"] == "placed_on")
    assert placed["kind"] == "text"
    assert placed["date"]["ambiguous"] is True

    body = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(standardize_dates=True),
    ).json()
    warnings = " ".join(
        warning for result in body["results"] for warning in result.get("warnings", [])
    )
    assert "ambiguous" in warnings.lower()
    preview = client.get(f"/api/datasets/{sid}/preview").json()
    assert preview["rows"][0][1] == "01/02/2024"


def test_rename_and_drop_columns() -> None:
    sid = dataset_id(upload("clean.csv", CLEAN_CSV))
    body = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(
            rename_columns=[{"source": "amount", "target": "revenue_inr"}],
            drop_columns=["region"],
        ),
    ).json()

    names = [column["name"] for column in body["dataset"]["column_types"]]
    assert names == ["name", "revenue_inr", "joined"]
    assert body["comparison"]["columns_before"] == 4
    assert body["comparison"]["columns_after"] == 3
    assert body["comparison"]["renamed_columns"] == [{"from": "amount", "to": "revenue_inr"}]

    invalid = client.post(
        f"/api/datasets/{sid}/cleaning/preview",
        json=clean_request(drop_columns=["name", "revenue_inr", "joined"]),
    )
    assert invalid.status_code == 400
    assert "at least one column" in invalid.json()["detail"].lower()


def test_undo_and_reset_restore_the_original() -> None:
    payload = upload("clean.csv", CLEAN_CSV)
    sid = dataset_id(payload)
    original_rows = payload["dataset"]["rows"]

    # Ask for exactly two steps: the default trim/date passes would also be
    # recorded as (no-op) history entries on an already tidy file.
    two_steps = dict(
        trim_whitespace=False,
        standardize_dates=False,
        remove_duplicates=True,
        drop_columns=["region"],
    )
    applied = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(**two_steps),
    ).json()
    assert applied["dataset"]["columns"] == 3
    assert len(client.get(f"/api/datasets/{sid}/history").json()["history"]) == 2

    undone = client.post(f"/api/datasets/{sid}/undo")
    assert undone.status_code == 200
    assert undone.json()["dataset"]["columns"] == 4
    assert undone.json()["can_undo"] is True

    client.post(f"/api/datasets/{sid}/undo")
    state = client.post(f"/api/datasets/{sid}/undo")
    assert state.status_code == 400  # nothing left to undo

    applied_again = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(**two_steps),
    ).json()
    assert applied_again["dataset"]["columns"] == 3

    reset = client.post(f"/api/datasets/{sid}/reset")
    assert reset.status_code == 200
    body = reset.json()
    assert body["dataset"]["rows"] == original_rows
    assert body["dataset"]["columns"] == 4
    assert body["can_undo"] is False
    assert client.get(f"/api/datasets/{sid}/history").json()["history"] == []


def test_outliers_can_be_flagged() -> None:
    csv = "value,tag\n" + "".join(f"{v},x\n" for v in [10, 11, 9, 10, 12, 11, 10, 900])
    sid = dataset_id(upload("outliers.csv", csv))
    preview = client.post(
        f"/api/datasets/{sid}/cleaning/preview",
        json=clean_request(outliers={"strategy": "flag", "columns": ["value"]}),
    ).json()
    assert any(
        column["name"] == "value outlier" for column in preview["preview"]["columns"]
    )
    yes_values = [
        row[-1] for row in preview["preview"]["rows"] if row[0] == "900"
    ]
    assert yes_values == ["yes"]


# --- Export ----------------------------------------------------------------


def test_export_csv_xlsx_and_summary() -> None:
    payload = upload("messy.csv", MESSY_CSV)
    sid = dataset_id(payload)
    client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json=clean_request(
            remove_duplicates=True,
            numeric_missing={"strategy": "median", "columns": ["amount"]},
        ),
    )

    csv_response = client.get(f"/api/datasets/{sid}/export", params={"format": "csv"})
    assert csv_response.status_code == 200
    assert "messy-cleaned.csv" in csv_response.headers["content-disposition"]
    text = csv_response.content.decode("utf-8-sig")
    assert text.splitlines()[0].startswith("customer_id,customer,amount")
    assert "001" in text, "Leading zeros in identifiers must survive the export"

    xlsx_response = client.get(f"/api/datasets/{sid}/export", params={"format": "xlsx"})
    assert xlsx_response.status_code == 200
    assert "messy-cleaned.xlsx" in xlsx_response.headers["content-disposition"]
    exported = pd.read_excel(io.BytesIO(xlsx_response.content), dtype=object)
    assert exported.shape[0] == 4
    assert exported.iloc[0]["customer_id"] == "001"
    assert float(exported.iloc[0]["amount"]) == 1200.0

    summary = client.get(f"/api/datasets/{sid}/export", params={"format": "summary"})
    assert summary.status_code == 200
    body = summary.content.decode("utf-8")
    assert "Cleaning summary" in body
    assert "Remove duplicate rows" in body
    assert "Data Analytics Hub" in body

    bad_format = client.get(f"/api/datasets/{sid}/export", params={"format": "pdf"})
    assert bad_format.status_code == 422


def test_health_reports_current_stage() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert body["stage"] == 6
