"""Configurable, reversible data cleaning.

Cleaning never touches the original frame. A request is turned into a list of
small, named steps; the steps are replayed from the original every time the
current data is needed. Undo drops the last step, reset drops them all, and the
history is simply the list of steps that remain.

Ambiguous or risky transforms are skipped with an explanation rather than
guessed: identifier-like columns are never averaged, ambiguous dates are never
reformatted, and no column is dropped unless the user names it.
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from datetime import datetime
from typing import Any

import pandas as pd

from app.services.detection import (
    detect_dates,
    detect_kind,
    format_date_value,
    is_blank,
    looks_like_identifier,
    non_blank_values,
    to_numeric_series,
)
from app.services.profiling import headline

STEP_ORDER = [
    "trim_whitespace",
    "standardize_text",
    "normalize_categories",
    "standardize_dates",
    "missing_numeric",
    "missing_text",
    "outliers",
    "remove_duplicates",
    "drop_columns",
    "rename_columns",
]

STEP_TITLES = {
    "trim_whitespace": "Trim leading and trailing spaces",
    "standardize_text": "Standardize text spacing",
    "normalize_categories": "Unify inconsistent category labels",
    "standardize_dates": "Standardize unambiguous dates to YYYY-MM-DD",
    "missing_numeric": "Handle missing numeric values",
    "missing_text": "Handle missing text values",
    "outliers": "Handle numeric outliers",
    "remove_duplicates": "Remove duplicate rows",
    "drop_columns": "Remove selected columns",
    "rename_columns": "Rename columns",
}


class CleaningError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _fmt_number(value: float) -> str:
    if value == int(value):
        return str(int(value))
    return f"{value:.10g}"


def _is_missing(value: object) -> bool:
    return is_blank(value)


def _column_kind(frame: pd.DataFrame, column: str) -> str:
    kind, _ = detect_kind(frame[column], column)
    return kind


# --- Step construction -----------------------------------------------------


def build_steps(frame: pd.DataFrame, request: Any) -> list[dict]:
    """Validate a cleaning request and turn it into ordered steps."""
    columns = [str(c) for c in frame.columns]
    steps: list[dict] = []

    def require_columns(names: list[str], option: str) -> list[str]:
        unknown = [name for name in names if name not in columns]
        if unknown:
            raise CleaningError(
                f"Unknown column(s) for {option}: {', '.join(unknown)}. "
                "The dataset may have changed — refresh the preview and try again."
            )
        return names

    if request.trim_whitespace:
        steps.append(
            {
                "kind": "trim_whitespace",
                "label": STEP_TITLES["trim_whitespace"],
                "params": {},
            }
        )

    if request.standardize_text:
        steps.append(
            {
                "kind": "standardize_text",
                "label": STEP_TITLES["standardize_text"],
                "params": {},
            }
        )

    if request.normalize_categories:
        steps.append(
            {
                "kind": "normalize_categories",
                "label": STEP_TITLES["normalize_categories"],
                "params": {},
            }
        )

    if request.standardize_dates:
        steps.append(
            {
                "kind": "standardize_dates",
                "label": STEP_TITLES["standardize_dates"],
                "params": {},
            }
        )

    numeric = request.numeric_missing
    if numeric.strategy != "none":
        selected = require_columns(list(numeric.columns), "missing numeric values")
        if selected:
            steps.append(
                {
                    "kind": "missing_numeric",
                    "label": STEP_TITLES["missing_numeric"],
                    "params": {"strategy": numeric.strategy, "columns": selected},
                }
            )

    text = request.text_missing
    if text.strategy != "none":
        selected = require_columns(list(text.columns), "missing text values")
        custom_value = (text.custom_value or "").strip()
        if text.strategy == "custom" and not custom_value:
            raise CleaningError("Enter the value to fill missing text cells with.")
        if text.strategy == "custom" and is_blank(custom_value):
            # Filling with a null marker would read back as missing, so the gap
            # would silently survive. Ask for a real value instead.
            raise CleaningError(
                f"'{custom_value}' is treated as a missing-value marker, so filling "
                "with it would leave the gap in place. Choose a different fill value."
            )
        if selected:
            steps.append(
                {
                    "kind": "missing_text",
                    "label": STEP_TITLES["missing_text"],
                    "params": {
                        "strategy": text.strategy,
                        "columns": selected,
                        "custom_value": custom_value,
                    },
                }
            )

    outliers = request.outliers
    if outliers.strategy != "none":
        selected = require_columns(list(outliers.columns), "outliers")
        if selected:
            steps.append(
                {
                    "kind": "outliers",
                    "label": STEP_TITLES["outliers"],
                    "params": {"strategy": outliers.strategy, "columns": selected},
                }
            )

    if request.remove_duplicates:
        steps.append(
            {
                "kind": "remove_duplicates",
                "label": STEP_TITLES["remove_duplicates"],
                "params": {},
            }
        )

    if request.drop_columns:
        selected = require_columns(list(request.drop_columns), "removing columns")
        if len(set(selected)) >= len(columns):
            raise CleaningError("At least one column must remain in the dataset.")
        steps.append(
            {
                "kind": "drop_columns",
                "label": STEP_TITLES["drop_columns"],
                "params": {"columns": selected},
            }
        )

    if request.rename_columns:
        renames: dict[str, str] = {}
        for pair in request.rename_columns:
            source = pair.source if hasattr(pair, "source") else pair["source"]
            target = (pair.target if hasattr(pair, "target") else pair["target"]).strip()
            if source not in columns:
                raise CleaningError(f"Cannot rename '{source}': that column no longer exists.")
            if not target:
                raise CleaningError(f"Choose a new name for '{source}'.")
            if re.search(r"[,\r\n]", target):
                raise CleaningError(
                    f"'{target}' cannot contain commas or line breaks, which CSV export needs."
                )
            renames[source] = target

        dropped = set(request.drop_columns or [])
        final_names = [renames.get(c, c) for c in columns if c not in dropped]
        duplicates = [name for name, count in Counter(final_names).items() if count > 1]
        if duplicates:
            raise CleaningError(
                "Two columns would end up with the same name: "
                + ", ".join(sorted(duplicates))
                + ". Pick different names."
            )
        steps.append(
            {
                "kind": "rename_columns",
                "label": STEP_TITLES["rename_columns"],
                "params": {"renames": renames},
            }
        )

    return steps


def _step_sort_key(step: dict) -> int:
    try:
        return STEP_ORDER.index(step["kind"])
    except ValueError:
        return len(STEP_ORDER)


# --- Step application ------------------------------------------------------


def _apply_step(frame: pd.DataFrame, step: dict) -> tuple[pd.DataFrame, dict]:
    kind = step["kind"]
    params = step.get("params", {})
    info: dict[str, Any] = {
        "kind": kind,
        "label": step.get("label", STEP_TITLES.get(kind, kind)),
        "rows_before": int(frame.shape[0]),
        "rows_after": int(frame.shape[0]),
        "cells_changed": 0,
        "columns_affected": [],
        "warnings": [],
        "details": [],
    }

    if kind == "trim_whitespace":
        frame, changed, cols = _trim(frame, collapse=False)
        info["cells_changed"] = changed
        info["columns_affected"] = cols
        info["details"].append(f"Trimmed {changed} cell(s) across {len(cols)} column(s)")

    elif kind == "standardize_text":
        frame, changed, cols = _trim(frame, collapse=True)
        info["cells_changed"] = changed
        info["columns_affected"] = cols
        info["details"].append(
            f"Normalized spacing and unicode in {changed} cell(s) across {len(cols)} column(s)"
        )

    elif kind == "normalize_categories":
        frame, changed, cols, mappings = _normalize_categories(frame)
        info["cells_changed"] = changed
        info["columns_affected"] = cols
        info["details"] = mappings[:6]
        if not changed:
            info["details"].append("No inconsistent labels were found")

    elif kind == "standardize_dates":
        frame, changed, cols, skipped = _standardize_dates(frame)
        info["cells_changed"] = changed
        info["columns_affected"] = cols
        info["details"] = [
            f"Rewrote {changed} value(s) in {len(cols)} column(s) as YYYY-MM-DD"
        ]
        for name, reason in skipped:
            info["warnings"].append(f"'{name}' left unchanged: {reason}")

    elif kind == "missing_numeric":
        frame, changed, cols, dropped, warnings = _fill_missing_numeric(
            frame, params["columns"], params["strategy"]
        )
        info["cells_changed"] = changed
        info["rows_after"] = int(frame.shape[0])
        info["columns_affected"] = cols
        info["warnings"] = warnings
        info["details"].append(
            f"Filled {changed} missing value(s) using {params['strategy']}"
        )
        if dropped:
            info["details"].append(f"Removed {dropped} row(s) with missing values")

    elif kind == "missing_text":
        frame, changed, cols, dropped, warnings = _fill_missing_text(
            frame, params["columns"], params["strategy"], params.get("custom_value")
        )
        info["cells_changed"] = changed
        info["rows_after"] = int(frame.shape[0])
        info["columns_affected"] = cols
        info["warnings"] = warnings
        info["details"].append(
            f"Filled {changed} missing value(s) using {params['strategy']}"
        )
        if dropped:
            info["details"].append(f"Removed {dropped} row(s) with missing values")

    elif kind == "outliers":
        frame, changed, cols, dropped, warnings, added = _handle_outliers(
            frame, params["columns"], params["strategy"]
        )
        info["cells_changed"] = changed
        info["rows_after"] = int(frame.shape[0])
        info["columns_affected"] = cols + added
        info["warnings"] = warnings
        info["details"].append(
            f"{params['strategy']} applied to {changed} outlier value(s)"
        )
        if dropped:
            info["details"].append(f"Removed {dropped} row(s) containing outliers")
        if added:
            info["details"].append("Added flag column(s): " + ", ".join(added))

    elif kind == "remove_duplicates":
        before = int(frame.shape[0])
        frame = frame.drop_duplicates(keep="first").reset_index(drop=True)
        removed = before - int(frame.shape[0])
        info["rows_after"] = int(frame.shape[0])
        info["details"].append(f"Removed {removed} duplicate row(s)")
        if not removed:
            info["details"].append("No duplicate rows were present at this point")

    elif kind == "drop_columns":
        selected = [c for c in params["columns"] if c in frame.columns]
        frame = frame.drop(columns=selected)
        info["columns_affected"] = selected
        info["details"].append(f"Removed {len(selected)} column(s): " + ", ".join(selected))
        info["warnings"].append("Removed columns cannot be restored except with Undo or Reset.")

    elif kind == "rename_columns":
        renames = {k: v for k, v in params["renames"].items() if k in frame.columns}
        frame = frame.rename(columns=renames)
        info["columns_affected"] = list(renames.keys())
        info["details"] = [f"'{old}' → '{new}'" for old, new in renames.items()]

    else:  # pragma: no cover - guarded by build_steps
        raise CleaningError(f"Unsupported cleaning step '{kind}'.")

    return frame, info


def _trim(frame: pd.DataFrame, *, collapse: bool) -> tuple[pd.DataFrame, int, list[str]]:
    changed = 0
    columns: list[str] = []
    for column in frame.columns:
        kind = _column_kind(frame, str(column))
        if kind not in {"text", "boolean", "empty"}:
            continue
        original = frame[column]

        def clean(value: object) -> object:
            if is_blank(value):
                return value
            text = str(value)
            if collapse:
                text = unicodedata.normalize("NFKC", text)
                text = re.sub(r"\s+", " ", text).strip()
            else:
                text = text.strip()
            return text

        cleaned = original.map(clean)
        diff = int((cleaned != original).sum())
        if diff:
            frame[column] = cleaned
            changed += diff
            columns.append(str(column))
    return frame, changed, columns


def _normalize_categories(
    frame: pd.DataFrame,
) -> tuple[pd.DataFrame, int, list[str], list[str]]:
    changed = 0
    columns: list[str] = []
    mappings: list[str] = []

    for column in frame.columns:
        if _column_kind(frame, str(column)) != "text":
            continue
        values = non_blank_values(frame[column])
        unique = set(values)
        if not unique or len(unique) > 40:
            continue

        groups: dict[str, Counter[str]] = {}
        for value in values:
            key = " ".join(value.split()).casefold()
            groups.setdefault(key, Counter())[value] += 1

        replacements: dict[str, str] = {}
        for counter in groups.values():
            if len(counter) <= 1:
                continue
            winner = sorted(counter.items(), key=lambda item: (-item[1], item[0]))[0][0]
            for variant in counter:
                if variant != winner:
                    replacements[variant] = winner
            mappings.append(
                f"'{column}': "
                + ", ".join(f"{variant} → {winner}" for variant in sorted(counter) if variant != winner)
            )

        if not replacements:
            continue

        series = frame[column]
        new_series = series.map(
            lambda v: replacements.get(str(v), v) if not is_blank(v) else v
        )
        diff = int((new_series != series).sum())
        if diff:
            frame[column] = new_series
            changed += diff
            columns.append(str(column))

    return frame, changed, columns, mappings


def _standardize_dates(
    frame: pd.DataFrame,
) -> tuple[pd.DataFrame, int, list[str], list[tuple[str, str]]]:
    changed = 0
    columns: list[str] = []
    skipped: list[tuple[str, str]] = []

    for column in frame.columns:
        kind, detail = detect_kind(frame[column], str(column))
        if kind == "date":
            detection = detect_dates(frame[column])
            if not detection.ok or not detection.format:
                continue
            series = frame[column]
            fmt = detection.format
            rewritten = series.map(
                lambda v: v if is_blank(v) else (format_date_value(str(v), fmt) or v)
            )
            diff = int((rewritten != series).sum())
            if diff:
                frame[column] = rewritten
                changed += diff
                columns.append(str(column))
            if detection.invalid:
                skipped.append(
                    (
                        str(column),
                        f"{detection.invalid} value(s) do not match {detection.label} "
                        "and were left as they are",
                    )
                )
        elif detail.get("date_ambiguous"):
            candidates = " or ".join(detail.get("date_candidates", []))
            skipped.append(
                (
                    str(column),
                    f"the format is ambiguous ({candidates}); converting it could swap days and months",
                )
            )

    return frame, changed, columns, skipped


def _fill_missing_numeric(
    frame: pd.DataFrame, columns: list[str], strategy: str
) -> tuple[pd.DataFrame, int, list[str], int, list[str]]:
    changed = 0
    touched: list[str] = []
    warnings: list[str] = []
    drop_mask = pd.Series(False, index=frame.index)
    dropped = 0

    for column in columns:
        if column not in frame.columns:
            continue
        kind, detail = detect_kind(frame[column], column)
        if kind != "numeric":
            warnings.append(
                f"'{column}' skipped: it does not look like a numeric column"
            )
            continue
        if detail.get("identifier_like") or looks_like_identifier(frame[column], column):
            warnings.append(
                f"'{column}' skipped: it looks like an identifier, code or phone number, "
                "so averaging it would be misleading"
            )
            continue

        missing_mask = frame[column].map(is_blank)
        if not missing_mask.any():
            continue

        if strategy == "drop_rows":
            drop_mask = drop_mask | missing_mask
            continue

        numbers, _ = to_numeric_series(frame[column])
        valid = numbers.dropna()
        if valid.empty:
            warnings.append(f"'{column}' skipped: there are no numeric values to learn from")
            continue

        if strategy == "mean":
            fill = _fmt_number(float(valid.mean()))
        elif strategy == "median":
            fill = _fmt_number(float(valid.median()))
        elif strategy == "zero":
            fill = "0"
        else:
            raise CleaningError(f"Unsupported numeric strategy '{strategy}'.")

        frame[column] = frame[column].map(lambda v: fill if is_blank(v) else v)
        count = int(missing_mask.sum())
        if count:
            changed += count
            touched.append(column)
            if strategy == "zero":
                warnings.append(
                    f"'{column}' filled with 0 — zero is a real value, so check that this is not "
                    "mistaken for a measurement"
                )

    if strategy == "drop_rows":
        dropped = int(drop_mask.sum())
        if dropped:
            frame = frame[~drop_mask].reset_index(drop=True)

    return frame, changed, touched, dropped, warnings


def _fill_missing_text(
    frame: pd.DataFrame, columns: list[str], strategy: str, custom: str | None
) -> tuple[pd.DataFrame, int, list[str], int, list[str]]:
    changed = 0
    touched: list[str] = []
    warnings: list[str] = []
    drop_mask = pd.Series(False, index=frame.index)
    dropped = 0

    for column in columns:
        if column not in frame.columns:
            continue
        kind = _column_kind(frame, column)
        if kind in {"numeric", "date"}:
            warnings.append(
                f"'{column}' skipped: it looks like a {kind} column, not text"
            )
            continue

        missing_mask = frame[column].map(is_blank)
        if not missing_mask.any():
            continue

        if strategy == "drop_rows":
            drop_mask = drop_mask | missing_mask
            continue

        if strategy == "mode":
            values = non_blank_values(frame[column])
            if not values:
                warnings.append(f"'{column}' skipped: there is no value to use as the mode")
                continue
            fill = Counter(values).most_common(1)[0][0]
        elif strategy == "custom":
            fill = custom or ""
        else:
            raise CleaningError(f"Unsupported text strategy '{strategy}'.")

        frame[column] = frame[column].map(lambda v: fill if is_blank(v) else v)
        count = int(missing_mask.sum())
        if count:
            changed += count
            touched.append(column)

    if strategy == "drop_rows":
        dropped = int(drop_mask.sum())
        if dropped:
            frame = frame[~drop_mask].reset_index(drop=True)

    return frame, changed, touched, dropped, warnings


def _handle_outliers(
    frame: pd.DataFrame, columns: list[str], strategy: str
) -> tuple[pd.DataFrame, int, list[str], int, list[str], list[str]]:
    changed = 0
    touched: list[str] = []
    added: list[str] = []
    warnings: list[str] = []
    drop_mask = pd.Series(False, index=frame.index)
    dropped = 0

    for column in columns:
        if column not in frame.columns:
            continue
        kind, detail = detect_kind(frame[column], column)
        if kind != "numeric":
            warnings.append(f"'{column}' skipped: outliers need a numeric column")
            continue
        if detail.get("identifier_like"):
            warnings.append(
                f"'{column}' skipped: it looks like an identifier or code, not a measurement"
            )
            continue

        numbers, _ = to_numeric_series(frame[column])
        valid = numbers.dropna()
        if valid.size < 4:
            warnings.append(f"'{column}' skipped: too few values to judge outliers")
            continue

        q1 = float(valid.quantile(0.25))
        q3 = float(valid.quantile(0.75))
        iqr = q3 - q1
        if iqr == 0:
            warnings.append(f"'{column}' skipped: all values are effectively identical")
            continue
        lower = q1 - 1.5 * iqr
        upper = q3 + 1.5 * iqr
        outlier_mask = numbers.notna() & ((numbers < lower) | (numbers > upper))
        count = int(outlier_mask.sum())
        if not count:
            continue

        if strategy == "cap":
            def cap(value: object, index: int) -> object:
                if is_blank(value):
                    return value
                number = numbers.loc[index]
                if pd.isna(number):
                    return value
                if number < lower:
                    return _fmt_number(lower)
                if number > upper:
                    return _fmt_number(upper)
                return value

            frame[column] = frame[column].map(lambda v: v)
            frame[column] = [
                cap(value, index) for index, value in zip(frame.index, frame[column])
            ]
            changed += count
            touched.append(column)
        elif strategy == "remove":
            drop_mask = drop_mask | outlier_mask
        elif strategy == "flag":
            flag_name = f"{column} outlier"
            while flag_name in frame.columns:
                flag_name += " (flag)"
            frame[flag_name] = [
                "yes" if bool(outlier_mask.loc[index]) else "no" for index in frame.index
            ]
            added.append(flag_name)
            changed += count
        else:
            raise CleaningError(f"Unsupported outlier strategy '{strategy}'.")

    if strategy == "remove":
        dropped = int(drop_mask.sum())
        if dropped:
            frame = frame[~drop_mask].reset_index(drop=True)

    return frame, changed, touched, dropped, warnings, added


# --- Replay, compare, history ---------------------------------------------


def apply_steps(frame: pd.DataFrame, steps: list[dict]) -> tuple[pd.DataFrame, list[dict]]:
    working = frame.copy(deep=True)
    results: list[dict] = []
    for step in sorted(steps, key=_step_sort_key):
        working, info = _apply_step(working, {k: v for k, v in step.items() if k != "result"})
        results.append(info)
    return working, results


def replay(original: pd.DataFrame, steps: list[dict]) -> tuple[pd.DataFrame, list[dict]]:
    return apply_steps(original, steps)


def _kind_map(frame: pd.DataFrame) -> dict[str, str]:
    return {str(name): _column_kind(frame, str(name)) for name in frame.columns}


def compare_frames(original: pd.DataFrame, cleaned: pd.DataFrame, results: list[dict]) -> dict:
    before = headline(original)
    after = headline(cleaned)
    before_kinds = _kind_map(original)
    after_kinds = _kind_map(cleaned)

    type_changes = [
        {"column": name, "from": after_kinds.get(name), "to": kind}
        for name, kind in before_kinds.items()
        if name in after_kinds and after_kinds[name] != kind
    ]

    renamed: list[dict] = []
    for index, old_name in enumerate(original.columns):
        if old_name in cleaned.columns:
            continue
        if index < len(cleaned.columns):
            new_name = str(cleaned.columns[index])
            if new_name not in before_kinds:
                renamed.append({"from": str(old_name), "to": new_name})

    return {
        "before": before,
        "after": after,
        "rows_removed": before["rows"] - after["rows"],
        "missing_before": before["missing_cells"],
        "missing_after": after["missing_cells"],
        "missing_removed": before["missing_cells"] - after["missing_cells"],
        "duplicates_removed": before["duplicate_rows"] - after["duplicate_rows"],
        "columns_before": before["columns"],
        "columns_after": after["columns"],
        "type_changes": type_changes,
        "renamed_columns": renamed,
        "steps": results,
        "panel_warnings": [
            "Row and cell counts describe this dataset only. Nothing is written back to your computer until you download it.",
        ],
    }


def history(record: Any) -> list[dict]:
    entries: list[dict] = []
    for index, step in enumerate(record.steps):
        result = step.get("result", {})
        entries.append(
            {
                "index": index + 1,
                "kind": step["kind"],
                "label": step.get("label", STEP_TITLES.get(step["kind"], step["kind"])),
                "details": result.get("details", []),
                "warnings": result.get("warnings", []),
                "rows_after": result.get("rows_after"),
                "cells_changed": result.get("cells_changed", 0),
            }
        )
    return entries


def summary_markdown(record: Any) -> str:
    original = record.original
    cleaned = record.current()
    before = headline(original)
    after = headline(cleaned)
    lines = [
        f"# Cleaning summary — {record.filename}",
        "",
        f"Generated by Data Analytics Hub on {datetime.now().strftime('%d %b %Y, %H:%M')}.",
        "The original upload was not modified.",
        "",
        "## Result",
        "",
        "| Metric | Before | After |",
        "| --- | --- | --- |",
        f"| Rows | {before['rows']:,} | {after['rows']:,} |",
        f"| Columns | {before['columns']} | {after['columns']} |",
        f"| Missing cells | {before['missing_cells']:,} | {after['missing_cells']:,} |",
        f"| Duplicate rows | {before['duplicate_rows']:,} | {after['duplicate_rows']:,} |",
        "",
        "## Cleaning steps applied",
        "",
    ]

    if not record.steps:
        lines.append("No cleaning steps were applied; the downloaded file matches the upload.")
    else:
        for index, step in enumerate(record.steps, start=1):
            result = step.get("result", {})
            lines.append(f"{index}. **{step.get('label', step['kind'])}**")
            for detail in result.get("details", []):
                lines.append(f"   - {detail}")
            for warning in result.get("warnings", []):
                lines.append(f"   - Note: {warning}")

    if record.convert_types:
        lines += [
            "",
            "## Export format",
            "",
            "Numeric columns that were detected with confidence are written as numbers. "
            "Identifier-like columns are written as text so leading zeros survive.",
        ]
    else:
        lines += ["", "## Export format", "", "All columns were exported as text."]

    return "\n".join(lines) + "\n"


def exported_frame(record: Any) -> pd.DataFrame:
    """The current data, optionally typed for CSV/Excel output."""
    frame = record.current()
    if not record.convert_types:
        return frame.astype(str)

    result = frame.copy(deep=True)
    for column in list(result.columns):
        kind, detail = detect_kind(result[column], str(column))
        if kind != "numeric" or detail.get("identifier_like"):
            continue
        numbers, invalid = to_numeric_series(result[column])
        if int(invalid.sum()) == 0:
            result[column] = numbers
    return result
