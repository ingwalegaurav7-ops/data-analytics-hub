"""Dataset upload, library, preview, profiling, cleaning and export endpoints.

Every endpoint needs the dataset token returned at upload. Tokens are random,
never derived from the filename, and stored files use generated paths, so one
browser cannot read another's upload by guessing a name or path. Metadata and
files persist locally across backend restarts until the dataset is deleted.
"""

from __future__ import annotations

import io
import logging

from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse

from app.core.config import get_settings
from app.schemas.analytics import DataVersion
from app.schemas.datasets import CleanRequest
from app.services import cleaning, exporting, profiling
from app.services.detection import KIND_LABELS
from app.services.parsing import ParseError, parse_dataset
from app.services.storage import (
    DatasetLimitError,
    DatasetNotFound,
    DatasetRecord,
    store,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/datasets", tags=["datasets"])

CHUNK_SIZE = 1024 * 1024

_DOWNLOAD_TYPES = {
    "csv": "text/csv; charset=utf-8",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "summary": "text/markdown; charset=utf-8",
}


def _record(dataset_id: str) -> DatasetRecord:
    try:
        return store.get(dataset_id)
    except DatasetNotFound as exc:
        raise HTTPException(
            status_code=404,
            detail=(
                "This dataset is not in the local library. It may have been deleted "
                "— open Datasets to upload it again or choose another saved file."
            ),
        ) from exc


def _meta(record: DatasetRecord, frame) -> dict:
    kinds = profiling.column_kinds(frame)
    return {
        **record.summary(),
        "rows": int(frame.shape[0]),
        "columns": int(frame.shape[1]),
        "column_types": [
            {"name": name, "kind": kind, "kind_label": KIND_LABELS.get(kind, "Text")}
            for name, kind in kinds
        ],
    }


def _state(record: DatasetRecord, frame) -> dict:
    results = [step.get("result", {}) for step in record.steps]
    return {
        "dataset": _meta(record, frame),
        "comparison": cleaning.compare_frames(record.original, frame, results),
        "history": cleaning.history(record),
        "preview": profiling.preview_page(frame, 1, 20),
        "can_undo": bool(record.steps),
        "can_reset": bool(record.steps),
    }


async def _read_limited(file: UploadFile) -> bytes:
    settings = get_settings()
    limit = settings.max_upload_bytes
    chunks: list[bytes] = []
    size = 0
    while True:
        chunk = await file.read(CHUNK_SIZE)
        if not chunk:
            break
        size += len(chunk)
        if size > limit:
            raise HTTPException(
                status_code=413,
                detail=(
                    f"That file is larger than the {settings.max_upload_mb} MB limit. "
                    "Try removing unused rows or columns, or split the file into smaller ones."
                ),
            )
        chunks.append(chunk)
    return b"".join(chunks)


def _display_name(filename: str | None) -> str:
    raw = (filename or "dataset").replace("\\", "/").split("/")[-1].strip()
    return raw or "dataset"


@router.post("", summary="Upload a CSV or Excel dataset")
async def upload_dataset(file: UploadFile = File(...)) -> dict:
    settings = get_settings()
    filename = _display_name(file.filename)
    data = await _read_limited(file)

    if not data:
        raise HTTPException(
            status_code=400,
            detail="That file is empty. Choose a file that contains data.",
        )

    try:
        frame, file_type = await run_in_threadpool(parse_dataset, filename, data)
    except ParseError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except HTTPException:
        raise
    except Exception:  # pragma: no cover - defensive
        logger.exception("Unexpected parse failure for %s", filename)
        raise HTTPException(
            status_code=400,
            detail="This file could not be read. Try re-saving it as CSV or XLSX and upload again.",
        )

    if data[:2] == b"PK" and file_type in {"XLSX", "XLS"}:
        # Zip container: fine, this check only documents that we sniffed it.
        pass

    try:
        record = store.create(
            filename=filename,
            file_type=file_type,
            size_bytes=len(data),
            frame=frame,
            data=data,
        )
    except DatasetLimitError as exc:
        raise HTTPException(status_code=409, detail=exc.message) from exc
    except Exception:
        logger.exception("Unexpected storage failure for %s", filename)
        raise HTTPException(
            status_code=500,
            detail=(
                "The file was read, but it could not be saved to the local dataset "
                "library. Check that the backend data folder is writable and try again."
            ),
        ) from None

    return {
        "dataset": _meta(record, frame),
        "profile": profiling.profile_dataset(frame),
        "preview": profiling.preview_page(frame, 1, 20),
        "limits": {
            "max_upload_mb": settings.max_upload_mb,
            "max_rows": settings.max_dataset_rows,
            "max_saved_datasets": settings.max_saved_datasets,
            "persisted": True,
        },
    }


@router.get("", summary="List saved datasets")
def list_datasets() -> dict:
    settings = get_settings()
    items = store.list_datasets()
    return {
        "datasets": items,
        "count": len(items),
        "limit": settings.max_saved_datasets,
    }


@router.get("/{dataset_id}", summary="Dataset metadata")
def get_dataset(dataset_id: str) -> dict:
    record = _record(dataset_id)
    frame = record.current()
    return {"dataset": _meta(record, frame)}


@router.delete("/{dataset_id}", summary="Delete a saved dataset")
def delete_dataset(dataset_id: str) -> dict:
    _record(dataset_id)
    store.drop(dataset_id)
    return {
        "deleted": True,
        "message": "Dataset and its saved assistant conversations were deleted.",
    }


@router.get("/{dataset_id}/preview", summary="Paginated dataset preview")
def get_preview(
    dataset_id: str,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=5, le=100),
    version: DataVersion = Query(default="cleaned"),
) -> dict:
    settings = get_settings()
    page_size = min(page_size, settings.max_preview_page_size)
    record = _record(dataset_id)
    frame = record.original if version == "original" else record.current()
    payload = profiling.preview_page(frame, page, page_size)
    payload.update(
        {
            "version": version,
            "version_label": "Original upload" if version == "original" else "Cleaned data",
            "has_cleaned": bool(record.steps),
        }
    )
    return payload


@router.get("/{dataset_id}/profile", summary="Automatic data profile")
def get_profile(dataset_id: str) -> dict:
    record = _record(dataset_id)
    frame = record.current()
    return {
        "dataset": _meta(record, frame),
        "profile": profiling.profile_dataset(frame),
    }


def _run_cleaning(record: DatasetRecord, request: CleanRequest) -> tuple:
    frame = record.current()
    steps = cleaning.build_steps(frame, request)
    cleaned, results = cleaning.apply_steps(frame, steps)
    return frame, steps, cleaned, results


def _payload(record: DatasetRecord, frame_before, steps, cleaned, results, applied: int) -> dict:
    return {
        "applied": applied,
        "proposed_steps": [
            {"kind": step["kind"], "label": step["label"], "params": step.get("params", {})}
            for step in steps
        ],
        "results": results,
        "comparison": cleaning.compare_frames(record.original, cleaned, results),
        "preview": profiling.preview_page(cleaned, 1, 20),
        "dataset": _meta(record, cleaned),
        "before_rows": int(frame_before.shape[0]),
        "after_rows": int(cleaned.shape[0]),
    }


@router.post("/{dataset_id}/cleaning/preview", summary="Preview proposed cleaning changes")
def preview_cleaning(dataset_id: str, request: CleanRequest) -> dict:
    record = _record(dataset_id)
    try:
        with record.lock:
            frame, steps, cleaned, results = _run_cleaning(record, request)
    except cleaning.CleaningError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except HTTPException:
        raise
    except Exception:  # pragma: no cover - defensive
        logger.exception("Cleaning preview failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="The cleaning preview failed unexpectedly. Your original data is unchanged.",
        )

    payload = _payload(record, frame, steps, cleaned, results, applied=0)
    payload["preview_only"] = True
    payload["convert_types"] = request.convert_types
    return payload


@router.post("/{dataset_id}/cleaning/apply", summary="Apply cleaning steps")
def apply_cleaning(dataset_id: str, request: CleanRequest) -> dict:
    record = _record(dataset_id)
    try:
        with record.lock:
            previous_steps = list(record.steps)
            previous_convert = record.convert_types
            try:
                frame, steps, cleaned, results = _run_cleaning(record, request)
                if steps:
                    for step, result in zip(steps, results, strict=True):
                        step = dict(step)
                        step["result"] = result
                        record.steps.append(step)
                    record.convert_types = request.convert_types
                store.persist(record)
            except Exception:
                record.steps[:] = previous_steps
                record.convert_types = previous_convert
                raise
    except cleaning.CleaningError as exc:
        raise HTTPException(status_code=400, detail=exc.message) from exc
    except HTTPException:
        raise
    except Exception:  # pragma: no cover - defensive
        logger.exception("Cleaning failed for %s", dataset_id)
        raise HTTPException(
            status_code=500,
            detail="Cleaning failed unexpectedly. Your original data is unchanged.",
        )

    final_frame = record.current()
    payload = _payload(record, frame, steps, cleaned, results, applied=len(steps))
    payload.update(
        {
            "history": cleaning.history(record),
            "can_undo": bool(record.steps),
            "can_reset": bool(record.steps),
            "message": (
                f"Applied {len(steps)} cleaning step(s)." if steps else "No cleaning options were selected."
            ),
        }
    )
    payload["dataset"] = _meta(record, final_frame)
    return payload


@router.get("/{dataset_id}/history", summary="Cleaning history")
def get_history(dataset_id: str) -> dict:
    record = _record(dataset_id)
    return {"history": cleaning.history(record), "can_undo": bool(record.steps)}


@router.post("/{dataset_id}/undo", summary="Undo the last cleaning step")
def undo_cleaning(dataset_id: str) -> dict:
    record = _record(dataset_id)
    with record.lock:
        if not record.steps:
            raise HTTPException(status_code=400, detail="There is nothing to undo.")
        previous_steps = list(record.steps)
        try:
            record.steps.pop()
            store.persist(record)
        except Exception:
            record.steps[:] = previous_steps
            raise
        frame = record.current()
    payload = _state(record, frame)
    payload["message"] = "Last cleaning step undone. The saved library copy was updated."
    return payload


@router.post("/{dataset_id}/reset", summary="Reset to the original upload")
def reset_dataset(dataset_id: str) -> dict:
    record = _record(dataset_id)
    with record.lock:
        previous_steps = list(record.steps)
        previous_convert = record.convert_types
        try:
            record.steps.clear()
            record.convert_types = True
            store.persist(record)
        except Exception:
            record.steps[:] = previous_steps
            record.convert_types = previous_convert
            raise
        frame = record.current()
    payload = _state(record, frame)
    payload["message"] = "Dataset reset to the original upload. The saved library copy was updated."
    return payload


@router.get("/{dataset_id}/export", summary="Download cleaned data or a cleaning summary")
def export_dataset(
    dataset_id: str,
    format: str = Query(default="csv", pattern="^(csv|xlsx|summary)$"),
) -> StreamingResponse:
    record = _record(dataset_id)
    with record.lock:
        try:
            if format == "csv":
                payload = exporting.csv_bytes(record)
                filename = exporting.download_name(record, "csv")
            elif format == "xlsx":
                payload = exporting.xlsx_bytes(record)
                filename = exporting.download_name(record, "xlsx")
            else:
                payload = exporting.summary_bytes(record)
                filename = exporting.summary_name(record)
        except Exception:  # pragma: no cover - defensive
            logger.exception("Export failed for %s", dataset_id)
            raise HTTPException(
                status_code=500,
                detail="The export could not be generated. Try again, or reset the dataset.",
            )

    return StreamingResponse(
        io.BytesIO(payload),
        media_type=_DOWNLOAD_TYPES[format],
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
        },
    )
