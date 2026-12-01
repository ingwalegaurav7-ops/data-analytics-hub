"""Stage 6 reports and exports API tests.

Covers capability detection, live report calculation, filters, saved-report
persistence (rename, duplicate, delete), PDF/Excel/CSV exports, dataset row
exports and validation errors.
"""

from __future__ import annotations

import io

import pandas as pd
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

GENERIC_CSV = (
    "experiment,batch,score,group\n"
    "A,1,12.5,control\n"
    "B,1,18.0,control\n"
    "C,2,9.5,treatment\n"
    "D,2,21.5,treatment\n"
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
ALL_SECTIONS = [
    "executive_summary",
    "dataset_overview",
    "kpi_cards",
    "revenue_analysis",
    "product_performance",
    "category_performance",
    "geographic_performance",
    "time_trends",
    "data_quality",
    "insights",
    "recommendations",
    "data_tables",
    "methodology",
]


def upload(name: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (name, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def report_config(**overrides) -> dict:
    return {
        "title": "Monthly sales review",
        "description": "How the selected month performed.",
        "template": "custom",
        "version": "cleaned",
        "mapping": MAPPING,
        "filters": EMPTY_FILTERS,
        "sections": ALL_SECTIONS,
        "charts": [],
        "dashboard_ids": [],
        **overrides,
    }


def preview(sid: str, **overrides) -> dict:
    response = client.post(
        f"/api/datasets/{sid}/reports/preview", json=report_config(**overrides)
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_capabilities_reflect_mapped_columns() -> None:
    sid = upload("report-caps.csv", SALES_CSV)
    response = client.get(f"/api/datasets/{sid}/reports/capabilities")
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["dataset"]["filename"] == "report-caps.csv"
    assert body["dataset"]["rows"] == 12
    assert body["date_column"] == "Order_Date"
    assert "Revenue" in body["numeric_columns"]

    templates = {item["id"]: item for item in body["templates"]}
    assert templates["sales_performance"]["supported"] is True
    assert templates["forecasting"]["supported"] is True
    assert templates["executive_summary"]["default_sections"]

    sections = {item["id"]: item for item in body["sections"]}
    assert sections["revenue_analysis"]["available"] is True
    assert sections["geographic_performance"]["available"] is True
    assert sections["time_trends"]["available"] is True

    generic_id = upload("report-generic.csv", GENERIC_CSV)
    generic = client.get(
        f"/api/datasets/{generic_id}/reports/capabilities",
        params={"mapping": ""},
    )
    # Capabilities use suggested mapping, so an unlabelled generic dataset
    # cannot honestly claim revenue support.
    generic_body = generic.json()
    generic_templates = {item["id"]: item for item in generic_body["templates"]}
    assert generic_templates["sales_performance"]["supported"] is False


def test_preview_calculates_every_selected_section() -> None:
    sid = upload("report-preview.csv", SALES_CSV)
    payload = preview(sid)

    assert [item["id"] for item in payload["sections"]] == ALL_SECTIONS
    assert payload["report"]["title"] == "Monthly sales review"
    assert payload["report"]["version_label"] == "Cleaned data"
    assert payload["report"]["calculation_mode"] == "live"
    assert payload["report"]["generated_at"]

    overview = payload["dataset_overview"]
    assert overview["filtered_rows"] == 12
    assert overview["total_rows"] == 12
    assert overview["mapped_roles"]["revenue"] == "Revenue"
    assert overview["date_range"]["min"] == "2024-01-01"
    assert overview["date_range"]["max"] == "2024-03-19"

    kpis = {item["id"]: item for item in payload["kpis"]}
    assert kpis["revenue"]["value"] == 10700
    assert kpis["revenue"]["format"] == "currency"
    assert payload["revenue_analysis"]["total"] == 10700

    chart_sections = {item["section"] for item in payload["charts"]}
    assert {"time_trends", "product_performance", "category_performance"} <= chart_sections

    assert any(item["id"] == "revenue_decline" for item in payload["recommendations"])
    assert payload["insights"]
    assert payload["executive_summary"]["paragraphs"]

    quality = payload["data_quality"]
    assert quality["rows"] == 12
    assert quality["missing_cells"] == 2

    tables = payload["tables"]
    assert tables["filtered"]["columns"]
    assert len(tables["filtered"]["rows"]) == 12
    assert "product" in tables and "category" in tables

    assert payload["methodology"]["text"]
    assert payload["methodology"]["limitations"]


def test_preview_applies_filters_and_reports_unsupported_sections() -> None:
    sid = upload("report-filter.csv", SALES_CSV)
    payload = preview(
        sid,
        sections=["executive_summary", "kpi_cards", "geographic_performance"],
        filters={
            "date": None,
            "categories": [{"column": "City", "values": ["Delhi"]}],
            "numeric": [],
        },
    )
    assert payload["dataset_overview"]["filtered_rows"] == 6
    assert "City is any of: Delhi" in payload["report"]["filter_summary"]
    kpis = {item["id"]: item for item in payload["kpis"]}
    assert kpis["revenue"]["value"] == 5500

    # A section the mapping cannot support is skipped honestly, not faked.
    payload = preview(sid, sections=["revenue_analysis"], mapping={**MAPPING, "revenue": None})
    assert [item["id"] for item in payload["sections"]] == [
        "executive_summary",
        "dataset_overview",
        "methodology",
    ]
    assert any("revenue analysis" in warning for warning in payload["warnings"])
    assert payload["revenue_analysis"] is None


def test_saved_report_lifecycle() -> None:
    sid = upload("report-lifecycle.csv", SALES_CSV)

    created = client.post(f"/api/datasets/{sid}/reports", json=report_config())
    assert created.status_code == 201, created.text
    saved = created.json()
    report_id = saved["id"]
    assert saved["name"] == "Monthly sales review"
    assert saved["dataset_filename"] == "report-lifecycle.csv"
    assert saved["dataset_available"] is True
    assert saved["version"] == "cleaned"
    assert saved["config"]["title"] == "Monthly sales review"

    listed = client.get("/api/reports", params={"dataset_id": sid}).json()
    assert [item["id"] for item in listed["reports"]] == [report_id]
    assert listed["calculation_mode"] == "live"

    reopened = client.get(f"/api/reports/{report_id}")
    assert reopened.status_code == 200
    assert reopened.json()["mapping"]["revenue"] == "Revenue"

    generated = client.post(f"/api/reports/{report_id}/generate")
    assert generated.status_code == 200, generated.text
    assert generated.json()["report"]["id"] == report_id
    assert {item["id"] for item in generated.json()["kpis"]}

    renamed = client.patch(f"/api/reports/{report_id}", json={"name": "Board pack"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Board pack"

    edited = client.patch(
        f"/api/reports/{report_id}",
        json={"config": report_config(title="Board pack", sections=["kpi_cards"])},
    )
    assert edited.status_code == 200
    assert edited.json()["name"] == "Board pack"

    duplicate = client.post(f"/api/reports/{report_id}/duplicate")
    assert duplicate.status_code == 201
    assert duplicate.json()["id"] != report_id
    assert duplicate.json()["name"] == "Board pack (copy)"

    deleted = client.delete(f"/api/reports/{duplicate.json()['id']}")
    assert deleted.status_code == 204
    missing = client.get(f"/api/reports/{duplicate.json()['id']}")
    assert missing.status_code == 404

    assert client.patch("/api/reports/999999", json={"name": "x"}).status_code == 404
    assert client.delete(f"/api/reports/{report_id}").status_code == 204


def test_report_exports_are_real_files() -> None:
    sid = upload("report-exports.csv", SALES_CSV)

    pdf = client.post(
        f"/api/datasets/{sid}/reports/export/pdf", json=report_config()
    )
    assert pdf.status_code == 200, pdf.text
    assert pdf.headers["content-type"] == "application/pdf"
    assert ".pdf" in pdf.headers["content-disposition"]
    assert pdf.content.startswith(b"%PDF")
    assert len(pdf.content) > 5_000

    xlsx = client.post(
        f"/api/datasets/{sid}/reports/export/xlsx", json=report_config()
    )
    assert xlsx.status_code == 200, xlsx.text
    assert "spreadsheetml" in xlsx.headers["content-type"]
    workbook = pd.ExcelFile(io.BytesIO(xlsx.content))
    assert "Executive Summary" in workbook.sheet_names
    assert "KPI Summary" in workbook.sheet_names
    assert "Cleaned Data" in workbook.sheet_names
    kpi_sheet = pd.read_excel(io.BytesIO(xlsx.content), sheet_name="KPI Summary", header=3)
    revenue_row = kpi_sheet[kpi_sheet["KPI"] == "Total revenue"].iloc[0]
    assert float(revenue_row["Value"]) == 10700

    summary_csv = client.post(
        f"/api/datasets/{sid}/reports/export/csv", json=report_config()
    )
    assert summary_csv.status_code == 200
    assert summary_csv.headers["content-type"].startswith("text/csv")
    assert summary_csv.content.startswith(b"\xef\xbb\xbf")
    text = summary_csv.content.decode("utf-8-sig")
    assert "Monthly sales review" in text
    assert "Revenue" in text

    kpi_csv = client.post(
        f"/api/datasets/{sid}/reports/export/csv",
        params={"kind": "kpi"},
        json=report_config(),
    )
    assert kpi_csv.status_code == 200
    assert kpi_csv.content.decode("utf-8-sig").splitlines()[0] == "KPI,Value,Format,Definition"


def test_data_export_covers_original_cleaned_and_filtered_rows() -> None:
    sid = upload("report-data.csv", SALES_CSV)
    cleaned = client.post(
        f"/api/datasets/{sid}/cleaning/apply",
        json={"remove_duplicates": True, "trim_whitespace": True},
    )
    assert cleaned.status_code == 200, cleaned.text

    original = client.post(
        f"/api/datasets/{sid}/data-export/csv",
        json={"version": "original", "filters": EMPTY_FILTERS},
    )
    assert original.status_code == 200
    assert "-original-" in original.headers["content-disposition"]
    frame = pd.read_csv(io.BytesIO(original.content), dtype=str)
    assert frame.shape == (12, 7)

    filtered = client.post(
        f"/api/datasets/{sid}/data-export/xlsx",
        json={
            "version": "cleaned",
            "filters": {
                "date": None,
                "categories": [{"column": "City", "values": ["Delhi"]}],
                "numeric": [],
            },
        },
    )
    assert filtered.status_code == 200
    assert "-filtered-" in filtered.headers["content-disposition"]
    workbook = pd.ExcelFile(io.BytesIO(filtered.content))
    exported = pd.read_excel(io.BytesIO(filtered.content), header=2)
    assert len(exported) == 6
    assert set(exported["City"]) == {"Delhi"}
    assert workbook.sheet_names == ["Filtered data"]


def test_report_requests_are_validated() -> None:
    sid = upload("report-invalid.csv", SALES_CSV)

    bad_mapping = client.post(
        f"/api/datasets/{sid}/reports/preview",
        json=report_config(mapping={**MAPPING, "product": "Not_A_Column"}),
    )
    assert bad_mapping.status_code == 400
    assert "Not_A_Column" in bad_mapping.json()["detail"]

    missing_dataset = client.post(
        "/api/datasets/nope/reports/preview", json=report_config()
    )
    assert missing_dataset.status_code == 404

    missing_title = client.post(
        f"/api/datasets/{sid}/reports/preview",
        json={k: v for k, v in report_config().items() if k != "title"},
    )
    assert missing_title.status_code == 422

    too_many_sections = client.post(
        f"/api/datasets/{sid}/reports/preview",
        json=report_config(sections=ALL_SECTIONS * 2),
    )
    assert too_many_sections.status_code == 422

    bad_forecast = client.post(
        f"/api/datasets/{sid}/reports/preview",
        json=report_config(forecast={"frequency": "year", "horizon": 4}),
    )
    assert bad_forecast.status_code == 422

    bad_template = client.post(
        f"/api/datasets/{sid}/reports/preview", json=report_config(template="unknown")
    )
    assert bad_template.status_code == 422
