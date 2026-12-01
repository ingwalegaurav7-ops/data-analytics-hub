"""Stage 5 report endpoints: generate, save, reopen and export.

The browser sends a declarative report configuration. Every number is
recalculated from the selected dataset version, so a saved report always
describes the current data. Saved reports live in the local SQLite database and
survive browser refreshes and backend restarts.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import ValidationError

from app.schemas.analytics import DataVersion
from app.schemas.reports import DataExportRequest, ReportConfig, ReportUpdateRequest
from app.services import analytics, recommendations, report_exports, report_store, reports
from app.services.storage import DatasetNotFound, DatasetRecord, store

logger = logging.getLogger(__name__)
router = APIRouter(tags=["reports"])

ExportFormat = Literal["pdf", "xlsx", "csv"]


def _record(dataset_id: str) -> DatasetRecord:
    try:
        return store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is no longer in the local library. It may have been deleted — "
                "choose another dataset or upload the file again."
            ),
        ) from exc


def _frame(record: DatasetRecord, version: DataVersion):
    return record.original if version == "original" else record.current()


def _dataset_info(record: DatasetRecord, frame, version: DataVersion) -> dict[str, Any]:
    return {
        "id": record.id,
        "filename": record.filename,
        "file_type": record.file_type,
        "size_bytes": record.size_bytes,
        "uploaded_at": record.uploaded_at.isoformat(),
        "version": version,
        "version_label": "Original upload" if version == "original" else "Cleaned data",
        "rows": int(frame.shape[0]),
        "columns": int(frame.shape[1]),
    }


def _validate(frame, config: ReportConfig) -> list[str]:
    try:
        return analytics.validate_mapping(frame, config.mapping.model_dump())
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc


def _generate(
    record: DatasetRecord,
    config: ReportConfig,
    *,
    saved_id: int | None = None,
) -> tuple[dict[str, Any], Any]:
    frame = _frame(record, config.version)
    warnings = _validate(frame, config)
    mapping = config.mapping.model_dump()
    currency = config.mapping.currency or analytics.detect_currency(frame, mapping)["code"]
    try:
        reviews = recommendations.load_reviews(record.id, config.version)
    except Exception:  # pragma: no cover - reviews are optional context
        reviews = {}
    payload = reports.generate_report(
        frame=frame,
        mapping=mapping,
        currency=currency,
        config=config.model_dump(),
        dataset=_dataset_info(record, frame, config.version),
        dataset_id=record.id,
        saved_id=saved_id,
        reviews=reviews,
    )
    payload["warnings"] = warnings + payload.get("warnings", [])
    return payload, frame


def _config_from_saved(report_id: int) -> tuple[dict[str, Any], ReportConfig]:
    try:
        saved = report_store.get_report(report_id)
    except report_store.ReportStoreError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc
    try:
        config = ReportConfig.model_validate(saved["config"])
    except ValidationError as exc:
        logger.warning("Saved report %s has an invalid configuration: %s", report_id, exc)
        raise HTTPException(
            status_code=409,
            detail=(
                "This saved report's configuration is no longer valid. Edit it and save "
                "again, or duplicate it and choose fresh sections."
            ),
        ) from exc
    return saved, config


def _response(data: bytes, filename: str, media_type: str) -> Response:
    return Response(
        content=data,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


def _export(
    payload: dict[str, Any],
    frame,
    record: DatasetRecord,
    config: ReportConfig,
    fmt: ExportFormat,
    kind: str,
) -> Response:
    filtered = analytics.apply_filters(frame, config.filters.model_dump())
    filename = report_exports.export_filename(payload, fmt)
    if fmt == "pdf":
        data = report_exports.report_pdf(payload)
        return _response(data, filename, "application/pdf")
    if fmt == "xlsx":
        data = report_exports.report_xlsx(
            payload,
            original=record.original,
            cleaned=record.current(),
            filtered=filtered,
        )
        return _response(
            data,
            filename,
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
    data = report_exports.report_csv(payload, kind=kind)
    return _response(data, filename, "text/csv; charset=utf-8")


@router.get("/reports", summary="List saved reports")
def list_reports(dataset_id: str | None = Query(default=None)) -> dict[str, Any]:
    return {
        "reports": report_store.list_reports(dataset_id),
        "calculation_mode": "live",
        "generated_at": reports.generated_at(),
    }


@router.get(
    "/datasets/{dataset_id}/reports/capabilities",
    summary="Templates and sections supported by this dataset",
)
def report_capabilities(
    dataset_id: str, version: DataVersion = Query(default="cleaned")
) -> dict[str, Any]:
    record = _record(dataset_id)
    frame = _frame(record, version)
    try:
        catalog = analytics.suggest_mapping(frame)
    except Exception:  # pragma: no cover - defensive
        logger.exception("Report capability detection failed for %s", dataset_id)
        raise HTTPException(
            status_code=500, detail="The report options could not be inspected."
        )
    return {
        "dataset": _dataset_info(record, frame, version),
        **reports.capabilities(frame, catalog),
    }


@router.post(
    "/datasets/{dataset_id}/reports/preview",
    summary="Generate a report without saving it",
)
def preview_report(dataset_id: str, config: ReportConfig) -> dict[str, Any]:
    record = _record(dataset_id)
    payload, _ = _generate(record, config)
    return payload


@router.post(
    "/datasets/{dataset_id}/reports",
    summary="Save a report configuration",
    status_code=201,
)
def create_report(dataset_id: str, config: ReportConfig) -> dict[str, Any]:
    record = _record(dataset_id)
    _validate(_frame(record, config.version), config)
    saved = report_store.save_report(
        dataset_id=record.id,
        dataset_filename=record.filename,
        config=config.model_dump(),
    )
    return saved


@router.get("/reports/{report_id}", summary="Reopen a saved report configuration")
def get_report(report_id: int) -> dict[str, Any]:
    try:
        return report_store.get_report(report_id)
    except report_store.ReportStoreError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc


@router.patch("/reports/{report_id}", summary="Rename or edit a saved report")
def update_report(report_id: int, request: ReportUpdateRequest) -> dict[str, Any]:
    try:
        existing = report_store.get_report(report_id)
    except report_store.ReportStoreError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc
    config = request.config.model_dump() if request.config else None
    if config is None and request.name is None:
        raise HTTPException(status_code=400, detail="Send a name or a configuration.")
    if request.config is not None:
        try:
            record = store.get(existing["dataset_id"])
        except DatasetNotFound as exc:
            raise HTTPException(
                status_code=409,
                detail=(
                    "The dataset for this report was deleted. Delete the report or create a "
                    "new one from an available dataset."
                ),
            ) from exc
        _validate(_frame(record, request.config.version), request.config)
    try:
        return report_store.update_report(report_id, name=request.name, config=config)
    except report_store.ReportStoreError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc


@router.post(
    "/reports/{report_id}/duplicate",
    summary="Duplicate a saved report",
    status_code=201,
)
def duplicate_report(report_id: int) -> dict[str, Any]:
    try:
        return report_store.duplicate_report(report_id)
    except report_store.ReportStoreError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc


@router.delete("/reports/{report_id}", summary="Delete a saved report", status_code=204)
def delete_report(report_id: int) -> Response:
    try:
        report_store.delete_report(report_id)
    except report_store.ReportStoreError as exc:
        raise HTTPException(status_code=404, detail=exc.message) from exc
    return Response(status_code=204)


@router.post("/reports/{report_id}/generate", summary="Regenerate a saved report")
def regenerate_report(report_id: int) -> dict[str, Any]:
    saved, config = _config_from_saved(report_id)
    try:
        record = store.get(saved["dataset_id"])
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=409,
            detail=(
                "The dataset for this saved report was deleted. The report configuration is "
                "kept — delete it, or recreate the report from an available dataset."
            ),
        ) from exc
    payload, _ = _generate(record, config, saved_id=report_id)
    return payload


@router.post(
    "/reports/{report_id}/export/{fmt}",
    summary="Download a saved report as PDF, Excel or CSV",
)
def export_saved_report(
    report_id: int,
    fmt: ExportFormat,
    kind: str = Query(default="summary"),
) -> Response:
    saved, config = _config_from_saved(report_id)
    try:
        record = store.get(saved["dataset_id"])
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=409,
            detail=(
                "The dataset for this saved report was deleted, so it cannot be exported. "
                "Delete the report or recreate it from an available dataset."
            ),
        ) from exc
    payload, frame = _generate(record, config, saved_id=report_id)
    return _export(payload, frame, record, config, fmt, kind)


@router.post(
    "/datasets/{dataset_id}/reports/export/{fmt}",
    summary="Export an unsaved report configuration",
)
def export_report(
    dataset_id: str,
    fmt: ExportFormat,
    config: ReportConfig,
    kind: str = Query(default="summary"),
) -> Response:
    record = _record(dataset_id)
    payload, frame = _generate(record, config)
    return _export(payload, frame, record, config, fmt, kind)


@router.post(
    "/datasets/{dataset_id}/data-export/{fmt}",
    summary="Download original, cleaned or filtered dataset rows",
)
def export_data(
    dataset_id: str,
    fmt: Literal["csv", "xlsx"],
    request: DataExportRequest,
) -> Response:
    record = _record(dataset_id)
    frame = _frame(record, request.version)
    try:
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    stem = "".join(
        character if character.isalnum() or character in "-_" else "-"
        for character in record.filename.rsplit(".", 1)[0]
    ).strip("-") or "dataset"
    scope = "filtered" if (
        request.filters.date
        or request.filters.categories
        or request.filters.numeric
    ) else request.version
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if fmt == "csv":
        data = report_exports.dataset_csv(filtered)
        return _response(
            data,
            f"{stem}-{scope}-{stamp}.csv",
            "text/csv; charset=utf-8",
        )
    data = report_exports.dataset_xlsx(
        filtered, "Filtered data" if scope == "filtered" else (
            "Original data" if scope == "original" else "Cleaned data"
        )
    )
    return _response(
        data,
        f"{stem}-{scope}-{stamp}.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
