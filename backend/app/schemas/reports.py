"""Validated request models for Stage 5 reports.

A report is a saved *configuration* — template, selected sections, dataset
version, confirmed mapping, filters and chart definitions. Numbers are always
recalculated from the dataset; a report never stores copied rows.

The browser only sends declarative fields. Column names are resolved against the
selected dataset version inside the report service, and no SQL, expressions or
code from the browser is executed.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.analytics import AnalyticsRequest, ChartInterval, ChartSpec, Filters

ReportTemplate = Literal[
    "executive_summary",
    "sales_performance",
    "data_quality",
    "recommendations",
    "forecasting",
    "custom",
]

ReportSection = Literal[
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
    "forecast",
    "data_tables",
    "methodology",
]

ForecastFrequency = Literal["day", "week", "month"]

MAX_REPORT_CHARTS = 8
MAX_REPORT_DASHBOARDS = 3
MAX_REPORT_SECTIONS = 14


class ReportChartItem(BaseModel):
    """One chart the user added to a custom report."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, max_length=120)
    chart: ChartSpec


class ReportForecastConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    frequency: ForecastFrequency = "week"
    horizon: int = Field(default=8, ge=1, le=90)
    # Optional real numeric column. When omitted the service forecasts the
    # mapped revenue measure (or the first usable numeric column).
    target_column: str | None = Field(default=None, max_length=300)


class ReportConfig(AnalyticsRequest):
    """Everything needed to generate a report from the selected dataset."""

    title: str = Field(min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    template: ReportTemplate = "custom"
    sections: list[ReportSection] = Field(
        default_factory=list, max_length=MAX_REPORT_SECTIONS
    )
    interval: ChartInterval | None = None
    charts: list[ReportChartItem] = Field(
        default_factory=list, max_length=MAX_REPORT_CHARTS
    )
    dashboard_ids: list[int] = Field(
        default_factory=list, max_length=MAX_REPORT_DASHBOARDS
    )
    forecast: ReportForecastConfig | None = None


class ReportUpdateRequest(BaseModel):
    """Rename a report or replace its configuration."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=120)
    config: ReportConfig | None = None


class DataExportRequest(BaseModel):
    """Original, cleaned or filtered dataset rows for CSV/XLSX download."""

    model_config = ConfigDict(extra="forbid")

    version: Literal["original", "cleaned"] = "cleaned"
    filters: Filters = Field(default_factory=Filters)
