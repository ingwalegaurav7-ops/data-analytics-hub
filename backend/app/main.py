"""Data Analytics Hub — FastAPI application entry point.

Run locally with:
    uvicorn app.main:app --reload
Interactive docs: http://127.0.0.1:8000/docs
"""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import get_settings
from app.middleware import SessionMiddleware

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Backend for Data Analytics Hub. Datasets are uploaded, profiled, cleaned, "
        "exported and analysed with mapping, KPIs, filters, charts and filtered "
        "tables. Stage 4 adds a deterministic natural-language assistant (optional "
        "AI explanations of already-calculated facts) and a persistent local library. "
        "Stage 4.3 adds deterministic forecasting with holdout validation and "
        "Stage 5 adds automatic insights calculated with pandas. Reports arrive "
        "in a later stage."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(SessionMiddleware)

app.include_router(api_router)

# Serve the built React application when present (production / Render).
_FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if _FRONTEND_DIST.is_dir():
    _assets = _FRONTEND_DIST / "assets"
    if _assets.is_dir():
        app.mount(
            "/assets", StaticFiles(directory=_assets), name="frontend-assets"
        )

    @app.get("/{full_path:path}", include_in_schema=False)
    async def _spa(full_path: str) -> FileResponse:
        # Never mask missing API routes or traversal attempts with the SPA shell.
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        # SPA routes are all single-segment paths; anything with a slash is not a
        # client route and must not be masked by the index shell.
        if "/" in full_path:
            raise HTTPException(status_code=404, detail="Not found")
        if ".." in full_path.split("/"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        try:
            candidate.relative_to(_FRONTEND_DIST.resolve())
        except ValueError:
            raise HTTPException(status_code=404, detail="Not found")
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_FRONTEND_DIST / "index.html")


@app.get("/", tags=["root"], summary="API root")
async def root() -> dict[str, str]:
    return {
        "service": settings.app_name,
        "version": settings.app_version,
        "stage": str(settings.stage),
        "docs": "/docs",
        "health": "/api/health",
    }
