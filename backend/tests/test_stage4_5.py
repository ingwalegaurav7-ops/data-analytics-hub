"""Stage 4.5 business recommendations API tests.

Covers evidence-bearing rules, priority ordering, category filters data,
review status persistence per dataset version, generic datasets and invalid
input.
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

SALES_CSV = (
    "Order_Date,Product,Category,City,Customer,Revenue,Profit\n"
    "2024-01-01,Alpha,Core,Delhi,Acme,3000,700\n"
    "2024-01-10,Beta,Core,Mumbai,Beta Ltd,1000,250\n"
    "2024-01-20,Gamma,Edge,Delhi,Gamma Co,500,100\n"
    "2024-01-28,Delta,Edge,,Delta Co,500,-20\n"
    "2024-02-05,Alpha,Core,Mumbai,Acme,2000,500\n"
    "2024-02-12,Beta,Core,,Beta Ltd,800,200\n"
    "2024-02-18,Gamma,Edge,Delhi,Gamma Co,300,60\n"
    "2024-02-25,Delta,Edge,Mumbai,Delta Co,400,-50\n"
    "2024-03-04,Alpha,Core,Delhi,Acme,700,150\n"
    "2024-03-11,Alpha,Core,Delhi,Acme,800,180\n"
    "2024-03-15,Beta,Core,Mumbai,Beta Ltd,500,120\n"
    "2024-03-19,Gamma,Edge,Delhi,Gamma Co,200,40\n"
)

MAPPING = {
    "date": "Order_Date",
    "revenue": "Revenue",
    "price": None,
    "quantity": None,
    "order_id": None,
    "customer_id": "Customer",
    "product": "Product",
    "category": "Category",
    "location": "City",
    "cost": None,
    "profit": "Profit",
    "numeric": ["Revenue", "Profit"],
    "categorical": ["Product", "Category", "City", "Customer"],
    "rows_are_orders": False,
    "currency": "USD",
}

GENERIC_CSV = (
    "experiment,batch,score,group\n"
    "A,1,12.5,control\n"
    "B,1,18.0,control\n"
    "C,2,9.5,treatment\n"
    "D,2,21.5,treatment\n"
)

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


def upload(name: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (name, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def body(**overrides) -> dict:
    return {
        "version": "cleaned",
        "mapping": MAPPING,
        "filters": EMPTY_FILTERS,
        **overrides,
    }


def generate(sid: str, **overrides) -> dict:
    response = client.post(f"/api/datasets/{sid}/recommendations", json=body(**overrides))
    assert response.status_code == 200, response.text
    return response.json()


def by_id(payload: dict) -> dict[str, dict]:
    return {item["id"]: item for item in payload["recommendations"]}


def test_recommendations_include_evidence_for_decline_profit_and_quality() -> None:
    sid = upload("rec-sales.csv", SALES_CSV)
    payload = generate(sid)

    assert payload["filtered_rows"] == 12
    assert payload["currency"] == "USD"
    assert payload["generated_at"]
    items = by_id(payload)
    assert "revenue_decline" in items
    assert "product_dependence" in items
    assert "negative_profit_rows" in items
    assert "missing_values" in items

    decline = items["revenue_decline"]
    assert decline["category"] == "growth"
    assert decline["priority"] == "high"
    assert decline["metric"]["format"] == "percent"
    assert decline["metric"]["value"] < -15
    assert any("Latest" in line for line in decline["evidence"])
    assert decline["action"]
    assert decline["review_status"] == "open"

    profit = items["negative_profit_rows"]
    assert profit["category"] == "profitability"
    assert any("negative profit" in line for line in profit["evidence"])

    quality = items["missing_values"]
    assert quality["category"] == "data_quality"
    assert quality["priority"] in {"medium", "high"}

    priorities = [item["priority"] for item in payload["recommendations"]]
    assert priorities == sorted(
        priorities, key={"high": 0, "medium": 1, "low": 2}.get
    )
    assert payload["summary"]["total"] == len(payload["recommendations"])
    assert payload["summary"]["categories"]["growth"] >= 1
    assert payload["summary"]["reviews"]["open"] == len(payload["recommendations"])


def test_review_status_persists_per_version_and_can_reopen() -> None:
    sid = upload("rec-review.csv", SALES_CSV)
    first = generate(sid)
    assert "revenue_decline" in by_id(first)

    reviewed = client.patch(
        f"/api/datasets/{sid}/recommendations/revenue_decline",
        json={"version": "cleaned", "status": "acknowledged"},
    )
    assert reviewed.status_code == 200, reviewed.text
    assert reviewed.json()["status"] == "acknowledged"
    assert reviewed.json()["reviewed_at"]

    second = generate(sid)
    assert by_id(second)["revenue_decline"]["review_status"] == "acknowledged"
    assert second["summary"]["reviews"]["acknowledged"] == 1

    original = generate(sid, version="original")
    assert by_id(original)["revenue_decline"]["review_status"] == "open"

    dismissed = client.patch(
        f"/api/datasets/{sid}/recommendations/revenue_decline",
        json={"version": "cleaned", "status": "dismissed"},
    )
    assert dismissed.status_code == 200
    assert by_id(generate(sid))["revenue_decline"]["review_status"] == "dismissed"

    reopened = client.patch(
        f"/api/datasets/{sid}/recommendations/revenue_decline",
        json={"version": "cleaned", "status": "open"},
    )
    assert reopened.status_code == 200
    assert reopened.json()["reviewed_at"] is None
    assert by_id(generate(sid))["revenue_decline"]["review_status"] == "open"


def test_cleaned_version_recalculates_recommendations() -> None:
    sid = upload("rec-version.csv", SALES_CSV)
    original = generate(sid, version="original")
    assert "missing_values" in by_id(original)

    cleaned = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json={
            "text_missing": {
                "strategy": "custom",
                "columns": ["City"],
                "custom_value": "Unknown",
            }
        },
    )
    assert cleaned.status_code == 200, cleaned.text

    cleaned_recs = generate(sid, version="cleaned")
    assert cleaned_recs["filtered_rows"] == original["filtered_rows"]
    # The same rule set runs against the cleaned frame, so quality evidence is
    # recalculated rather than reused from the original version.
    assert "missing_values" not in by_id(cleaned_recs)
    assert "missing_values" in by_id(generate(sid, version="original"))


def test_generic_and_empty_selections_are_explained() -> None:
    generic_id = upload("rec-generic.csv", GENERIC_CSV)
    generic = generate(generic_id, mapping=GENERIC_MAPPING)
    items = by_id(generic)
    assert "define_roles" in items
    assert items["define_roles"]["category"] == "data_quality"
    assert "revenue_decline" not in items

    sid = upload("rec-empty.csv", SALES_CSV)
    empty = generate(
        sid,
        filters={
            "date": None,
            "categories": [{"column": "Category", "values": ["Does not exist"]}],
            "numeric": [],
        },
    )
    assert empty["filtered_rows"] == 0
    assert [item["id"] for item in empty["recommendations"]] == ["empty_selection"]
    assert empty["recommendations"][0]["priority"] == "medium"


def test_recommendations_reject_bad_requests() -> None:
    sid = upload("rec-bad.csv", SALES_CSV)
    bad_mapping = {**MAPPING, "product": "Not_A_Column"}
    response = client.post(
        f"/api/datasets/{sid}/recommendations",
        json=body(mapping=bad_mapping),
    )
    assert response.status_code == 400
    assert "Not_A_Column" in response.json()["detail"]

    bad_status = client.patch(
        f"/api/datasets/{sid}/recommendations/revenue_decline",
        json={"version": "cleaned", "status": "maybe"},
    )
    assert bad_status.status_code == 422

    missing = client.post(
        "/api/datasets/nope/recommendations", json=body()
    )
    assert missing.status_code == 404
