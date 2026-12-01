"""Stage 5 automatic insights endpoint.

The browser sends the same dataset version, confirmed mapping and filters the
analytics endpoints use. The backend validates every column name, applies the
filters once, and returns deterministic finding cards calculated from the
filtered frame. No AI provider is called.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException

from app.schemas.analytics import AnalyticsRequest
from app.services import analytics, insights
from app.services.storage import DatasetNotFound, store

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["insights"])


@router.post("/{dataset_id}/insights", summary="Automatic findings for a dataset")
def dataset_insights(dataset_id: str, request: AnalyticsRequest) -> dict:
    try:
        record = store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is no longer available in the local library. "
                "Choose a saved file on Datasets or upload it again."
            ),
        ) from exc

    frame = record.original if request.version == "original" else record.current()
    mapping = request.mapping.model_dump()

    try:
        warnings = analytics.validate_mapping(frame, mapping)
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
        payload = insights.generate_insights(
            filtered,
            mapping,
            request.mapping.currency
            or analytics.detect_currency(frame, mapping)["code"],
        )
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Insight generation failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="Insights could not be calculated. Your data is unchanged — try again.",
        )

    return {
        "dataset": {
            "id": record.id,
            "filename": record.filename,
            "file_type": record.file_type,
            "size_bytes": record.size_bytes,
            "uploaded_at": record.uploaded_at.isoformat(),
            "cleaning_steps": len(record.steps),
            "version": request.version,
            "version_label": (
                "Original upload" if request.version == "original" else "Cleaned data"
            ),
            "rows": int(frame.shape[0]),
            "columns": int(frame.shape[1]),
        },
        "version": request.version,
        "currency": request.mapping.currency
        or analytics.detect_currency(frame, mapping)["code"],
        "total_rows": int(frame.shape[0]),
        "filtered_rows": int(filtered.shape[0]),
        "warnings": warnings,
        "generated_at": analytics.generated_at(),
        **payload,
    }
