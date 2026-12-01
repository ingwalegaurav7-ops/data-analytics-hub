"""Health-check endpoints.

The frontend calls GET /api/health to display an honest connection status.
Nothing here touches a database yet, so the check reports process health only.
"""

from datetime import datetime, timezone

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.core.config import get_settings

router = APIRouter(tags=["health"])


class HealthResponse(BaseModel):
    status: str = Field(description="Overall status, 'ok' when the API is responding.")
    service: str = Field(description="Human readable service name.")
    version: str = Field(description="API version.")
    stage: int = Field(description="Build stage currently implemented.")
    mode: str = Field(description="'demo' while no live data source is connected.")
    timestamp: str = Field(description="UTC time the check ran, ISO 8601.")


@router.get("/health", response_model=HealthResponse, summary="Service health check")
async def health_check() -> HealthResponse:
    settings = get_settings()
    return HealthResponse(
        status="ok",
        service=settings.app_name,
        version=settings.app_version,
        stage=settings.stage,
        mode="hybrid",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )


@router.get("/health/live", summary="Liveness probe")
async def liveness() -> dict[str, str]:
    return {"status": "alive"}
