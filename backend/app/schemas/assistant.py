"""Validated request models for the Stage 4.1 AI Data Analyst.

The browser sends a plain-English question and the same confirmed column
mapping/filters used by Stage 3 analytics. It never sends code, SQL, column
expressions or the dataset itself. Every identifier is validated against the
selected frame before pandas uses it.
"""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.analytics import AnalyticsRequest


class AssistantTurn(BaseModel):
    """One previous chat turn, used only as limited context."""

    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=2_000)


class AssistantRequest(AnalyticsRequest):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(min_length=1, max_length=500)
    history: list[AssistantTurn] = Field(default_factory=list, max_length=8)
