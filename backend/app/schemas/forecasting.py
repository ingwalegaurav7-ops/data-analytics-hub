"""Validated request models for the Stage 4.3 forecasting endpoint.

The browser chooses a dataset version, a date column, a numeric target, a
frequency and a horizon. It never sends model code or expressions; the
forecasting service resolves both column names against the selected frame.
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.analytics import AnalyticsRequest

ForecastFrequency = Literal["day", "week", "month"]
ForecastAggregation = Literal["sum", "avg"]


class ForecastRequest(AnalyticsRequest):
    date_column: str = Field(min_length=1, max_length=300)
    target_column: str = Field(min_length=1, max_length=300)
    frequency: ForecastFrequency = "week"
    horizon: int = Field(default=8, ge=1, le=90)
    aggregation: ForecastAggregation = "sum"
