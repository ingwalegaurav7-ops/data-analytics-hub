"""Automatic data profiling: quality, types, statistics and issue detection."""

from __future__ import annotations

from collections import Counter, defaultdict

import pandas as pd

from app.services.detection import (
    KIND_LABELS,
    detect_dates,
    detect_kind,
    is_blank,
    non_blank_values,
    parse_numeric,
    to_numeric_series,
)

# How many distinct groups we inspect when hunting for inconsistent labels.
MAX_CATEGORY_GROUPS = 40
INCONSISTENT_GROUP_LIMIT = 5


def column_kinds(frame: pd.DataFrame) -> list[tuple[str, str]]:
    """(name, kind) for each column — used by previews and the dataset header."""
    result: list[tuple[str, str]] = []
    for name in frame.columns:
        kind, _ = detect_kind(frame[name], str(name))
        result.append((str(name), kind))
    return result


def preview_page(frame: pd.DataFrame, page: int, page_size: int) -> dict:
    total_rows = int(frame.shape[0])
    total_pages = max(1, (total_rows + page_size - 1) // page_size)
    page = max(1, min(page, total_pages))
    start = (page - 1) * page_size
    window = frame.iloc[start : start + page_size]

    rows: list[list[str | None]] = []
    for values in window.itertuples(index=False, name=None):
        rows.append([None if is_blank(value) else str(value) for value in values])

    return {
        "page": page,
        "page_size": page_size,
        "total_rows": total_rows,
        "total_pages": total_pages,
        "columns": [
            {"name": str(name), "kind": kind} for name, kind in column_kinds(frame)
        ],
        "rows": rows,
    }


def headline(frame: pd.DataFrame) -> dict:
    """Small summary used in before/after comparisons."""
    total_cells = int(frame.shape[0] * frame.shape[1])
    missing = int(sum(int(frame[c].map(is_blank).sum()) for c in frame.columns))
    return {
        "rows": int(frame.shape[0]),
        "columns": int(frame.shape[1]),
        "cells": total_cells,
        "missing_cells": missing,
        "missing_pct": round(missing / total_cells * 100, 2) if total_cells else 0.0,
        "duplicate_rows": int(frame.duplicated().sum()),
    }


def _numeric_stats(series: pd.Series) -> dict:
    numbers, invalid = to_numeric_series(series)
    valid = numbers.dropna()
    if valid.empty:
        return {
            "count": 0,
            "invalid": invalid,
            "min": None,
            "max": None,
            "mean": None,
            "median": None,
            "std": None,
            "outlier_count": 0,
            "lower_bound": None,
            "upper_bound": None,
            "outlier_examples": [],
        }

    q1 = float(valid.quantile(0.25))
    q3 = float(valid.quantile(0.75))
    iqr = q3 - q1
    lower = q1 - 1.5 * iqr
    upper = q3 + 1.5 * iqr
    outliers = valid[(valid < lower) | (valid > upper)]

    return {
        "count": int(valid.size),
        "invalid": int(invalid.sum()),
        "min": float(valid.min()),
        "max": float(valid.max()),
        "mean": float(valid.mean()),
        "median": float(valid.median()),
        "std": None if pd.isna(valid.std()) else float(valid.std()),
        "q1": q1,
        "q3": q3,
        "outlier_count": int(outliers.size),
        "lower_bound": lower,
        "upper_bound": upper,
        "outlier_examples": [float(v) for v in outliers.head(3).tolist()],
    }


def _category_issues(series: pd.Series) -> dict:
    """Find the same label written in several ways (e.g. North / north / NORTH)."""
    values = non_blank_values(series)
    if not values:
        return {"checked": False, "inconsistent_groups": 0, "groups": []}

    unique_values = set(values)
    if len(unique_values) > MAX_CATEGORY_GROUPS:
        return {"checked": False, "inconsistent_groups": 0, "groups": []}

    groups: dict[str, Counter[str]] = defaultdict(Counter)
    for value in values:
        groups[" ".join(value.split()).casefold()][value] += 1

    inconsistent: list[dict] = []
    for _, variants in groups.items():
        if len(variants) > 1:
            inconsistent.append(
                {
                    "variants": sorted(variants.keys()),
                    "counts": {label: int(count) for label, count in variants.items()},
                    "total": int(sum(variants.values())),
                    "suggested": variants.most_common(1)[0][0],
                }
            )

    inconsistent.sort(key=lambda item: item["total"], reverse=True)
    return {
        "checked": True,
        "inconsistent_groups": len(inconsistent),
        "groups": inconsistent[:INCONSISTENT_GROUP_LIMIT],
    }


def _column_profile(series: pd.Series, name: str) -> dict:
    kind, detail = detect_kind(series, name)
    values = non_blank_values(series)
    missing = int(series.map(is_blank).sum())
    total = int(series.shape[0])
    whitespace = int(
        series.map(lambda v: (not is_blank(v)) and str(v) != str(v).strip()).sum()
    )

    column: dict = {
        "name": name,
        "kind": kind,
        "kind_label": KIND_LABELS.get(kind, "Text"),
        "missing_count": missing,
        "missing_pct": round(missing / total * 100, 2) if total else 0.0,
        "unique_count": len(set(values)),
        "whitespace_issues": whitespace,
        "identifier_like": bool(detail.get("identifier_like")),
        "samples": values[:3],
    }

    if kind == "numeric":
        column["numeric"] = _numeric_stats(series)
    elif kind == "date":
        detection = detect_dates(series)
        column["date"] = {
            "format": detection.format,
            "format_label": detection.label,
            "valid_count": detection.parsed,
            "invalid_count": detection.invalid,
            "invalid_examples": detection.invalid_examples,
            "ambiguous": False,
        }
    elif kind == "text":
        column["categories"] = _category_issues(series)
        if detail.get("date_ambiguous"):
            column["date"] = {
                "format": None,
                "format_label": None,
                "valid_count": 0,
                "invalid_count": 0,
                "invalid_examples": [],
                "ambiguous": True,
                "candidates": detail.get("date_candidates", []),
            }
    elif kind == "boolean":
        column["boolean_values"] = detail.get("unique_values", [])

    return column


def _quality_score(summary: dict, columns: list[dict]) -> tuple[float, str]:
    """A transparent heuristic, not a statistical guarantee."""
    score = 100.0
    score -= min(45.0, summary["missing_pct"] * 1.8)

    row_denominator = max(1, summary["rows"])
    score -= min(20.0, summary["duplicate_rows"] / row_denominator * 100 * 0.6)

    whitespace_columns = sum(1 for c in columns if c["whitespace_issues"] > 0)
    score -= min(10.0, whitespace_columns * 1.5)

    inconsistent_columns = sum(
        1 for c in columns if c.get("categories", {}).get("inconsistent_groups", 0) > 0
    )
    score -= min(10.0, inconsistent_columns * 2.0)

    invalid_dates = sum(c.get("date", {}).get("invalid_count", 0) for c in columns)
    if invalid_dates:
        score -= min(10.0, invalid_dates / row_denominator * 100 * 0.5)

    score = round(max(0.0, min(100.0, score)), 1)
    if score >= 90:
        label = "Excellent"
    elif score >= 75:
        label = "Good"
    elif score >= 60:
        label = "Fair"
    else:
        label = "Needs work"
    return score, label


def profile_dataset(frame: pd.DataFrame) -> dict:
    columns = [_column_profile(frame[name], str(name)) for name in frame.columns]
    summary = headline(frame)
    score, label = _quality_score(summary, columns)

    kind_counts: Counter[str] = Counter(column["kind"] for column in columns)
    issues: list[str] = []
    missing_columns = sum(1 for c in columns if c["missing_count"] > 0)
    if missing_columns:
        issues.append(f"{missing_columns} column(s) contain missing values")
    if summary["duplicate_rows"]:
        issues.append(f"{summary['duplicate_rows']:,} duplicate row(s) found")
    whitespace_columns = [c["name"] for c in columns if c["whitespace_issues"] > 0]
    if whitespace_columns:
        issues.append(f"Extra spaces in {len(whitespace_columns)} column(s)")
    inconsistent = [c["name"] for c in columns if c.get("categories", {}).get("inconsistent_groups", 0)]
    if inconsistent:
        issues.append(f"Inconsistent labels in {len(inconsistent)} column(s)")
    ambiguous_dates = [c["name"] for c in columns if c.get("date", {}).get("ambiguous")]
    if ambiguous_dates:
        issues.append(f"Ambiguous date formats in {len(ambiguous_dates)} column(s)")
    invalid_date_columns = [
        c["name"] for c in columns if c.get("date", {}).get("invalid_count", 0) > 0
    ]
    if invalid_date_columns:
        issues.append(f"Unparseable dates in {len(invalid_date_columns)} column(s)")
    if not issues:
        issues.append("No obvious quality issues found in the sample")

    return {
        "summary": {
            **summary,
            "quality_score": score,
            "quality_label": label,
            "total_columns": int(frame.shape[1]),
            "kind_counts": dict(kind_counts),
            "issues": issues,
        },
        "columns": columns,
    }


def numeric_summary_for_column(series: pd.Series) -> dict:
    return _numeric_stats(series)


def numeric_columns(frame: pd.DataFrame) -> list[str]:
    names: list[str] = []
    for name in frame.columns:
        kind, _ = detect_kind(frame[name], str(name))
        if kind == "numeric":
            names.append(str(name))
    return names


def count_missing(series: pd.Series) -> int:
    return int(series.map(is_blank).sum())


def numeric_values(series: pd.Series) -> list[float]:
    numbers, _ = parse_numeric(non_blank_values(series))
    return numbers
