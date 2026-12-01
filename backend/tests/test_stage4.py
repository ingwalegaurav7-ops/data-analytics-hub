"""Stage 4.1 AI Data Analyst tests.

The assistant must calculate every number deterministically, respect filters,
support both dataset versions, refuse unsupported questions, and never invent a
column or a revenue measure. These tests use a deliberately messy sales file:
currency symbols, a thousands separator, a blank quantity, inconsistent product
casing and duplicate order rows.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

MESSY_SALES_CSV = (
    "Order_ID,Order_Date,Product,Category,City,Unit_Price_INR,Quantity,Customer_ID,Cost_INR\n"
    'ORD-1001,2024-01-05, notebook ,Stationery,Delhi,"₹1,000",2,C001,600\n'
    "ORD-1002,2024-02-10,Pen,Stationery,Mumbai,250,1,C002,150\n"
    "ORD-1002,2024-02-10,Notebook,Stationery,Mumbai,50,4,C002,120\n"
    "ORD-1003,2024-03-01,Chair,Furniture,Delhi,1000,1,C003,700\n"
    "ORD-1003,2024-03-01,Lamp,Furniture,Delhi,300,2,C003,400\n"
    'ORD-1004,2024-03-15,Desk,Furniture,Delhi,"₹1,500",,C004,900\n'
    "ORD-1005,2024-04-02,Pen,Stationery,Delhi,250,10,C005,1500\n"
)

GENERIC_CSV = (
    "experiment,batch,score,group\n"
    "A,1,12.5,control\n"
    "B,1,18.0,control\n"
    "C,2,9.5,treatment\n"
    "D,2,21.5,treatment\n"
)

ANOMALY_CSV = (
    "Order_ID,Order_Date,Product,Category,City,Unit_Price_INR,Quantity\n"
    "A1,2024-01-01,Basic,Stationery,Delhi,100,1\n"
    "A2,2024-01-02,Basic,Stationery,Delhi,110,1\n"
    "A3,2024-01-03,Basic,Stationery,Delhi,90,1\n"
    "A4,2024-01-04,Basic,Stationery,Delhi,105,1\n"
    "A5,2024-01-05,Basic,Stationery,Delhi,95,1\n"
    "A6,2024-01-06,Basic,Stationery,Delhi,100,1\n"
    "A7,2024-01-07,Basic,Stationery,Delhi,120,1\n"
    "A8,2024-01-08,Basic,Stationery,Delhi,85,1\n"
    "A9,2024-01-09,Basic,Stationery,Delhi,115,1\n"
    "A10,2024-01-10,Basic,Stationery,Delhi,105,1\n"
    "A11,2024-01-11,Basic,Stationery,Delhi,90,1\n"
    "A12,2024-01-12,Bulk,Stationery,Delhi,10000,1\n"
)

EMPTY_FILTERS = {"date": None, "categories": [], "numeric": []}


def upload(filename: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (filename, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


@pytest.fixture(scope="module")
def sales() -> tuple[str, dict]:
    dataset_id = upload("messy-sales.csv", MESSY_SALES_CSV)
    catalog = client.get(f"/api/datasets/{dataset_id}/analytics/columns").json()
    mapping = catalog["suggestions"]
    assert mapping["product"] == "Product"
    assert mapping["category"] == "Category"
    assert mapping["location"] == "City"
    return dataset_id, mapping


def ask(
    dataset_id: str,
    mapping: dict,
    question: str,
    *,
    version: str = "cleaned",
    filters: dict | None = None,
    history: list[dict] | None = None,
) -> dict:
    response = client.post(
        f"/api/datasets/{dataset_id}/assistant/query",
        json={
            "version": version,
            "mapping": mapping,
            "filters": filters or EMPTY_FILTERS,
            "question": question,
            "history": history or [],
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def fact_map(payload: dict) -> dict[str, dict]:
    return {item["label"]: item for item in payload["facts"]}


def row_map(payload: dict) -> dict[str, list]:
    first = payload["table"]["columns"][0]
    return {str(row[0]): row for row in payload["table"]["rows"]}


# --- Deterministic calculations -------------------------------------------


def test_total_revenue_handles_currency_symbols_and_blank_values(sales) -> None:
    dataset_id, mapping = sales
    body = ask(dataset_id, mapping, "What is my total revenue?")

    assert body["supported"] is True
    assert body["intent"] == "total_revenue"
    assert body["mode"] == "deterministic"
    facts = fact_map(body)
    # (1000*2) + (250*1) + (50*4) + (1000*1) + (300*2) + (250*10), with the
    # blank quantity row excluded rather than imputed.
    assert facts["Total revenue"]["value"] == 6550
    assert facts["Rows contributing"]["value"] == 6
    assert "₹6,550" in facts["Total revenue"]["display"]
    assert any("no usable revenue" in warning for warning in body["warnings"])
    assert body["data_source"]["rows_analysed"] == 7
    assert body["data_source"]["total_rows"] == 7


def test_top_product_and_category_revenue(sales) -> None:
    dataset_id, mapping = sales
    top = ask(dataset_id, mapping, "Which product has the highest sales?")
    assert top["intent"] == "highest_group"
    assert fact_map(top)["Leader"]["value"] == "Pen"
    assert fact_map(top)["Revenue"]["value"] == 2750

    category = ask(dataset_id, mapping, "What is revenue by category?")
    assert category["supported"] is True
    rows = row_map(category)
    assert rows["Stationery"][1] == "₹4,950"
    assert rows["Furniture"][1] == "₹1,600"


def test_city_and_poorly_performing_category(sales) -> None:
    dataset_id, mapping = sales
    city = ask(dataset_id, mapping, "Which city generates the most revenue?")
    assert fact_map(city)["Leader"]["value"] == "Delhi"
    assert fact_map(city)["Revenue"]["value"] == 6100

    poor = ask(dataset_id, mapping, "Which category is performing poorly?")
    assert poor["intent"] == "lowest_group"
    assert fact_map(poor)["Leader"]["value"] == "Furniture"
    assert fact_map(poor)["Revenue"]["value"] == 1600


def test_monthly_trend_uses_actual_period_totals(sales) -> None:
    dataset_id, mapping = sales
    body = ask(dataset_id, mapping, "Show monthly sales trends.")
    assert body["intent"] == "trend"
    facts = fact_map(body)
    assert facts["Periods"]["value"] == 4
    assert facts["Latest month"]["value"] == 2500
    assert facts["Strongest month"]["value"] == "Apr 2024"

    chart = body["chart"]
    assert chart["type"] == "area"
    assert [point["label"] for point in chart["points"]] == [
        "Jan 2024",
        "Feb 2024",
        "Mar 2024",
        "Apr 2024",
    ]
    assert [point["value"] for point in chart["points"]] == [2000, 450, 1600, 2500]


def test_orders_and_average_order_value_use_distinct_order_ids(sales) -> None:
    dataset_id, mapping = sales
    orders = ask(dataset_id, mapping, "How many orders were placed?")
    assert orders["intent"] == "order_count"
    # ORD-1002 and ORD-1003 each appear twice.
    assert fact_map(orders)["Orders"]["value"] == 5

    aov = ask(dataset_id, mapping, "What is the average order value?")
    assert aov["intent"] == "average_order_value"
    assert fact_map(aov)["Orders"]["value"] == 5
    assert fact_map(aov)["Average order value"]["value"] == 1310


def test_summary_reports_mapping_and_real_statistics(sales) -> None:
    dataset_id, mapping = sales
    body = ask(dataset_id, mapping, "Summarize this dataset.")
    assert body["intent"] == "summary"
    assert body["supported"] is True
    assert fact_map(body)["Rows"]["value"] == 7
    assert fact_map(body)["Columns"]["value"] == 9
    assert "Top product: Pen" in body["answer"]
    assert body["table"]["rows"]


# --- Filters and dataset versions -----------------------------------------


def test_active_filters_change_calculated_answers(sales) -> None:
    dataset_id, mapping = sales
    filters = {
        "date": None,
        "categories": [{"column": "Category", "values": ["Stationery"]}],
        "numeric": [],
    }
    body = ask(dataset_id, mapping, "What is my total revenue?", filters=filters)
    assert fact_map(body)["Total revenue"]["value"] == 4950
    assert body["data_source"]["rows_analysed"] == 4
    assert body["data_source"]["filters"]

    date_filters = {
        "date": {"column": "Order_Date", "start": "2024-01-01", "end": "2024-03-31"},
        "categories": [],
        "numeric": [],
    }
    first_quarter = ask(dataset_id, mapping, "What is my total revenue?", filters=date_filters)
    assert fact_map(first_quarter)["Total revenue"]["value"] == 4050


def test_original_and_cleaned_versions_are_both_supported(sales) -> None:
    dataset_id, mapping = sales
    original = ask(dataset_id, mapping, "What is my total revenue?", version="original")
    cleaned = ask(dataset_id, mapping, "What is my total revenue?", version="cleaned")
    assert original["data_source"]["version"] == "original"
    assert original["data_source"]["version_label"] == "Original upload"
    assert cleaned["data_source"]["version"] == "cleaned"
    assert cleaned["data_source"]["version_label"] == "Cleaned data"
    assert fact_map(original)["Total revenue"]["value"] == 6550


# --- Refusals and validation ----------------------------------------------


def test_unsupported_question_is_refused_without_guessing(sales) -> None:
    dataset_id, mapping = sales
    body = ask(dataset_id, mapping, "Should I fire my sales team?")
    assert body["supported"] is False
    assert body["error_kind"] == "advice_request"
    assert body["facts"] == []
    assert "recommendation" in body["answer"]
    assert body["capabilities"]

    unrelated = ask(dataset_id, mapping, "How old is the CEO?")
    assert unrelated["supported"] is False


def test_invalid_column_reference_is_named_not_substituted(sales) -> None:
    dataset_id, mapping = sales
    body = ask(dataset_id, mapping, "What is the average of NotAColumn?")
    assert body["supported"] is False
    assert "notacolumn" in body["answer"].lower()
    assert body["facts"] == []


def test_revenue_is_not_invented_without_a_revenue_measure() -> None:
    dataset_id = upload("experiment.csv", GENERIC_CSV)
    mapping = client.get(f"/api/datasets/{dataset_id}/analytics/columns").json()["suggestions"]
    body = ask(dataset_id, mapping, "What is my total revenue?")
    assert body["supported"] is False
    assert "can't calculate revenue" in body["answer"].lower()

    summary = ask(dataset_id, mapping, "Summarize this dataset.")
    assert summary["supported"] is True
    assert fact_map(summary)["Rows"]["value"] == 4


def test_missing_dataset_returns_a_clear_404(sales) -> None:
    _, mapping = sales
    response = client.post(
        f"/api/datasets/{'a' * 24}/assistant/query",
        json={
            "version": "cleaned",
            "mapping": mapping,
            "filters": EMPTY_FILTERS,
            "question": "What is my total revenue?",
        },
    )
    assert response.status_code == 404
    detail = response.json()["detail"].lower()
    assert "deleted" in detail
    assert "datasets" in detail


def test_overlong_question_is_rejected(sales) -> None:
    dataset_id, mapping = sales
    response = client.post(
        f"/api/datasets/{dataset_id}/assistant/query",
        json={
            "version": "cleaned",
            "mapping": mapping,
            "filters": EMPTY_FILTERS,
            "question": "revenue " * 100,
        },
    )
    assert response.status_code == 422


# --- Anomalies and assistant metadata -------------------------------------


def test_unusual_values_use_a_robust_rule() -> None:
    dataset_id = upload("anomaly.csv", ANOMALY_CSV)
    mapping = client.get(f"/api/datasets/{dataset_id}/analytics/columns").json()["suggestions"]
    body = ask(dataset_id, mapping, "Are there any unusual sales patterns?")
    assert body["intent"] == "unusual_values"
    assert body["supported"] is True
    assert fact_map(body)["Unusual values"]["value"] >= 1
    assert body["table"]["rows"]
    assert "IQR" in body["calculation"]


def test_ai_status_is_deterministic_without_a_key() -> None:
    status = client.get("/api/assistant/status")
    assert status.status_code == 200
    body = status.json()
    assert body["ai_configured"] is False
    assert body["mode"] == "deterministic"
    assert "deterministic" in body["note"].lower()


def test_suggestions_only_claim_answerable_questions(sales) -> None:
    dataset_id, _ = sales
    response = client.get(f"/api/datasets/{dataset_id}/assistant/suggestions")
    assert response.status_code == 200
    body = response.json()
    assert "What is my total revenue?" in body["suggestions"]
    assert body["columns"]
