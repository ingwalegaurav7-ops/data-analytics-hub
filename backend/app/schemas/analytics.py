"""Validated request models for the Stage 3 analytics endpoints.

The browser never sends SQL, expressions or pandas code. It sends column names,
a small fixed set of roles, and simple filter/aggregation enums. The analytics
service resolves every name against the selected frame before using it.
"""

from __future__ import annotations

from datetime import date as Date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DataVersion = Literal["original", "cleaned"]

ColumnRole = Literal[
    "date",
    "revenue",
    "price",
    "quantity",
    "order_id",
    "customer_id",
    "product",
    "category",
    "location",
    "cost",
    "profit",
]

Aggregation = Literal["sum", "avg", "count", "min", "max"]
ChartInterval = Literal["daily", "weekly", "monthly", "quarterly", "yearly"]
ChartType = Literal[
    "line",
    "area",
    "bar",
    "horizontal_bar",
    "stacked_bar",
    "donut",
    "scatter",
    "histogram",
]


class ColumnMapping(BaseModel):
    """Confirmed meaning of columns.

    A role is a single column. ``numeric`` and ``categorical`` list extra
    columns available for generic charts. ``rows_are_orders`` is explicit so a
    row count is never silently presented as an order count.
    """

    model_config = ConfigDict(extra="forbid")

    date: str | None = Field(default=None, max_length=300)
    revenue: str | None = Field(default=None, max_length=300)
    price: str | None = Field(default=None, max_length=300)
    quantity: str | None = Field(default=None, max_length=300)
    order_id: str | None = Field(default=None, max_length=300)
    customer_id: str | None = Field(default=None, max_length=300)
    product: str | None = Field(default=None, max_length=300)
    category: str | None = Field(default=None, max_length=300)
    location: str | None = Field(default=None, max_length=300)
    cost: str | None = Field(default=None, max_length=300)
    profit: str | None = Field(default=None, max_length=300)
    numeric: list[str] = Field(default_factory=list, max_length=100)
    categorical: list[str] = Field(default_factory=list, max_length=100)
    rows_are_orders: bool = False
    currency: str | None = Field(default=None, pattern=r"^[A-Z]{3}$")


class DateFilter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    column: str = Field(min_length=1, max_length=300)
    start: Date
    end: Date


class CategoryFilter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    column: str = Field(min_length=1, max_length=300)
    values: list[str] = Field(min_length=1, max_length=100)


class NumericFilter(BaseModel):
    model_config = ConfigDict(extra="forbid")

    column: str = Field(min_length=1, max_length=300)
    min: float | None = None
    max: float | None = None


class Filters(BaseModel):
    """Filters are ANDed together; category values within one filter are ORed."""

    model_config = ConfigDict(extra="forbid")

    date: DateFilter | None = None
    categories: list[CategoryFilter] = Field(default_factory=list, max_length=20)
    numeric: list[NumericFilter] = Field(default_factory=list, max_length=20)


class AnalyticsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: DataVersion = "cleaned"
    mapping: ColumnMapping
    filters: Filters = Field(default_factory=Filters)


class ChartSpec(BaseModel):
    """A safe, declarative chart definition.

    ``y`` may be a real numeric column, ``__revenue__`` for the derived revenue
    measure, or ``__count__`` for row counts. ``group_by`` is optional.
    """

    model_config = ConfigDict(extra="forbid")

    type: ChartType = "bar"
    x: str | None = Field(default=None, max_length=300)
    y: str | None = Field(default=None, max_length=300)
    aggregation: Aggregation = "sum"
    group_by: str | None = Field(default=None, max_length=300)
    sort: Literal["value_desc", "value_asc", "label_asc", "label_desc"] = "value_desc"
    limit: int = Field(default=10, ge=1, le=50)
    # Only used when the X axis is a date column. ``None`` keeps the automatic
    # bucket that suits the selected date range.
    interval: ChartInterval | None = None


class ChartRequest(AnalyticsRequest):
    chart: ChartSpec


class TableRequest(AnalyticsRequest):
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=25, ge=5, le=100)
    sort_by: str | None = Field(default=None, max_length=300)
    sort_dir: Literal["asc", "desc"] = "asc"
