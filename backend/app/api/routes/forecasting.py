"""Stage 4.3 forecasting endpoint.

The forecast is calculated from the selected dataset version, after the same
analytics filters used elsewhere. No rows are sent to an AI provider and no
predictions are invented when the history is too short.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException

from app.schemas.forecasting import ForecastRequest
from app.services import analytics, forecasting
from app.services.storage import DatasetNotFound, DatasetRecord, store

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["forecasting"])


def _record(dataset_id: str) -> DatasetRecord:
    try:
        return store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is no longer available in the local library. "
                "Choose another saved dataset or upload it again."
            ),
        ) from exc


def _frame(record: DatasetRecord, version: str):
    return record.original if version == "original" else record.current()


def _dataset_info(record: DatasetRecord, frame, version: str) -> dict:
    return {
        "id": record.id,
        "filename": record.filename,
        "file_type": record.file_type,
        "size_bytes": record.size_bytes,
        "uploaded_at": record.uploaded_at.isoformat(),
        "cleaning_steps": len(record.steps),
        "version": version,
        "version_label": "Original upload" if version == "original" else "Cleaned data",
        "rows": int(frame.shape[0]),
        "columns": int(frame.shape[1]),
    }


@router.post("/{dataset_id}/forecast", summary="Forecast a numeric target over time")
def create_forecast(dataset_id: str, request: ForecastRequest) -> dict:
    record = _record(dataset_id)
    frame = _frame(record, request.version)
    mapping = request.mapping.model_dump()

    try:
        warnings = analytics.validate_mapping(frame, mapping)
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc

    try:
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
        currency = request.mapping.currency or analytics.detect_currency(frame, mapping)["code"]
        result = forecasting.forecast(
            filtered,
            mapping,
            date_column=request.date_column,
            target_column=request.target_column,
            frequency=request.frequency,
            horizon=request.horizon,
            aggregation=request.aggregation,
            currency=currency,
        )
    except forecasting.ForecastError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Forecast failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail=(
                "The forecast could not be calculated. Your data is unchanged — "
                "try a different target, date column or frequency."
            ),
        )

    return {
        "dataset": _dataset_info(record, frame, request.version),
        "version": request.version,
        "total_rows": int(frame.shape[0]),
        "filtered_rows": int(filtered.shape[0]),
        "used_rows": result["used_rows"],
        "generated_at": result["generated_at"],
        **result,
        "warnings": warnings + result["warnings"],
    }
