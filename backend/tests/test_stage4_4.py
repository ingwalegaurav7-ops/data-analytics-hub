"""Stage 4.4 AI dashboard generator API tests.

Covers automatic widget selection, computed previews, editable widgets,
persistence (save/list/open/rename/delete), filter scoping and rejection of
charts that cannot be calculated.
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
    "ORD-9,2024-03-05,Notebook,Stationery,Delhi,1150,700\n"
    "ORD-10,2024-03-12,Chair,Furniture,Delhi,4000,2500\n"
    "ORD-11,2024-03-19,Lamp,Furniture,Mumbai,1800,1000\n"
)

MAPPING = {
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

EMPTY_FILTERS = {"date": None, "categories": [], "numeric": []}


def upload(name: str = "dash-sales.csv") -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (name, SALES_CSV.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def request_body(**overrides) -> dict:
    return {
        "version": "cleaned",
        "mapping": MAPPING,
        "filters": EMPTY_FILTERS,
        **overrides,
    }


def generate(sid: str, **overrides) -> dict:
    response = client.post(
        f"/api/datasets/{sid}/dashboards/generate", json=request_body(**overrides)
    )
    assert response.status_code == 200, response.text
    return response.json()


def configs(payload: dict) -> list[dict]:
    return [entry["config"] for entry in payload["widgets"]]


def test_generate_picks_working_kpis_and_charts() -> None:
    sid = upload()
    payload = generate(sid)

    assert payload["saved"] is False
    assert payload["name"].endswith("dashboard")
    assert payload["filtered_rows"] == 11
    assert payload["currency"] == "INR"

    widgets = payload["widgets"]
    assert 4 <= len(widgets) <= 8
    kpis = [entry for entry in widgets if entry["config"]["kind"] == "kpi"]
    charts = [entry for entry in widgets if entry["config"]["kind"] == "chart"]
    assert len(kpis) == 4
    assert len(charts) >= 2
    assert all(entry["error"] is None for entry in widgets)
    assert all(entry["kpi"] is not None for entry in kpis)
    assert all(entry["chart"] is not None for entry in charts)
    assert kpis[0]["config"]["kpi_id"] == "revenue"
    assert kpis[0]["kpi"]["format"] == "currency"
    assert kpis[0]["kpi"]["value"] > 0

    chart_ids = {entry["config"]["id"] for entry in charts}
    assert "chart:trend" in chart_ids
    assert "chart:category" in chart_ids
    trend = next(entry for entry in charts if entry["config"]["id"] == "chart:trend")
    assert trend["chart"]["rows"]
    assert trend["config"]["width"] == "full"


def test_description_prioritises_matching_kpis_and_charts() -> None:
    sid = upload()
    payload = generate(sid, description="Profit by product")

    assert payload["name"] == "Profit by product"
    widgets = payload["widgets"]
    kpis = [entry for entry in widgets if entry["config"]["kind"] == "kpi"]
    charts = [entry for entry in widgets if entry["config"]["kind"] == "chart"]
    assert kpis[0]["config"]["kpi_id"] == "profit"
    assert charts[0]["config"]["id"] == "chart:product"
    assert charts[0]["config"]["title"] == "Revenue by Product"
    assert all(entry["error"] is None for entry in widgets)


def test_preview_uses_edited_widget_config() -> None:
    sid = upload()
    draft = generate(sid)
    widgets = configs(draft)
    widgets[0]["title"] = "Total sales"
    widgets[0]["width"] = "full"
    chart = next(item for item in widgets if item["kind"] == "chart")
    chart["chart"]["type"] = "bar"
    chart["chart"]["x"] = "Product"
    chart["chart"]["y"] = "__revenue__"
    chart["chart"]["aggregation"] = "sum"

    response = client.post(
        f"/api/datasets/{sid}/dashboards/preview",
        json=request_body(widgets=widgets),
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["widgets"][0]["config"]["title"] == "Total sales"
    assert payload["widgets"][0]["config"]["width"] == "full"
    edited = next(
        entry for entry in payload["widgets"] if entry["config"]["id"] == chart["id"]
    )
    assert edited["error"] is None
    assert edited["chart"]["type"] == "bar"
    assert edited["chart"]["x_label"] == "Product"


def test_save_open_rename_and_delete_dashboard() -> None:
    sid = upload()
    draft = generate(sid)
    widgets = configs(draft)
    widgets[0]["visible"] = False

    saved = client.post(
        f"/api/datasets/{sid}/dashboards",
        json=request_body(name="Weekly revenue board", widgets=widgets),
    )
    assert saved.status_code == 200, saved.text
    saved_payload = saved.json()
    dashboard_id = saved_payload["id"]
    assert saved_payload["saved"] is True
    assert saved_payload["name"] == "Weekly revenue board"
    assert saved_payload["widgets"][0]["config"]["visible"] is False
    assert saved_payload["widgets"][0]["kpi"] is not None
    assert saved_payload["mapping"]["revenue"] == "Revenue"
    assert saved_payload["filters"] == EMPTY_FILTERS

    listing = client.get(f"/api/datasets/{sid}/dashboards")
    assert listing.status_code == 200
    assert listing.json()["count"] == 1
    assert listing.json()["dashboards"][0]["id"] == dashboard_id
    assert listing.json()["dashboards"][0]["widget_count"] == len(widgets)

    opened = client.get(f"/api/datasets/{sid}/dashboards/{dashboard_id}")
    assert opened.status_code == 200
    assert opened.json()["name"] == "Weekly revenue board"
    assert len(opened.json()["widgets"]) == len(widgets)

    renamed = client.patch(
        f"/api/datasets/{sid}/dashboards/{dashboard_id}",
        json={"name": "Board for Monday"},
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "Board for Monday"

    deleted = client.delete(f"/api/datasets/{sid}/dashboards/{dashboard_id}")
    assert deleted.status_code == 200
    assert client.get(f"/api/datasets/{sid}/dashboards").json()["count"] == 0


def test_dashboard_respects_filters_and_reports_bad_charts() -> None:
    sid = upload()
    filtered = generate(
        sid,
        filters={
            "date": None,
            "categories": [{"column": "Category", "values": ["Stationery"]}],
            "numeric": [],
        },
    )
    assert filtered["filtered_rows"] == 5
    trend = next(
        entry for entry in filtered["widgets"] if entry["config"]["id"] == "chart:trend"
    )
    assert trend["chart"]["rows"]

    widgets = configs(filtered)
    broken = widgets[0]
    broken["kind"] = "chart"
    broken["kpi_id"] = None
    broken["chart"] = {
        "type": "bar",
        "x": "Not_A_Column",
        "y": "__revenue__",
        "aggregation": "sum",
        "limit": 10,
        "sort": "value_desc",
    }
    preview = client.post(
        f"/api/datasets/{sid}/dashboards/preview",
        json=request_body(widgets=widgets),
    )
    assert preview.status_code == 200
    entry = preview.json()["widgets"][0]
    assert entry["chart"] is None
    assert entry["error"]

    save = client.post(
        f"/api/datasets/{sid}/dashboards",
        json=request_body(name="Broken", widgets=widgets),
    )
    assert save.status_code == 400
    assert "cannot be saved" in save.json()["detail"]


def test_dashboard_rejects_bad_input_and_missing_dataset() -> None:
    sid = upload()
    widgets = configs(generate(sid))
    duplicate = widgets + [dict(widgets[0])]
    response = client.post(
        f"/api/datasets/{sid}/dashboards/preview",
        json=request_body(widgets=duplicate),
    )
    assert response.status_code == 422
    assert "unique" in response.text

    missing = client.get("/api/datasets/nope/dashboards")
    assert missing.status_code == 404
    generate_missing = client.post(
        "/api/datasets/nope/dashboards/generate", json=request_body()
    )
    assert generate_missing.status_code == 404


def test_long_description_gets_concise_name_and_top_n_limit() -> None:
    """A sentence-long brief must title the board, not become its name."""
    sid = upload()
    payload = generate(
        sid,
        description=(
            "Create a sales performance dashboard showing total revenue, total "
            "orders, monthly revenue trends, top 5 products and city-wise revenue."
        ),
    )

    assert payload["name"] == "Sales performance dashboard"
    charts = {
        entry["config"]["id"]: entry
        for entry in payload["widgets"]
        if entry["config"]["kind"] == "chart"
    }
    # "top 5 products" limits the grouped charts; the trend keeps its own cap.
    assert charts["chart:product"]["config"]["chart"]["limit"] == 5
    assert charts["chart:location"]["config"]["chart"]["limit"] == 5
    assert charts["chart:trend"]["config"]["chart"]["limit"] == 30


def test_custom_kpi_configuration_aggregations_and_persistence() -> None:
    """A KPI card can be configured by metric, aggregation, format and decimals."""
    sid = upload()
    widgets = configs(generate(sid))
    card = widgets[0]
    assert card["kind"] == "kpi"

    def preview(spec: dict) -> dict:
        card["kpi"] = spec
        card["kpi_id"] = None
        response = client.post(
            f"/api/datasets/{sid}/dashboards/preview",
            json=request_body(widgets=widgets),
        )
        assert response.status_code == 200, response.text
        return response.json()["widgets"][0]

    total = preview(
        {"column": "Revenue", "aggregation": "sum", "format": "currency", "decimals": 0}
    )
    assert total["kpi"]["value"] == 21150
    assert total["kpi"]["label"] == "Total revenue"

    average = preview(
        {"column": "Revenue", "aggregation": "avg", "format": "currency", "decimals": 2}
    )
    assert average["kpi"]["value"] == 1922.73
    assert average["kpi"]["decimals"] == 2

    counted = preview(
        {"column": None, "aggregation": "count", "format": "number", "decimals": 0}
    )
    assert counted["kpi"]["value"] == 11
    assert counted["kpi"]["label"] == "Rows"

    distinct = preview(
        {"column": "Product", "aggregation": "distinct", "format": "number", "decimals": 0}
    )
    assert distinct["kpi"]["value"] == 4

    minimum = preview(
        {"column": "Revenue", "aggregation": "min", "format": "number", "decimals": 1}
    )
    assert minimum["kpi"]["value"] == 1000
    maximum = preview(
        {"column": "Revenue", "aggregation": "max", "format": "number", "decimals": 1}
    )
    assert maximum["kpi"]["value"] == 4000

    card["title"] = "Configured revenue"
    saved = client.post(
        f"/api/datasets/{sid}/dashboards",
        json=request_body(name="Configured KPIs", widgets=widgets),
    )
    assert saved.status_code == 200, saved.text
    dashboard_id = saved.json()["id"]
    stored = saved.json()["widgets"][0]["config"]["kpi"]
    assert stored["column"] == "Revenue"
    assert stored["aggregation"] == "max"

    reopened = client.get(f"/api/datasets/{sid}/dashboards/{dashboard_id}")
    assert reopened.status_code == 200
    assert reopened.json()["widgets"][0]["config"]["kpi"] == stored
    assert (
        reopened.json()["widgets"][0]["config"]["title"] == "Configured revenue"
    )

    broken = preview(
        {"column": "Not_A_Column", "aggregation": "sum", "format": "number", "decimals": 0}
    )
    assert broken["kpi"] is None
    assert "not in this dataset version" in broken["error"]


def test_custom_kpi_rejects_unsupported_aggregation() -> None:
    sid = upload()
    widgets = configs(generate(sid))
    widgets[0]["kpi"] = {
        "column": "Revenue",
        "aggregation": "median",
        "format": "number",
        "decimals": 0,
    }
    widgets[0]["kpi_id"] = None
    response = client.post(
        f"/api/datasets/{sid}/dashboards/preview",
        json=request_body(widgets=widgets),
    )
    assert response.status_code == 422
    assert "median" in response.text
