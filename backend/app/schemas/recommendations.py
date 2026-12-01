"""Validated request models for Stage 4.5 business recommendations.

Generating recommendations reuses the analytics request (version, confirmed
mapping and filters). Reviewing one only changes its saved status; the
recommendation evidence is always recalculated from the dataset.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.analytics import AnalyticsRequest

ReviewStatus = Literal["open", "acknowledged", "dismissed"]


class RecommendationRequest(AnalyticsRequest):
    """Same selection as analytics, with no extra free-form input."""


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    version: Literal["original", "cleaned"] = "cleaned"
    status: ReviewStatus
