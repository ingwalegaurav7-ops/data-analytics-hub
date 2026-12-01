"""Stage 3 analytics API tests.

Covers mapping suggestions, revenue calculation, unique orders, KPIs, filters,
chart aggregation, table pagination, original/cleaned versions, generic
datasets and invalid mappings.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

SALES_CSV = (
    "Order_ID,Order_Date,Product,Category,City,Unit_Price_INR,Quantity,Customer_ID,Cost_INR\n"
    "ORD-1001,2024-01-05,Notebook,Stationery,Delhi,100,2,C001,120\n"
    "ORD-1002,2024-02-10,Pen,Stationery,Mumbai,250,1,C002,150\n"
    "ORD-1002,2024-02-10,Notebook,Stationery,Mumbai,50,4,C002,120\n"
    "ORD-1003,2024-03-01,Chair,Furniture,Delhi,1000,1,C003,700\n"
    "ORD-1003,2024-03-01,Lamp,Furniture,Delhi,300,2,C003,400\n"
)

GENERIC_CSV = (
    "experiment,batch,score,group\n"
    "A,1,12.5,control\n"
    "B,1,18.0,control\n"
    "C,2,9.5,treatment\n"
    "D,2,21.5,treatment\n"
)

SALES_MAPPING = {
    "date": "Order_Date",
    "revenue": None,
    "price": "Unit_Price_INR",
    "quantity": "Quantity",
    "order_id": "Order_ID",
    "customer_id": "Customer_ID",
    "product": "Product",
    "category": "Category",
    "location": "City",
    "cost": "Cost_INR",
    "profit": None,
    "numeric": ["Unit_Price_INR", "Quantity", "Cost_INR"],
    "categorical": ["Category", "Product", "City"],
    "rows_are_orders": False,
    "currency": "INR",
}

EMPTY_FILTERS = {"date": None, "categories": [], "numeric": []}


def upload(filename: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (filename, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def query(sid: str, *, filters: dict | None = None, mapping: dict | None = None, version: str = "cleaned") -> dict:
    response = client.post(
        f"/api/datasets/{sid}/analytics/query",
        json={
            "version": version,
            "mapping": mapping or SALES_MAPPING,
            "filters": filters or EMPTY_FILTERS,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def kpi_map(payload: dict) -> dict:
    return {item["id"]: item for item in payload["kpis"]}


# --- Catalog and suggestions ----------------------------------------------


def test_column_catalog_suggests_sales_roles_and_inr() -> None:
    sid = upload("sales.csv", SALES_CSV)
    response = client.get(f"/api/datasets/{sid}/analytics/columns")
    assert response.status_code == 200, response.text
    body = response.json()

    suggestions = body["suggestions"]
    assert suggestions["date"] == "Order_Date"
    assert suggestions["price"] == "Unit_Price_INR"
    assert suggestions["quantity"] == "Quantity"
    assert suggestions["order_id"] == "Order_ID"
    assert suggestions["customer_id"] == "Customer_ID"
    assert suggestions["product"] == "Product"
    assert suggestions["category"] == "Category"
    assert suggestions["location"] == "City"
    assert suggestions["cost"] == "Cost_INR"
    # Unit price and quantity are mapped, so revenue is calculated rather than
    # silently treating price as revenue.
    assert suggestions["revenue"] is None
    assert body["detected_currency"]["code"] == "INR"

    columns = {column["name"]: column for column in body["columns"]}
    assert columns["Order_Date"]["kind"] == "date"
    assert columns["Order_ID"]["identifier_like"] is True
    assert columns["Unit_Price_INR"]["numeric_ratio"] == 1.0
    assert columns["Order_Date"]["date_min"] == "2024-01-05"


def test_generic_dataset_gets_generic_statistics_not_invented_sales() -> None:
    sid = upload("experiment.csv", GENERIC_CSV)
    catalog = client.get(f"/api/datasets/{sid}/analytics/columns").json()
    suggestions = catalog["suggestions"]
    assert suggestions["revenue"] is None
    assert suggestions["price"] is None
    assert suggestions["quantity"] is None
    assert suggestions["date"] is None
    assert "score" in suggestions["numeric"]

    body = query(sid, mapping=suggestions)
    kpis = kpi_map(body)
    assert kpis["rows"]["value"] == 4
    assert kpis["avg_score"]["value"] == pytest.approx(15.38)
    assert kpis["common_group"]["value"] in {"control", "treatment"}
    assert all(item["id"] not in {"revenue", "orders", "customers"} for item in body["kpis"])


# --- KPIs ------------------------------------------------------------------


def test_kpis_use_mapped_values_and_unique_orders() -> None:
    sid = upload("sales.csv", SALES_CSV)
    body = query(sid)
    kpis = kpi_map(body)

    assert kpis["revenue"]["value"] == pytest.approx(2250.0)
    assert kpis["revenue"]["format"] == "currency"
    assert "Price × Quantity" in kpis["revenue"]["definition"]
    assert kpis["orders"]["value"] == 3
    assert kpis["units"]["value"] == pytest.approx(10.0)
    assert kpis["aov"]["value"] == pytest.approx(750.0)
    assert kpis["avg_price"]["value"] == pytest.approx(340.0)
    assert kpis["customers"]["value"] == 3
    assert kpis["top_product"]["value"] == "Chair"
    assert kpis["top_category"]["value"] == "Furniture"
    assert kpis["top_location"]["value"] == "Delhi"
    assert kpis["profit"]["value"] == pytest.approx(760.0)
    assert kpis["margin"]["value"] == pytest.approx(33.78)
    assert kpis["rows"]["value"] == 5
    assert all(item["id"] != "conversion" for item in body["kpis"])
    assert all(item["id"] != "retention" for item in body["kpis"])


def test_mapped_revenue_column_takes_precedence_and_growth_is_reported() -> None:
    sid = upload("sales.csv", SALES_CSV)
    mapping = dict(
        SALES_MAPPING,
        revenue="Revenue_INR",
    )
    # No such column: the API must reject it instead of guessing.
    invalid = client.post(
        f"/api/datasets/{sid}/analytics/query",
        json={"version": "cleaned", "mapping": mapping, "filters": EMPTY_FILTERS},
    )
    assert invalid.status_code == 400

    mapping = dict(SALES_MAPPING, revenue=None)
    body = query(sid, mapping=mapping)
    assert "growth" in kpi_map(body)


def test_rows_as_orders_requires_explicit_confirmation() -> None:
    sid = upload("sales.csv", SALES_CSV)
    mapping = dict(SALES_MAPPING, order_id=None, rows_are_orders=True)
    body = query(sid, mapping=mapping)
    assert kpi_map(body)["orders"]["value"] == 5
    assert "confirmed" in kpi_map(body)["orders"]["definition"]

    mapping = dict(SALES_MAPPING, order_id=None, rows_are_orders=False)
    body = query(sid, mapping=mapping)
    assert "orders" not in kpi_map(body)


def test_identifiers_cannot_be_metrics() -> None:
    sid = upload("sales.csv", SALES_CSV)
    mapping = dict(SALES_MAPPING, revenue="Customer_ID")
    response = client.post(
        f"/api/datasets/{sid}/analytics/query",
        json={"version": "cleaned", "mapping": mapping, "filters": EMPTY_FILTERS},
    )
    assert response.status_code == 400
    assert "identifier" in response.json()["detail"].lower()


# --- Filters ---------------------------------------------------------------


def test_category_and_date_filters_change_kpis_and_charts_consistently() -> None:
    sid = upload("sales.csv", SALES_CSV)
    full = query(sid)
    assert kpi_map(full)["revenue"]["value"] == pytest.approx(2250.0)

    stationery = query(
        sid,
        filters={
            "date": None,
            "categories": [{"column": "Category", "values": ["Stationery"]}],
            "numeric": [],
        },
    )
    assert kpi_map(stationery)["revenue"]["value"] == pytest.approx(650.0)
    assert kpi_map(stationery)["rows"]["value"] == 3
    category_chart = next(chart for chart in stationery["charts"] if chart["id"] == "category")
    assert sum(point["value"] for point in category_chart["points"]) == pytest.approx(650.0)

    february = query(
        sid,
        filters={
            "date": {"column": "Order_Date", "start": "2024-02-01", "end": "2024-02-28"},
            "categories": [],
            "numeric": [],
        },
    )
    assert kpi_map(february)["revenue"]["value"] == pytest.approx(450.0)
    assert kpi_map(february)["rows"]["value"] == 2

    numeric = query(
        sid,
        filters={
            "date": None,
            "categories": [],
            "numeric": [{"column": "Quantity", "min": 2, "max": 4}],
        },
    )
    assert kpi_map(numeric)["rows"]["value"] == 3
    assert kpi_map(numeric)["revenue"]["value"] == pytest.approx(1000.0)


def test_empty_filter_result_is_graceful() -> None:
    sid = upload("sales.csv", SALES_CSV)
    body = query(
        sid,
        filters={
            "date": None,
            "categories": [{"column": "Category", "values": ["Does not exist"]}],
            "numeric": [],
        },
    )
    assert body["filtered_rows"] == 0
    assert kpi_map(body)["rows"]["value"] == 0
    assert body["charts"] == []


def test_filter_options_only_use_supported_columns() -> None:
    sid = upload("sales.csv", SALES_CSV)
    body = query(sid)
    options = body["filter_options"]
    assert options["date"]["column"] == "Order_Date"
    assert {item["column"] for item in options["categories"]} >= {"Category", "City"}
    assert {item["column"] for item in options["numeric"]} >= {"Quantity"}
    assert "Order_ID" not in {item["column"] for item in options["numeric"]}


# --- Charts ----------------------------------------------------------------


def test_custom_bar_chart_groups_revenue_by_category() -> None:
    sid = upload("sales.csv", SALES_CSV)
    response = client.post(
        f"/api/datasets/{sid}/analytics/chart",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": EMPTY_FILTERS,
            "chart": {
                "type": "bar",
                "x": "Category",
                "y": "__revenue__",
                "aggregation": "sum",
                "limit": 10,
            },
        },
    )
    assert response.status_code == 200, response.text
    chart = response.json()["chart"]
    values = {row["label"]: row["Value"] for row in chart["rows"]}
    assert values["Furniture"] == pytest.approx(1600.0)
    assert values["Stationery"] == pytest.approx(650.0)
    assert sum(values.values()) == pytest.approx(2250.0)


def test_line_chart_revenue_over_time() -> None:
    sid = upload("sales.csv", SALES_CSV)
    response = client.post(
        f"/api/datasets/{sid}/analytics/chart",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": EMPTY_FILTERS,
            "chart": {
                "type": "line",
                "x": "Order_Date",
                "y": "__revenue__",
                "aggregation": "sum",
                "limit": 20,
            },
        },
    )
    assert response.status_code == 200, response.text
    chart = response.json()["chart"]
    assert chart["rows"]
    assert sum(row["Value"] for row in chart["rows"]) == pytest.approx(2250.0)


def test_order_date_is_not_suggested_as_an_identifier() -> None:
    csv = (
        "Order_Date,Amount\n"
        "2024-01-01,100\n"
        "2024-01-02,200\n"
        "2024-01-03,300\n"
    )
    sid = upload("dates-only.csv", csv)
    body = client.get(f"/api/datasets/{sid}/analytics/columns").json()
    assert body["suggestions"]["date"] == "Order_Date"
    assert body["suggestions"]["order_id"] is None
    date_column = next(
        column for column in body["columns"] if column["name"] == "Order_Date"
    )
    assert date_column["suggested_role"] == "date"


def test_donut_rejects_negative_values() -> None:
    csv = "Product,Revenue\nA,-100\nB,250\nC,50\n"
    sid = upload("negative.csv", csv)
    mapping = {
        **SALES_MAPPING,
        "date": None,
        "revenue": "Revenue",
        "price": None,
        "quantity": None,
        "order_id": None,
        "customer_id": None,
        "product": "Product",
        "category": None,
        "location": None,
        "cost": None,
        "numeric": ["Revenue"],
        "categorical": ["Product"],
    }
    response = client.post(
        f"/api/datasets/{sid}/analytics/chart",
        json={
            "version": "cleaned",
            "mapping": mapping,
            "filters": EMPTY_FILTERS,
            "chart": {
                "type": "donut",
                "x": "Product",
                "y": "__revenue__",
                "aggregation": "sum",
            },
        },
    )
    assert response.status_code == 400
    assert "negative" in response.json()["detail"].lower()


def test_charts_reject_incompatible_axes_and_identifiers() -> None:
    sid = upload("sales.csv", SALES_CSV)
    bad_bar = client.post(
        f"/api/datasets/{sid}/analytics/chart",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": EMPTY_FILTERS,
            "chart": {"type": "bar", "x": "Quantity", "y": "__revenue__"},
        },
    )
    assert bad_bar.status_code == 400

    id_metric = client.post(
        f"/api/datasets/{sid}/analytics/chart",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": EMPTY_FILTERS,
            "chart": {"type": "bar", "x": "Category", "y": "Customer_ID"},
        },
    )
    assert id_metric.status_code == 400
    assert "identifier" in id_metric.json()["detail"].lower()

    bad_line = client.post(
        f"/api/datasets/{sid}/analytics/chart",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": EMPTY_FILTERS,
            "chart": {"type": "line", "x": "Category", "y": "__revenue__"},
        },
    )
    assert bad_line.status_code == 400
    assert "date" in bad_line.json()["detail"].lower()


# --- Table and versions ----------------------------------------------------


def test_filtered_table_paginates_and_sorts() -> None:
    sid = upload("sales.csv", SALES_CSV)
    response = client.post(
        f"/api/datasets/{sid}/analytics/table",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": {
                "date": None,
                "categories": [{"column": "Category", "values": ["Furniture"]}],
                "numeric": [],
            },
            "page": 1,
            "page_size": 5,
            "sort_by": "Unit_Price_INR",
            "sort_dir": "desc",
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["total_rows"] == 2
    assert body["rows"][0][5] == "1000"
    assert body["columns"][5]["name"] == "Unit_Price_INR"

    page = client.post(
        f"/api/datasets/{sid}/analytics/table",
        json={
            "version": "cleaned",
            "mapping": SALES_MAPPING,
            "filters": EMPTY_FILTERS,
            "page": 2,
            "page_size": 5,
        },
    )
    assert page.status_code == 200
    assert page.json()["total_pages"] == 1


def test_original_and_cleaned_versions_are_distinct() -> None:
    sid = upload("sales.csv", SALES_CSV)
    clean = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json={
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
            "drop_columns": ["City"],
        },
    )
    assert clean.status_code == 200, clean.text

    cleaned_columns = client.get(f"/api/datasets/{sid}/analytics/columns").json()
    assert "City" not in {column["name"] for column in cleaned_columns["columns"]}

    original_columns = client.get(
        f"/api/datasets/{sid}/analytics/columns", params={"version": "original"}
    ).json()
    assert "City" in {column["name"] for column in original_columns["columns"]}

    original = query(sid, version="original")
    assert kpi_map(original)["rows"]["value"] == 5
    cleaned_mapping = dict(
        SALES_MAPPING,
        location=None,
        categorical=[name for name in SALES_MAPPING["categorical"] if name != "City"],
    )
    cleaned = query(sid, mapping=cleaned_mapping, version="cleaned")
    assert kpi_map(cleaned)["rows"]["value"] == 5
    assert "location" not in {chart["id"] for chart in cleaned["charts"]}


def test_missing_dataset_and_unknown_columns_are_clear() -> None:
    missing = client.get("/api/datasets/x" * 20 + "/analytics/columns")
    assert missing.status_code == 404

    sid = upload("sales.csv", SALES_CSV)
    mapping = dict(SALES_MAPPING, date="Not_A_Column")
    response = client.post(
        f"/api/datasets/{sid}/analytics/query",
        json={"version": "cleaned", "mapping": mapping, "filters": EMPTY_FILTERS},
    )
    assert response.status_code == 400
    assert "not in this dataset" in response.json()["detail"].lower()
