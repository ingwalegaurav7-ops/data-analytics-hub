"""Stage 4.4 dashboard generator endpoints.

Dashboards are stored under the dataset they were generated from. Every open
recalculates its widgets against the dataset version and mapping captured when
it was saved, so numbers are never stale. No AI provider is called.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException

from app.schemas.analytics import Filters
from app.schemas.dashboards import (
    DashboardDraftRequest,
    DashboardGenerateRequest,
    DashboardSaveRequest,
    DashboardUpdateRequest,
)
from app.services import analytics, dashboards
from app.services.storage import DatasetNotFound, store

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["dashboards"])


def _record(dataset_id: str):
    try:
        return store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is no longer available in the local library. "
                "Choose a saved file on Datasets or upload it again."
            ),
        ) from exc


def _dataset_info(record, frame, version: str) -> dict:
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


def _prepare(record, request) -> tuple:
    frame = record.original if request.version == "original" else record.current()
    mapping = request.mapping.model_dump()
    try:
        warnings = analytics.validate_mapping(frame, mapping)
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    currency = request.mapping.currency or analytics.detect_currency(frame, mapping)["code"]
    return frame, filtered, mapping, warnings, currency


def _wrap(payload: dict, record, frame, filtered, request, warnings, currency) -> dict:
    return {
        "dataset": _dataset_info(record, frame, request.version),
        "version": request.version,
        "filtered_rows": int(filtered.shape[0]),
        "warnings": warnings,
        "currency": currency,
        **payload,
    }


def _saved_detail(dataset_id: str, dashboard_id: int) -> dict:
    saved = dashboards.get_dashboard(dataset_id, dashboard_id)
    record = _record(dataset_id)
    frame = record.original if saved["version"] == "original" else record.current()
    try:
        warnings = analytics.validate_mapping(frame, saved["mapping"])
        filters = Filters.model_validate(saved["filters"]).model_dump()
        filtered = analytics.apply_filters(frame, filters)
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=(
                "This saved dashboard refers to columns or filters that are not in the "
                "selected dataset version any more."
            ),
        ) from exc

    currency = (
        saved["mapping"].get("currency")
        or analytics.detect_currency(frame, saved["mapping"])["code"]
    )
    return {
        "dataset": _dataset_info(record, frame, saved["version"]),
        "filtered_rows": int(filtered.shape[0]),
        "warnings": warnings,
        **dashboards.dashboard_payload(
            saved, filtered, saved["mapping"], currency
        ),
    }


@router.post(
    "/{dataset_id}/dashboards/generate",
    summary="Generate an unsaved dashboard draft",
)
def generate_dashboard(dataset_id: str, request: DashboardGenerateRequest) -> dict:
    record = _record(dataset_id)
    frame, filtered, mapping, warnings, currency = _prepare(record, request)
    try:
        draft = dashboards.generate_dashboard(
            filtered, mapping, currency, request.description
        )
        payload = dashboards.generated_payload(
            dataset_id,
            filtered,
            mapping,
            draft["widgets"],
            currency,
            name=request.name
            or dashboards.suggest_name(request.description, record.filename),
            filename=record.filename,
        )
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:
        logger.exception("Dashboard generation failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="The dashboard could not be generated. Your data is unchanged — try again.",
        )
    return _wrap(payload, record, frame, filtered, request, warnings, currency)


@router.post(
    "/{dataset_id}/dashboards/preview",
    summary="Recalculate dashboard widgets before saving",
)
def preview_dashboard(dataset_id: str, request: DashboardDraftRequest) -> dict:
    record = _record(dataset_id)
    frame, filtered, mapping, warnings, currency = _prepare(record, request)
    try:
        widgets = [widget.model_dump() for widget in request.widgets]
        computed = dashboards.compute_widgets(filtered, mapping, widgets, currency)
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    return _wrap(
        {
            "saved": False,
            "widgets": computed,
            "total_rows": int(frame.shape[0]),
        },
        record,
        frame,
        filtered,
        request,
        warnings,
        currency,
    )


@router.get("/{dataset_id}/dashboards", summary="Saved dashboards for a dataset")
def list_saved_dashboards(dataset_id: str) -> dict:
    _record(dataset_id)
    items = dashboards.list_dashboards(dataset_id)
    return {"dashboards": items, "count": len(items)}


@router.get(
    "/{dataset_id}/dashboards/{dashboard_id}",
    summary="Open a saved dashboard with current numbers",
)
def get_saved_dashboard(dataset_id: str, dashboard_id: int) -> dict:
    try:
        return _saved_detail(dataset_id, dashboard_id)
    except dashboards.DashboardError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc


@router.post("/{dataset_id}/dashboards", summary="Save a dashboard locally")
def save_dashboard(dataset_id: str, request: DashboardSaveRequest) -> dict:
    record = _record(dataset_id)
    frame, filtered, mapping, _, currency = _prepare(record, request)
    widgets = [widget.model_dump() for widget in request.widgets]
    try:
        computed = dashboards.compute_widgets(filtered, mapping, widgets, currency)
        problem = next((entry for entry in computed if entry["error"]), None)
        if problem:
            raise dashboards.DashboardError(
                f"'{problem['config']['title']}' cannot be saved: {problem['error']}"
            )
        dashboard_id = dashboards.save_dashboard(
            dataset_id=dataset_id,
            name=request.name,
            version=request.version,
            mapping=mapping,
            filters=request.filters.model_dump(),
            widgets=widgets,
        )
        return _saved_detail(dataset_id, dashboard_id)
    except dashboards.DashboardError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc


@router.patch(
    "/{dataset_id}/dashboards/{dashboard_id}",
    summary="Rename or edit a saved dashboard",
)
def update_saved_dashboard(
    dataset_id: str, dashboard_id: int, request: DashboardUpdateRequest
) -> dict:
    try:
        current = dashboards.get_dashboard(dataset_id, dashboard_id)
        if request.widgets is not None:
            record = _record(dataset_id)
            frame = (
                record.original
                if current["version"] == "original"
                else record.current()
            )
            filters = Filters.model_validate(current["filters"]).model_dump()
            filtered = analytics.apply_filters(frame, filters)
            currency = (
                current["mapping"].get("currency")
                or analytics.detect_currency(frame, current["mapping"])["code"]
            )
            computed = dashboards.compute_widgets(
                filtered,
                current["mapping"],
                [widget.model_dump() for widget in request.widgets],
                currency,
            )
            problem = next((entry for entry in computed if entry["error"]), None)
            if problem:
                raise dashboards.DashboardError(
                    f"'{problem['config']['title']}' cannot be saved: {problem['error']}"
                )
        dashboards.update_dashboard(
            dataset_id,
            dashboard_id,
            name=request.name,
            widgets=(
                None
                if request.widgets is None
                else [widget.model_dump() for widget in request.widgets]
            ),
        )
        return _saved_detail(dataset_id, dashboard_id)
    except dashboards.DashboardError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc


@router.delete(
    "/{dataset_id}/dashboards/{dashboard_id}",
    summary="Delete a saved dashboard",
)
def delete_saved_dashboard(dataset_id: str, dashboard_id: int) -> dict:
    _record(dataset_id)
    try:
        dashboards.delete_dashboard(dataset_id, dashboard_id)
    except dashboards.DashboardError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc
    return {
        "message": "Dashboard deleted from this computer.",
        "dashboard_id": dashboard_id,
    }
