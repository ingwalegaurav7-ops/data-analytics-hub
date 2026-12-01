"""Stage 5 automatic insight API tests.

Covers deterministic findings, revenue-aware insights, generic descriptive
insights, filter scoping, repeated-request stability and invalid input.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

SALES_CSV = (
    "Order_ID,Order_Date,Product,Category,City,Revenue,Cost\n"
    "ORD-1,2024-01-02,Notebook,Stationery,Delhi,1000,600\n"
    "ORD-2,2024-01-09,Pen,Stationery,Mumbai,1200,700\n"
    "ORD-3,2024-01-16,Chair,Furniture,Delhi,3000,2000\n"
    "ORD-4,2024-01-23,Lamp,Furniture,Mumbai,1500,900\n"
    "ORD-5,2024-01-30,Notebook,Stationery,Delhi,1100,650\n"
    "ORD-6,2024-02-06,Pen,Stationery,,1300,750\n"
    "ORD-7,2024-02-13,Chair,Furniture,Delhi,3500,2200\n"
    "ORD-8,2024-02-20,Lamp,Furniture,Mumbai,1600,950\n"
    "ORD-9,2024-02-20,Lamp,Furniture,Mumbai,1600,950\n"
    "ORD-10,2024-02-27,Notebook,Stationery,Delhi,1250,700\n"
    "ORD-11,2024-03-05,Pen,Stationery,Mumbai,1500,800\n"
    "ORD-12,2024-03-12,Chair,Furniture,Delhi,4000,2500\n"
    "ORD-13,2024-03-19,Lamp,Furniture,Delhi,20000,12000\n"
    "ORD-14,2024-01-04,Notebook,Stationery,Mumbai,900,500\n"
    "ORD-15,2024-02-01,Pen,Stationery,Delhi,1400,800\n"
    "ORD-16,2024-03-01,Chair,Furniture,Mumbai,3200,2000\n"
    "ORD-17,2024-01-11,Lamp,Furniture,Delhi,1700,1000\n"
    "ORD-18,2024-02-15,Notebook,Stationery,Mumbai,1150,650\n"
    "ORD-19,2024-03-08,Pen,Stationery,Delhi,1500,800\n"
    "ORD-20,2024-01-18,Chair,Furniture,Mumbai,2800,1800\n"
    "ORD-1,2024-01-02,Notebook,Stationery,Delhi,1000,600\n"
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
    "revenue": "Revenue",
    "price": None,
    "quantity": None,
    "order_id": "Order_ID",
    "customer_id": None,
    "product": "Product",
    "category": "Category",
    "location": "City",
    "cost": "Cost",
    "profit": None,
    "numeric": ["Revenue", "Cost"],
    "categorical": ["Category", "Product", "City"],
    "rows_are_orders": False,
    "currency": "INR",
}

GENERIC_MAPPING = {
    "date": None,
    "revenue": None,
    "price": None,
    "quantity": None,
    "order_id": None,
    "customer_id": None,
    "product": None,
    "category": "group",
    "location": None,
    "cost": None,
    "profit": None,
    "numeric": ["score", "batch"],
    "categorical": ["group", "experiment"],
    "rows_are_orders": False,
    "currency": None,
}

EMPTY_FILTERS = {"date": None, "categories": [], "numeric": []}


def upload(filename: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (filename, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def insights_request(
    sid: str,
    *,
    mapping: dict | None = None,
    filters: dict | None = None,
    version: str = "cleaned",
) -> dict:
    response = client.post(
        f"/api/datasets/{sid}/insights",
        json={
            "version": version,
            "mapping": mapping or SALES_MAPPING,
            "filters": filters or EMPTY_FILTERS,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def by_id(payload: dict) -> dict[str, dict]:
    return {item["id"]: item for item in payload["insights"]}


# --- Revenue datasets ------------------------------------------------------


def test_sales_insights_cover_growth_ranking_margin_and_quality() -> None:
    sid = upload("sales.csv", SALES_CSV)
    payload = insights_request(sid)

    assert payload["version"] == "cleaned"
    assert payload["currency"] == "INR"
    assert payload["summary"]["roles_used"] == [
        "date",
        "revenue",
        "order_id",
        "product",
        "category",
        "location",
        "cost",
    ]

    items = by_id(payload)
    assert "growth" in items
    assert "top_product" in items
    assert "margin" in items
    assert "quality" in items

    growth = items["growth"]
    assert growth["metric"]["format"] == "percent"
    assert growth["metric"]["value"] > 0
    assert "Revenue increased" in growth["title"]
    assert any("Latest" in line for line in growth["evidence"])

    top = items["top_product"]
    assert top["title"].startswith("Lamp")
    assert top["metric"]["format"] == "text"
    assert "of revenue" in top["detail"]

    quality = items["quality"]
    assert "missing" in quality["title"]
    assert "duplicate" in quality["title"]
    assert any("City" in line for line in quality["evidence"])


def test_insights_respect_filters() -> None:
    sid = upload("sales.csv", SALES_CSV)
    payload = insights_request(
        sid,
        filters={
            "date": None,
            "categories": [
                {"column": "Category", "values": ["Stationery"]},
            ],
            "numeric": [],
        },
    )

    assert payload["filtered_rows"] == 11
    assert payload["total_rows"] == 21
    items = by_id(payload)
    assert "top_product" in items
    assert not items["top_product"]["title"].startswith("Lamp")
    assert items["top_product"]["columns"] == ["Product"]


def test_insights_are_stable_and_bounded() -> None:
    sid = upload("sales.csv", SALES_CSV)
    first = insights_request(sid)
    second = insights_request(sid)

    assert first["insights"] == second["insights"]
    assert len(first["insights"]) <= 8
    ids = [item["id"] for item in first["insights"]]
    assert len(ids) == len(set(ids))


def test_generic_dataset_gets_descriptive_insights_not_revenue() -> None:
    sid = upload("experiment.csv", GENERIC_CSV)
    payload = insights_request(sid, mapping=GENERIC_MAPPING)

    assert payload["currency"] is None
    items = by_id(payload)
    assert "growth" not in items
    assert "margin" not in items
    assert "top_product" not in items
    assert "common_value" in items
    assert items["common_value"]["title"].startswith("control is the most common value in group")
    assert payload["summary"]["records"] == 4


def test_insights_reject_unknown_columns_and_missing_datasets() -> None:
    sid = upload("sales.csv", SALES_CSV)
    bad_mapping = {**SALES_MAPPING, "product": "Not_A_Column"}
    response = client.post(
        f"/api/datasets/{sid}/insights",
        json={"version": "cleaned", "mapping": bad_mapping, "filters": EMPTY_FILTERS},
    )
    assert response.status_code == 400
    assert "Not_A_Column" in response.json()["detail"]

    missing = client.post(
        "/api/datasets/does-not-exist/insights",
        json={"version": "cleaned", "mapping": SALES_MAPPING, "filters": EMPTY_FILTERS},
    )
    assert missing.status_code == 404
