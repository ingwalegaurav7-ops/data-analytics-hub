"""Stage 4.5 business recommendations endpoints.

Generating recommendations validates the same mapping and filters as the
analytics page, then runs deterministic rules. Review statuses are stored
locally per dataset version and merged into the generated cards.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Path

from app.schemas.recommendations import RecommendationRequest, ReviewRequest
from app.services import analytics, recommendations
from app.services.storage import DatasetNotFound, store

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["recommendations"])


def _summarise(items: list[dict]) -> dict:
    categories: dict[str, int] = {}
    priorities = {"high": 0, "medium": 0, "low": 0}
    statuses = {"open": 0, "acknowledged": 0, "dismissed": 0}
    for item in items:
        categories[item["category"]] = categories.get(item["category"], 0) + 1
        priorities[item["priority"]] = priorities.get(item["priority"], 0) + 1
        statuses[item["review_status"]] = statuses.get(item["review_status"], 0) + 1
    return {
        "total": len(items),
        "categories": categories,
        "priorities": priorities,
        "reviews": statuses,
    }


@router.post(
    "/{dataset_id}/recommendations",
    summary="Evidence-based recommendations for a dataset",
)
def dataset_recommendations(dataset_id: str, request: RecommendationRequest) -> dict:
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
        currency = request.mapping.currency or analytics.detect_currency(frame, mapping)[
            "code"
        ]
        reviews = recommendations.load_reviews(dataset_id, request.version)
        items = recommendations.build_recommendations(
            filtered, mapping, currency, reviews
        )
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Recommendation generation failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail=(
                "Recommendations could not be calculated. Your data is unchanged — try again."
            ),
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
        "currency": currency,
        "total_rows": int(frame.shape[0]),
        "filtered_rows": int(filtered.shape[0]),
        "warnings": warnings,
        "generated_at": analytics.generated_at(),
        "summary": _summarise(items),
        "recommendations": items,
    }


@router.patch(
    "/{dataset_id}/recommendations/{recommendation_id}",
    summary="Acknowledge, dismiss or reopen a recommendation",
)
def review_recommendation(
    dataset_id: str,
    request: ReviewRequest,
    recommendation_id: str = Path(
        min_length=1, max_length=80, pattern=r"^[a-z0-9_]+$"
    ),
) -> dict:
    try:
        store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is no longer available in the local library. "
                "Choose a saved file on Datasets or upload it again."
            ),
        ) from exc

    try:
        review = recommendations.set_review(
            dataset_id, request.version, recommendation_id, request.status
        )
    except recommendations.RecommendationError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc

    return {
        "message": (
            "Review status cleared."
            if request.status == "open"
            else f"Recommendation marked {request.status}."
        ),
        "version": request.version,
        **review,
    }
