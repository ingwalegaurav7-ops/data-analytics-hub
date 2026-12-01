"""Validated request models for the Stage 4.4 AI dashboard generator.

The browser sends the same dataset version, confirmed mapping and filters as
the analytics pages, plus an editable list of widget definitions. Only known
fields are accepted: a widget is either a KPI reference or a declarative
ChartSpec, never SQL, expressions or code.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schemas.analytics import AnalyticsRequest, ChartSpec

WidgetKind = Literal["kpi", "chart"]
WidgetWidth = Literal["half", "full"]
KpiAggregation = Literal["sum", "avg", "count", "distinct", "min", "max"]
KpiFormat = Literal["currency", "number", "percent"]

MAX_DASHBOARD_WIDGETS = 24


class KpiSpec(BaseModel):
    """A declarative KPI calculation: one column, one aggregation, one format.

    ``column`` may be ``__revenue__`` for the derived price × quantity measure
    or ``__count__``/``None`` for row counts. Only named columns are accepted;
    no expressions or SQL are allowed.
    """

    model_config = ConfigDict(extra="forbid")

    column: str | None = Field(default=None, max_length=300)
    aggregation: KpiAggregation = "sum"
    format: KpiFormat = "number"
    decimals: int = Field(default=0, ge=0, le=4)


class DashboardWidget(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9:_-]+$")
    kind: WidgetKind
    title: str = Field(min_length=1, max_length=120)
    visible: bool = True
    width: WidgetWidth = "half"
    kpi_id: str | None = Field(default=None, max_length=100)
    kpi: KpiSpec | None = None
    chart: ChartSpec | None = None

    @model_validator(mode="after")
    def _check_kind_fields(self) -> "DashboardWidget":
        if self.kind == "kpi" and not self.kpi_id and self.kpi is None:
            raise ValueError("KPI widgets need a kpi_id or a KPI definition.")
        if self.kind == "chart" and self.chart is None:
            raise ValueError("Chart widgets need a chart definition.")
        return self


def _unique_ids(widgets: list[DashboardWidget]) -> list[DashboardWidget]:
    ids = [widget.id for widget in widgets]
    if len(ids) != len(set(ids)):
        raise ValueError("Every widget needs a unique id.")
    return widgets


class DashboardDraftRequest(AnalyticsRequest):
    """Widgets sent for a computed preview before they are saved."""

    widgets: list[DashboardWidget] = Field(min_length=1, max_length=MAX_DASHBOARD_WIDGETS)

    @model_validator(mode="after")
    def _check_ids(self) -> "DashboardDraftRequest":
        _unique_ids(self.widgets)
        return self


class DashboardSaveRequest(AnalyticsRequest):
    name: str = Field(min_length=1, max_length=80)
    widgets: list[DashboardWidget] = Field(min_length=1, max_length=MAX_DASHBOARD_WIDGETS)

    @model_validator(mode="after")
    def _check_ids(self) -> "DashboardSaveRequest":
        _unique_ids(self.widgets)
        return self


class DashboardUpdateRequest(BaseModel):
    """Editing a saved dashboard: rename it, change its widgets, or both."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=1, max_length=80)
    widgets: list[DashboardWidget] | None = Field(
        default=None, min_length=1, max_length=MAX_DASHBOARD_WIDGETS
    )

    @model_validator(mode="after")
    def _check_update(self) -> "DashboardUpdateRequest":
        if self.name is None and self.widgets is None:
            raise ValueError("Send a name, widgets, or both.")
        if self.widgets is not None:
            _unique_ids(self.widgets)
        return self


class DashboardGenerateRequest(AnalyticsRequest):
    """Optional brief for the generated draft.

    ``description`` is matched against known KPI and column roles to decide
    which cards and charts to put first. It is never sent to an AI provider.
    """

    name: str | None = Field(default=None, min_length=1, max_length=80)
    description: str | None = Field(default=None, max_length=280)
