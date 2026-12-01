"""Collects all API routers for the application."""

from fastapi import APIRouter

from app.api.routes import (
    analytics,
    assistant,
    dashboards,
    datasets,
    forecasting,
    health,
    insights,
    recommendations,
    reports,
)

api_router = APIRouter(prefix="/api")
api_router.include_router(health.router)
api_router.include_router(datasets.router)
api_router.include_router(analytics.router)
api_router.include_router(insights.router)
api_router.include_router(forecasting.router)
api_router.include_router(dashboards.router)
api_router.include_router(recommendations.router)
api_router.include_router(reports.router)
api_router.include_router(assistant.router)
api_router.include_router(assistant.status_router)
