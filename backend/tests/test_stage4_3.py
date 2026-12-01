"""Stage 4.3 forecasting tests.

Covers the happy path on a synthetic seasonal series, weekly and monthly
frequencies, filter scoping, the insufficient-data response, version selection,
horizon capping and invalid requests.
"""

from __future__ import annotations

from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

MAPPING = {
    "date": "Date",
    "revenue": "Revenue",
    "price": None,
    "quantity": None,
    "order_id": None,
    "customer_id": None,
    "product": "Product",
    "category": "Category",
    "location": None,
    "cost": None,
    "profit": None,
    "numeric": ["Revenue"],
    "categorical": ["Product", "Category"],
    "rows_are_orders": False,
    "currency": "INR",
}

EMPTY_FILTERS = {"date": None, "categories": [], "numeric": []}


def daily_csv(days: int, start: date = date(2024, 1, 1)) -> str:
    rows = ["Date,Revenue,Product,Category"]
    for index in range(days):
        day = start + timedelta(days=index)
        weekend = 450 if day.weekday() >= 5 else 0
        revenue = 1000 + index * 12 + weekend + (index % 5) * 20
        category = "Retail" if index % 2 == 0 else "Online"
        product = "Alpha" if index % 3 == 0 else "Beta"
        rows.append(f"{day.isoformat()},{revenue},{product},{category}")
    return "\n".join(rows) + "\n"


def monthly_csv(months: int) -> str:
    rows = ["Date,Revenue,Product,Category"]
    year, month = 2022, 1
    for index in range(months):
        revenue = 5000 + index * 180 + (700 if month in {11, 12} else 0)
        rows.append(f"{year}-{month:02d}-01,{revenue},Alpha,Retail")
        month += 1
        if month > 12:
            month = 1
            year += 1
    return "\n".join(rows) + "\n"


def upload(filename: str, content: str) -> str:
    response = client.post(
        "/api/datasets",
        files={"file": (filename, content.encode("utf-8"), "text/csv")},
    )
    assert response.status_code == 200, response.text
    return response.json()["dataset"]["id"]


def request_forecast(
    sid: str,
    *,
    date_column: str = "Date",
    target_column: str = "Revenue",
    frequency: str = "day",
    horizon: int = 14,
    aggregation: str = "sum",
    version: str = "cleaned",
    filters: dict | None = None,
) -> dict:
    response = client.post(
        f"/api/datasets/{sid}/forecast",
        json={
            "version": version,
            "mapping": MAPPING,
            "filters": filters or EMPTY_FILTERS,
            "date_column": date_column,
            "target_column": target_column,
            "frequency": frequency,
            "horizon": horizon,
            "aggregation": aggregation,
        },
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_daily_forecast_returns_history_forecast_and_validation() -> None:
    sid = upload("seasonal.csv", daily_csv(120))
    payload = request_forecast(sid)

    assert payload["status"] == "ok"
    assert payload["currency"] == "INR"
    assert payload["target_format"] == "currency"
    assert payload["frequency"] == "day"
    assert payload["horizon"] == 14
    assert len(payload["forecast"]) == 14
    assert len(payload["history"]) == 120
    assert payload["used_rows"] == 120

    model = payload["model"]
    assert model["seasonal"] is True
    assert "day-of-week" in model["label"]
    assert model["training_points"] == 120

    validation = payload["validation"]
    assert validation["method"] == "holdout"
    assert validation["holdout_periods"] == 24
    assert len(validation["points"]) == 24
    assert validation["mae"] is not None and validation["mae"] > 0
    assert validation["rmse"] is not None and validation["rmse"] > 0
    assert validation["mape"] is not None

    first = payload["forecast"][0]
    assert first["period"] > payload["history"][-1]["period"]
    assert isinstance(first["value"], float)
    assert payload["summary"]["history_points"] == 120
    assert payload["summary"]["total"] is not None


def test_weekly_and_monthly_frequencies() -> None:
    weekly = request_forecast(upload("weekly.csv", daily_csv(120)), frequency="week", horizon=6)
    assert weekly["status"] == "ok"
    assert weekly["frequency"] == "week"
    assert weekly["horizon"] == 6
    assert len(weekly["forecast"]) == 6
    assert weekly["model"]["seasonal"] is False
    assert 16 <= weekly["summary"]["history_points"] <= 19

    monthly = request_forecast(
        upload("monthly.csv", monthly_csv(30)),
        frequency="month",
        horizon=6,
    )
    assert monthly["status"] == "ok"
    assert monthly["frequency"] == "month"
    assert len(monthly["forecast"]) == 6
    assert monthly["model"]["method"] == "linear_trend_monthly_seasonal"
    assert monthly["summary"]["history_points"] == 30


def test_forecast_respects_filters_and_versions() -> None:
    sid = upload("filtered.csv", daily_csv(60))
    filtered = request_forecast(
        sid,
        horizon=7,
        filters={
            "date": None,
            "categories": [{"column": "Category", "values": ["Online"]}],
            "numeric": [],
        },
    )
    assert filtered["used_rows"] == 30
    assert filtered["filtered_rows"] == 30
    assert filtered["total_rows"] == 60

    original = request_forecast(sid, version="original", horizon=7)
    assert original["version"] == "original"
    assert original["dataset"]["version_label"] == "Original upload"


def test_insufficient_history_returns_a_warning_not_predictions() -> None:
    sid = upload("short.csv", daily_csv(5))
    payload = request_forecast(sid)

    assert payload["status"] == "insufficient_data"
    assert payload["forecast"] == []
    assert payload["model"] is None
    assert payload["validation"] is None
    assert payload["available_points"] == 5
    assert payload["minimum_points"] == 14
    assert any("at least 14" in warning for warning in payload["warnings"])
    assert any("5 day periods" in warning for warning in payload["warnings"])


def test_horizon_is_capped_to_available_history() -> None:
    payload = request_forecast(upload("shortish.csv", daily_csv(20)), horizon=90)
    assert payload["status"] == "ok"
    assert payload["requested_horizon"] == 90
    assert payload["horizon"] == 20
    assert len(payload["forecast"]) == 20
    assert any("reduced from 90 to 20" in warning for warning in payload["warnings"])


def test_forecast_is_deterministic() -> None:
    sid = upload("stable.csv", daily_csv(45))
    first = request_forecast(sid, frequency="week", horizon=4)
    second = request_forecast(sid, frequency="week", horizon=4)
    assert first["forecast"] == second["forecast"]
    assert first["validation"] == second["validation"]


def test_invalid_columns_and_missing_dataset_are_rejected() -> None:
    sid = upload("errors.csv", daily_csv(30))

    bad_target = client.post(
        f"/api/datasets/{sid}/forecast",
        json={
            "version": "cleaned",
            "mapping": MAPPING,
            "filters": EMPTY_FILTERS,
            "date_column": "Date",
            "target_column": "Category",
            "frequency": "week",
            "horizon": 4,
            "aggregation": "sum",
        },
    )
    assert bad_target.status_code == 400
    assert "mostly text" in bad_target.json()["detail"]

    bad_date = client.post(
        f"/api/datasets/{sid}/forecast",
        json={
            "version": "cleaned",
            "mapping": MAPPING,
            "filters": EMPTY_FILTERS,
            "date_column": "Missing",
            "target_column": "Revenue",
            "frequency": "week",
            "horizon": 4,
            "aggregation": "sum",
        },
    )
    assert bad_date.status_code == 400
    assert "not in this dataset" in bad_date.json()["detail"]

    missing = client.post(
        "/api/datasets/does-not-exist/forecast",
        json={
            "version": "cleaned",
            "mapping": MAPPING,
            "filters": EMPTY_FILTERS,
            "date_column": "Date",
            "target_column": "Revenue",
            "frequency": "week",
            "horizon": 4,
            "aggregation": "sum",
        },
    )
    assert missing.status_code == 404
