"""Stage 4.1 AI Data Analyst endpoints.

Every answer is calculated by the deterministic engine in
``app.services.assistant``. The optional AI provider only receives computed
facts for a short explanation; it never sees uploaded rows and never calculates
a number. Dataset IDs, versions, mappings, filters and column names are all
validated here before pandas is called.
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.core.config import get_settings
from app.schemas.analytics import DataVersion
from app.schemas.assistant import AssistantRequest
from app.services import ai, analytics, assistant, conversations
from app.services.storage import DatasetNotFound, DatasetRecord, store

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["assistant"])
status_router = APIRouter(prefix="/assistant", tags=["assistant"])


def _record(dataset_id: str) -> DatasetRecord:
    try:
        return store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is not in the local library. It may have been deleted — "
                "open Datasets and choose a saved file before asking a question."
            ),
        ) from exc


def _dataset_info(record: DatasetRecord, version: DataVersion, total_rows: int) -> dict[str, Any]:
    return {
        "id": record.id,
        "filename": record.filename,
        "version": version,
        "version_label": "Original upload" if version == "original" else "Cleaned data",
        "total_rows": total_rows,
        "cleaning_steps": len(record.steps),
    }


def _ai_facts(answer: dict[str, Any], dataset: dict[str, Any]) -> dict[str, Any]:
    """A compact aggregate payload for the optional explanation provider."""

    return {
        "dataset": {
            "filename": dataset.get("filename"),
            "version": dataset.get("version_label"),
            "rows_analysed": answer["data_source"]["rows_analysed"],
            "currency": answer["data_source"]["currency"],
            "filters": answer["data_source"]["filters"],
        },
        "question": answer["question"],
        "intent": answer["intent"],
        "title": answer["title"],
        "calculated_answer": answer["answer"],
        "calculation": answer["calculation"],
        "facts": answer["facts"][:8],
        "table": (
            {
                "columns": answer["table"]["columns"],
                "rows": answer["table"]["rows"][:8],
            }
            if answer.get("table")
            else None
        ),
        "warnings": answer["warnings"][:4],
    }


@router.post(
    "/{dataset_id}/assistant/query",
    summary="Ask a natural-language question about the selected dataset",
)
def assistant_query(dataset_id: str, request: AssistantRequest) -> dict[str, Any]:
    record = _record(dataset_id)
    frame = record.original if request.version == "original" else record.current()
    mapping = request.mapping.model_dump()

    try:
        analytics.validate_mapping(frame, mapping)
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc

    try:
        assistant.check_rate_limit(dataset_id)
    except assistant.AssistantError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    try:
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc

    currency = request.mapping.currency or analytics.detect_currency(frame, mapping)["code"]
    dataset = _dataset_info(record, request.version, int(frame.shape[0]))

    try:
        answer = assistant.answer_question(
            filtered,
            mapping,
            currency,
            request.question,
            dataset=dataset,
            filters=request.filters.model_dump(),
            history=[turn.model_dump() for turn in request.history],
        )
    except assistant.AssistantError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Assistant calculation failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail=(
                "The question could not be calculated. Your data is unchanged — try "
                "rephrasing it or ask for a dataset summary."
            ),
        )

    settings = get_settings()
    if answer.get("supported"):
        try:
            conversations.append_turn(dataset_id, request.version, request.question, answer)
        except Exception:
            logger.exception("Could not save assistant conversation for %s", dataset_id)
            answer.setdefault("warnings", []).append(
                "This answer was calculated, but the conversation could not be saved "
                "to the local library, so it may not reappear after a refresh."
            )

    if settings.ai_configured and answer.get("supported"):
        try:
            explanation = ai.explain(request.question, _ai_facts(answer, dataset), settings)
            answer["ai_explanation"] = explanation
            answer["mode"] = "ai"
        except ai.AIUnavailable as exc:
            answer["warnings"].append(
                f"AI explanation was unavailable ({exc}). The calculated answer below is "
                "complete and unaffected."
            )
            answer["mode"] = "deterministic"

    return answer


@router.get(
    "/{dataset_id}/assistant/conversation",
    summary="Restore the saved assistant conversation for a dataset version",
)
def get_assistant_conversation(
    dataset_id: str,
    version: DataVersion = Query(default="cleaned"),
) -> dict[str, Any]:
    _record(dataset_id)
    return conversations.get_conversation(dataset_id, version)


@router.delete(
    "/{dataset_id}/assistant/conversation",
    summary="Clear the saved assistant conversation for a dataset version",
)
def clear_assistant_conversation(
    dataset_id: str,
    version: DataVersion = Query(default="cleaned"),
) -> dict[str, Any]:
    _record(dataset_id)
    cleared = conversations.clear_conversation(dataset_id, version)
    return {
        "cleared": cleared,
        "dataset_id": dataset_id,
        "version": version,
    }


@status_router.get("/status", summary="Assistant calculation and AI explanation mode")
def assistant_status() -> dict[str, Any]:
    return ai.provider_status()


@router.get(
    "/{dataset_id}/assistant/suggestions",
    summary="Questions this dataset version can answer",
)
def assistant_suggestions(
    dataset_id: str,
    version: DataVersion = Query(default="cleaned"),
) -> dict[str, Any]:
    record = _record(dataset_id)
    frame = record.original if version == "original" else record.current()
    try:
        catalog = analytics.catalog_payload(frame)
        mapping = catalog["suggestions"]
        return {
            "version": version,
            "suggestions": assistant.supported_questions(frame, mapping),
            "columns": [
                {"name": item["name"], "kind": item["kind"]}
                for item in catalog["columns"]
            ],
        }
    except Exception:  # pragma: no cover - defensive
        logger.exception("Assistant suggestions failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="Question suggestions could not be prepared for this dataset.",
        )

