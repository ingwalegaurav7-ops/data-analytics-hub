"""Stage 3 analytics endpoints.

These reuse the Stage 2 in-memory dataset record. The browser chooses
``original`` or ``cleaned`` explicitly, confirms column meanings, and then asks
for a summary, a custom chart or a filtered table page. Column names are always
validated server-side before pandas touches them.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, HTTPException, Query

from app.schemas.analytics import (
    AnalyticsRequest,
    ChartRequest,
    DataVersion,
    TableRequest,
)
from app.services import analytics
from app.services.storage import DatasetNotFound, DatasetRecord, store

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["analytics"])


def _record(dataset_id: str) -> DatasetRecord:
    try:
        return store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is no longer available in this session. "
                "It may have expired after an hour of inactivity — please upload it again."
            ),
        ) from exc


def _frame(record: DatasetRecord, version: DataVersion):
    return record.original if version == "original" else record.current()


def _dataset_info(record: DatasetRecord, frame, version: DataVersion) -> dict:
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


def _mapping_dict(request: AnalyticsRequest) -> dict:
    return request.mapping.model_dump()


def _validate(frame, request: AnalyticsRequest) -> list[str]:
    try:
        return analytics.validate_mapping(frame, _mapping_dict(request))
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc


@router.get(
    "/{dataset_id}/analytics/columns",
    summary="Column types, statistics and mapping suggestions",
)
def analytics_columns(
    dataset_id: str,
    version: DataVersion = Query(default="cleaned"),
) -> dict:
    record = _record(dataset_id)
    frame = _frame(record, version)
    try:
        payload = analytics.catalog_payload(frame)
    except Exception:  # pragma: no cover - defensive
        logger.exception("Column inspection failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="The columns could not be inspected. Try refreshing the dataset.",
        )
    return {
        "dataset": _dataset_info(record, frame, version),
        "version": version,
        **payload,
    }


def _measure_options(
    frame, mapping: dict, catalog: list[dict]
) -> tuple[list[dict], list[dict]]:
    measures: list[dict] = [
        {"value": "__count__", "label": "Row count", "format": "number"}
    ]
    if analytics.revenue_series(frame, mapping) is not None:
        measures.append(
            {
                "value": "__revenue__",
                "label": "Total revenue (calculated)"
                if not mapping.get("revenue")
                else f"Revenue · {mapping['revenue']}",
                "format": "currency",
            }
        )
    used = {value["value"] for value in measures}
    for column in catalog:
        name = column["name"]
        if name in used or column["numeric_ratio"] < 0.6 or column["identifier_like"]:
            continue
        measures.append({"value": name, "label": name, "format": "number"})
    dimensions = []
    for column in catalog:
        if column["kind"] in {"text", "boolean", "date"}:
            dimensions.append(
                {"value": column["name"], "label": column["name"], "kind": column["kind"]}
            )
    return measures[:40], dimensions[:60]


@router.post("/{dataset_id}/analytics/query", summary="KPIs, default charts and filter options")
def analytics_query(dataset_id: str, request: AnalyticsRequest) -> dict:
    record = _record(dataset_id)
    frame = _frame(record, request.version)
    mapping = _mapping_dict(request)
    warnings = _validate(frame, request)

    try:
        catalog = analytics.column_catalog(frame)
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
        currency = request.mapping.currency or analytics.detect_currency(
            frame, mapping
        )["code"]
        kpis = analytics.compute_kpis(filtered, mapping, currency)
        charts = analytics.default_charts(filtered, mapping)
        options = analytics.filter_options(frame, mapping, catalog)
        summary = analytics.summary_statistics(frame, mapping)
        measures, dimensions = _measure_options(frame, mapping, catalog)
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Analytics query failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="The analysis could not be calculated. Your data is unchanged — try again.",
        )

    return {
        "dataset": _dataset_info(record, frame, request.version),
        "version": request.version,
        "currency": currency,
        "total_rows": int(frame.shape[0]),
        "filtered_rows": int(filtered.shape[0]),
        "kpis": kpis,
        "charts": charts,
        "filter_options": options,
        "summary": summary,
        "measures": measures,
        "dimensions": dimensions,
        "warnings": warnings,
        "generated_at": analytics.generated_at(),
        "mapping": mapping,
    }


@router.post("/{dataset_id}/analytics/chart", summary="Build one aggregated chart")
def analytics_chart(dataset_id: str, request: ChartRequest) -> dict:
    record = _record(dataset_id)
    frame = _frame(record, request.version)
    mapping = _mapping_dict(request)
    warnings = _validate(frame, request)
    try:
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
        chart = analytics.build_chart(filtered, mapping, request.chart.model_dump())
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Chart build failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="The chart could not be built. Your data is unchanged — try another column.",
        )
    return {
        "version": request.version,
        "filtered_rows": int(filtered.shape[0]),
        "chart": chart,
        "warnings": warnings + chart.get("warnings", []),
        "generated_at": analytics.generated_at(),
    }


@router.post("/{dataset_id}/analytics/table", summary="Filtered and paginated table")
def analytics_table(dataset_id: str, request: TableRequest) -> dict:
    record = _record(dataset_id)
    frame = _frame(record, request.version)
    mapping = _mapping_dict(request)
    warnings = _validate(frame, request)
    try:
        filtered = analytics.apply_filters(frame, request.filters.model_dump())
        page = analytics.table_page(
            filtered,
            page=request.page,
            page_size=request.page_size,
            sort_by=request.sort_by,
            sort_dir=request.sort_dir,
        )
    except analytics.AnalyticsError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except Exception:  # pragma: no cover - defensive
        logger.exception("Filtered table failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="The filtered table could not be built. Your data is unchanged.",
        )
    return {
        "version": request.version,
        "filtered_rows": int(filtered.shape[0]),
        "warnings": warnings,
        "generated_at": analytics.generated_at(),
        **page,
    }
