"""Deterministic natural-language analysis for the Stage 4.1 AI Data Analyst.

The user's question is matched against a fixed, allowlisted set of analysis
intents. The matched intent runs pandas over the selected dataset version and
the active Stage 3 filters. No SQL, expression or Python from the question is
ever executed, and no number is produced by an LLM.

Rules enforced here:
* A column must exist in the selected frame before it is used.
* A measure must be mapped and actually numeric; revenue is never invented.
* Missing, blank and non-numeric cells are excluded from totals.
* Results are bounded (table rows, chart points, text length).
* Unsupported questions say so plainly instead of guessing.
"""

from __future__ import annotations

import math
import re
import threading
import time
from collections import deque
from typing import Any

import pandas as pd

from app.core.config import get_settings
from app.services import analytics

MAX_TABLE_ROWS = 12
MAX_CHART_POINTS = 12
MAX_GROUP_VALUES = 250

_STOPWORDS = {
    "a",
    "an",
    "the",
    "my",
    "our",
    "this",
    "that",
    "these",
    "those",
    "in",
    "for",
    "by",
    "across",
    "from",
    "during",
    "of",
    "on",
    "and",
    "is",
    "are",
    "was",
    "were",
    "do",
    "does",
    "did",
    "please",
    "show",
    "tell",
    "me",
}

_ROLE_ALIASES: list[tuple[str, tuple[str, ...]]] = [
    ("revenue", ("revenue", "sales", "turnover", "income", "gmv", "billed")),
    ("price", ("price", "unit price", "rate", "mrp", "selling price")),
    ("quantity", ("quantity", "qty", "units", "unit", "pieces", "volume")),
    ("cost", ("cost", "cogs", "expense", "purchase price")),
    ("profit", ("profit", "margin")),
    ("discount", ("discount",)),
]

_DIMENSION_WORDS: list[tuple[str, str]] = [
    ("city", "location"),
    ("region", "location"),
    ("state", "location"),
    ("country", "location"),
    ("store", "location"),
    ("branch", "location"),
    ("location", "location"),
    ("territory", "location"),
    ("product", "product"),
    ("item", "product"),
    ("sku", "product"),
    ("category", "category"),
    ("segment", "category"),
    ("department", "category"),
    ("brand", "category"),
    ("group", "category"),
]

_AGGREGATIONS: list[tuple[str, tuple[str, ...]]] = [
    ("avg", ("average", "avg", "mean")),
    ("max", ("maximum", "max", "highest", "largest", "biggest")),
    ("min", ("minimum", "min", "lowest", "smallest")),
    ("sum", ("total", "sum", "combined")),
    ("count", ("how many", "count", "number of")),
]

_rate_buckets: dict[str, deque[float]] = {}
_rate_lock = threading.Lock()

CURRENCY_SYMBOLS = {
    "INR": "₹",
    "USD": "$",
    "EUR": "€",
    "GBP": "£",
    "AED": "AED ",
    "JPY": "¥",
    "CNY": "¥",
}


class AssistantError(Exception):
    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


# --- Rate limiting ---------------------------------------------------------


def check_rate_limit(dataset_id: str) -> None:
    """Bound questions per dataset so one tab cannot saturate the backend."""

    limit = max(1, get_settings().assistant_questions_per_minute)
    now = time.time()
    with _rate_lock:
        bucket = _rate_buckets.setdefault(dataset_id, deque())
        while bucket and now - bucket[0] > 60:
            bucket.popleft()
        if len(bucket) >= limit:
            raise AssistantError(
                "You have asked a lot of questions in the last minute. Wait a moment, "
                "then ask again.",
                status_code=429,
            )
        bucket.append(now)


# --- Text helpers ----------------------------------------------------------


def _norm(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


def _has(q: str, *phrases: str) -> bool:
    padded = f" {q} "
    return any(f" {phrase} " in padded for phrase in phrases)


def _pretty(name: str) -> str:
    return re.sub(r"[_-]+", " ", str(name)).strip()


def _title(name: str) -> str:
    return _pretty(name).title()


def _indian_group(integer: str) -> str:
    if len(integer) <= 3:
        return integer
    head, tail = integer[:-3], integer[-3:]
    parts: list[str] = []
    while len(head) > 2:
        parts.insert(0, head[-2:])
        head = head[:-2]
    if head:
        parts.insert(0, head)
    return ",".join(parts + [tail])


def _trim(value: float) -> str:
    if abs(value - round(value)) < 1e-9:
        return str(int(round(value)))
    return f"{value:.2f}".rstrip("0").rstrip(".")


def _format_value(value: float | int | str | None, kind: str, currency: str | None) -> str:
    if value is None:
        return "—"
    if kind == "text":
        return str(value)
    try:
        number = float(value)
    except (TypeError, ValueError):
        return str(value)
    if not math.isfinite(number):
        return "—"
    if kind == "percent":
        return f"{number:.1f}%"
    sign = "-" if number < 0 else ""
    number = abs(number)
    text = _trim(number)
    whole, _, fraction = text.partition(".")
    if currency:
        symbol = CURRENCY_SYMBOLS.get(currency, f"{currency} ")
        if currency == "INR":
            grouped = _indian_group(whole)
        else:
            grouped = f"{int(whole):,}" if whole else "0"
        return f"{sign}{symbol}{grouped}{'.' + fraction if fraction else ''}"
    grouped = f"{int(whole):,}" if whole else "0"
    return f"{sign}{grouped}{'.' + fraction if fraction else ''}"


def _percent(part: float, total: float) -> float:
    if not total or not math.isfinite(total):
        return 0.0
    return round(part / total * 100, 1)


def _safe_round(value: float | None, digits: int = 2) -> float | None:
    if value is None or not math.isfinite(float(value)):
        return None
    return round(float(value), digits)


# --- Column understanding --------------------------------------------------


def _numeric_ratio(series: pd.Series) -> float:
    sample = series.dropna().head(400)
    if sample.empty:
        return 0.0
    return float(analytics.coerce_numeric(sample).notna().mean())


def _date_ratio(series: pd.Series) -> float:
    sample = series.dropna().head(200)
    if sample.empty:
        return 0.0
    parsed = pd.to_datetime(sample, format="mixed", errors="coerce")
    return float(parsed.notna().mean())


def _mentioned_column(q: str, frame: pd.DataFrame, *, dimensions_only: bool) -> str | None:
    matches: list[tuple[int, str]] = []
    for name in frame.columns:
        normalized = _norm(str(name))
        if len(normalized) < 3:
            continue
        if not _has(q, normalized):
            continue
        series = frame[name]
        if dimensions_only and _numeric_ratio(series) >= 0.9:
            continue
        matches.append((len(normalized), str(name)))
    matches.sort(reverse=True)
    return matches[0][1] if matches else None


def _find_column(frame: pd.DataFrame, words: tuple[str, ...]) -> str | None:
    for word in words:
        for name in frame.columns:
            if word in _norm(str(name)) and _numeric_ratio(frame[name]) < 0.9:
                return str(name)
    return None


def _dimension(q: str, frame: pd.DataFrame, mapping: dict[str, Any]) -> tuple[str | None, str | None]:
    """Resolve the grouping column a question is about."""

    explicit = _mentioned_column(q, frame, dimensions_only=True)
    if explicit:
        return explicit, "mentioned"

    for word, role in _DIMENSION_WORDS:
        if not _has(q, word):
            continue
        if word not in {"product", "category", "group"}:
            specific = _find_column(frame, (word,))
            if specific:
                return specific, "keyword"
        mapped = mapping.get(role)
        if mapped in frame.columns:
            return str(mapped), "mapping"

    fallback = mapping.get("category") or mapping.get("product") or mapping.get("location")
    if fallback in frame.columns:
        return str(fallback), "fallback"
    for name in frame.columns:
        if _numeric_ratio(frame[name]) < 0.9 and 1 < frame[name].nunique() <= MAX_GROUP_VALUES:
            return str(name), "fallback"
    return None, None


def _order_count(frame: pd.DataFrame, mapping: dict[str, Any]) -> int | None:
    column = mapping.get("order_id")
    if column in frame.columns:
        values = analytics._text(frame[column])
        return int(values.loc[values != ""].nunique())
    if mapping.get("rows_are_orders"):
        return int(frame.shape[0])
    return None


def _revenue(frame: pd.DataFrame, mapping: dict[str, Any], currency: str | None) -> tuple[pd.Series, str, str] | None:
    series = analytics.revenue_series(frame, mapping)
    if series is None:
        return None
    if mapping.get("revenue"):
        label = "revenue"
        calculation = (
            f"Sum of the mapped revenue column '{mapping['revenue']}', excluding missing "
            "and non-numeric cells."
        )
        return series, "currency", label + "|" + calculation
    label = "revenue"
    calculation = (
        f"Price column '{mapping.get('price')}' × quantity column "
        f"'{mapping.get('quantity')}', summed across rows. Missing or non-numeric cells "
        "are excluded."
    )
    return series, "currency", label + "|" + calculation


def _measure(
    q: str, frame: pd.DataFrame, mapping: dict[str, Any], currency: str | None
) -> tuple[pd.Series, str, str, str]:
    """Choose the most honest measure for ranking/trend questions."""

    if _has(q, "profit", "margin"):
        profit = analytics.profit_series(frame, mapping)
        if profit is not None:
            label = f"profit ({_pretty(mapping['profit'])})" if mapping.get("profit") else "profit (revenue − cost)"
            return profit, "currency", label, "Sum of the mapped profit measure, excluding missing cells."

    if _has(q, "quantity", "units", "pieces", "volume") and mapping.get("quantity") in frame.columns:
        column = mapping["quantity"]
        return (
            analytics.coerce_numeric(frame[column]),
            "number",
            f"units sold ({_pretty(column)})",
            f"Sum of '{column}', excluding missing and non-numeric cells.",
        )

    revenue = _revenue(frame, mapping, currency)
    if revenue is not None:
        series, kind, note = revenue
        label, calculation = note.split("|", 1)
        return series, kind, label, calculation

    quantity = mapping.get("quantity")
    if quantity in frame.columns:
        return (
            analytics.coerce_numeric(frame[quantity]),
            "number",
            f"units sold ({_pretty(quantity)})",
            f"Sum of '{quantity}', excluding missing and non-numeric cells.",
        )

    return (
        pd.Series(1.0, index=frame.index),
        "number",
        "row count",
        "Count of rows after the active filters. No revenue or quantity measure is mapped.",
    )


def _group_totals(
    frame: pd.DataFrame, column: str, measure: pd.Series
) -> pd.Series:
    work = pd.DataFrame(
        {
            "group": analytics._text(frame[column]),
            "value": pd.Series(measure, index=frame.index),
        }
    )
    work = work.loc[(work["group"] != "") & work["value"].notna()]
    if work.empty:
        return pd.Series(dtype=float)
    totals = work.groupby("group")["value"].sum()
    return totals.sort_values(ascending=False)


# --- Response helpers ------------------------------------------------------


def _table(
    title: str,
    columns: list[str],
    rows: list[list[Any]],
    *,
    note: str | None = None,
) -> dict[str, Any]:
    return {
        "title": title,
        "columns": columns,
        "rows": rows[:MAX_TABLE_ROWS],
        "note": note,
    }


def _chart(
    *,
    title: str,
    chart_type: str,
    kind: str,
    x_label: str,
    y_label: str,
    points: list[dict[str, Any]],
    total: float,
    truncated: bool = False,
) -> dict[str, Any]:
    return {
        "id": "assistant-answer",
        "title": title,
        "type": chart_type,
        "format": kind,
        "x_label": x_label,
        "y_label": y_label,
        "points": points[:MAX_CHART_POINTS],
        "total": float(total),
        "truncated": truncated,
    }


def _followups(frame: pd.DataFrame, mapping: dict[str, Any]) -> list[str]:
    suggestions: list[str] = []
    if analytics.revenue_series(frame, mapping) is not None:
        suggestions.append("What is my total revenue?")
        if mapping.get("product") in frame.columns:
            suggestions.append("Which product has the highest sales?")
        if mapping.get("category") in frame.columns:
            suggestions.append("Compare sales across categories.")
        if mapping.get("date") in frame.columns:
            suggestions.append("Show monthly sales trends.")
        if mapping.get("location") in frame.columns:
            suggestions.append("Which city generates the most revenue?")
    else:
        numeric = [
            name
            for name in frame.columns
            if _numeric_ratio(frame[name]) >= 0.9 and not analytics.looks_like_identifier(frame[name], str(name))
        ]
        if numeric:
            suggestions.append(f"What is the average {_pretty(numeric[0])}?")
        suggestions.append("Summarize this dataset.")
    if _order_count(frame, mapping) is not None:
        suggestions.append("What is the average order value?")
    suggestions.append("Are there any unusual sales patterns?")
    return suggestions[:4]


def _data_source(
    dataset: dict[str, Any],
    *,
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    currency: str | None,
) -> dict[str, Any]:
    return {
        "dataset_id": dataset.get("id"),
        "filename": dataset.get("filename"),
        "version": dataset.get("version"),
        "version_label": dataset.get("version_label"),
        "rows_analysed": filtered_rows,
        "total_rows": total_rows,
        "filters": filters,
        "currency": currency,
        "generated_at": analytics.generated_at(),
    }


def _base_answer(
    *,
    question: str,
    intent: str,
    title: str,
    answer: str,
    calculation: str,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    currency: str | None,
    followed: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "supported": True,
        "intent": intent,
        "question": question,
        "title": title,
        "answer": answer,
        "calculation": calculation,
        "facts": [],
        "table": None,
        "chart": None,
        "warnings": [],
        "followups": followed or [],
        "mode": "deterministic",
        "ai_explanation": None,
        "data_source": _data_source(
            dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
        ),
    }


_REFUSAL_TITLES = {
    "missing_column": "That column isn't in this dataset",
    "unsupported_calculation": "I can't calculate that from this dataset",
    "prediction_request": "Predictions aren't available yet",
    "advice_request": "I only report calculated facts",
    "missing_date_column": "No usable date column",
    "ambiguous_mapping": "That request could mean more than one column",
    "missing_dataset": "Dataset not available",
}


def _columns_note(frame: pd.DataFrame) -> str:
    names = [str(name) for name in frame.columns]
    shown = names[:60]
    suffix = f" (and {len(names) - len(shown)} more)" if len(names) > len(shown) else ""
    return "Available columns: " + ", ".join(shown) + suffix + "."


def _unsupported(
    question: str,
    reason: str,
    *,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    currency: str | None,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    kind: str = "unsupported_calculation",
) -> dict[str, Any]:
    dimensions = [
        _title(name)
        for name in (
            mapping.get("product"),
            mapping.get("category"),
            mapping.get("location"),
        )
        if name in frame.columns
    ]
    numeric = [
        _title(str(name))
        for name in frame.columns
        if _numeric_ratio(frame[name]) >= 0.9
        and not analytics.looks_like_identifier(frame[name], str(name))
    ][:6]
    capabilities = [
        "Totals and averages for revenue, quantity, cost or any numeric column",
        "Rankings such as highest product, best category or city revenue",
        "Monthly, weekly or daily trends when a date column is mapped",
        "Order counts and average order value when an order ID is mapped",
        "Unusual-value checks using a robust IQR rule",
        "A plain-English summary of the dataset",
    ]
    detail = reason
    if dimensions:
        detail += f" Group columns available here: {', '.join(dimensions)}."
    if numeric:
        detail += f" Numeric columns available here: {', '.join(numeric)}."
    if kind in {"missing_column", "ambiguous_mapping", "missing_date_column"}:
        detail += " " + _columns_note(frame)

    if kind == "prediction_request":
        answer = (
            f"{reason} Forecasting is planned for Stage 4.3. For now I only report "
            "calculated facts from the rows you uploaded; nothing is projected."
        )
    elif kind == "advice_request":
        answer = (
            f"{reason} I don't recommend actions or offer opinions. I can calculate totals, "
            "averages, rankings, trends, order counts, unusual values and dataset summaries "
            "from the selected data."
        )
    elif kind == "missing_column":
        answer = (
            f"{reason} I won't substitute a different column. The columns available in this "
            f"dataset version are: {', '.join(str(name) for name in frame.columns[:60])}."
        )
    elif kind == "missing_date_column":
        answer = (
            f"{reason} This dataset version has these columns: "
            f"{', '.join(str(name) for name in frame.columns[:60])}. Nothing was guessed."
        )
    elif kind == "ambiguous_mapping":
        answer = (
            f"{reason} Name the exact column you mean or choose it in the mapping panel. "
            f"Available columns: {', '.join(str(name) for name in frame.columns[:60])}."
        )
    else:
        answer = (
            f"{reason} I can still calculate totals, averages, rankings, trends, order "
            "counts, unusual values and dataset summaries from the selected data."
        )

    return {
        "supported": False,
        "intent": "unsupported",
        "error_kind": kind,
        "question": question,
        "title": _REFUSAL_TITLES.get(kind, "I can't answer that from this dataset"),
        "answer": answer,
        "calculation": "No calculation was run, so no values were produced.",
        "facts": [],
        "table": None,
        "chart": None,
        "warnings": [detail],
        "capabilities": capabilities,
        "followups": _followups(frame, mapping),
        "mode": "deterministic",
        "ai_explanation": None,
        "data_source": _data_source(
            dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
        ),
    }


# --- Intents ---------------------------------------------------------------


def _ranking(
    q: str,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    *,
    intent: str,
    worst: bool,
    compare: bool,
) -> dict[str, Any]:
    dimension, reason = _dimension(q, frame, mapping)
    if dimension is None:
        return _unsupported(
            q,
            "This dataset does not have a product, category, city or other group column "
            "I can rank.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    measure, kind, metric_label, metric_calculation = _measure(q, frame, mapping, currency)
    totals = _group_totals(frame, dimension, measure)
    if totals.empty:
        return _unsupported(
            q,
            f"There are no usable values in '{_pretty(dimension)}' after the active filters.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    total = float(totals.sum())
    groups = int(totals.size)
    ordered = totals.sort_values(ascending=worst) if worst else totals
    leader_label = str(ordered.index[0])
    leader_value = float(ordered.iloc[0])
    best_label = str(totals.index[0])
    best_value = float(totals.iloc[0])
    lowest_label = str(totals.index[-1])
    lowest_value = float(totals.iloc[-1])
    share = _percent(leader_value, total)
    dim_label = _title(dimension)

    if worst:
        title = f"Lowest {metric_label} by {dim_label.lower()}"
        answer = (
            f"{leader_label} has the lowest {metric_label} at "
            f"{_format_value(leader_value, kind, currency)} — {share:.1f}% of the "
            f"{_format_value(total, kind, currency)} total across {groups} "
            f"{dim_label.lower()} values. The highest is {best_label} at "
            f"{_format_value(best_value, kind, currency)}."
        )
        chart_type = "bar"
    elif compare:
        title = f"{metric_label.capitalize()} by {dim_label.lower()}"
        answer = (
            f"{leader_label} leads with {_format_value(leader_value, kind, currency)} "
            f"({share:.1f}% of {_format_value(total, kind, currency)}). "
            f"{lowest_label} is lowest at {_format_value(lowest_value, kind, currency)}. "
            f"Compared across {groups} {dim_label.lower()} values."
        )
        chart_type = "bar"
    else:
        title = f"Highest {metric_label} by {dim_label.lower()}"
        answer = (
            f"{leader_label} has the highest {metric_label} at "
            f"{_format_value(leader_value, kind, currency)} — {share:.1f}% of the "
            f"{_format_value(total, kind, currency)} total across {groups} "
            f"{dim_label.lower()} values."
        )
        chart_type = "horizontal_bar"

    display = ordered.head(MAX_TABLE_ROWS)
    rows = [
        [
            str(label),
            _format_value(float(value), kind, currency),
            f"{_percent(float(value), total):.1f}%",
        ]
        for label, value in display.items()
    ]
    truncated = groups > MAX_TABLE_ROWS
    note = (
        f"Showing {len(rows)} of {groups} values. Blank {dim_label.lower()} cells are excluded."
        if truncated
        else f"Blank {dim_label.lower()} cells are excluded."
    )

    chart_points = [
        {"label": str(label), "value": float(value)}
        for label, value in ordered.head(MAX_CHART_POINTS).items()
    ]
    answer_payload = _base_answer(
        question=q,
        intent=intent,
        title=title,
        answer=answer,
        calculation=(
            f"{metric_calculation} Grouped by '{dimension}', summed within each group, "
            f"then sorted {'ascending' if worst else 'descending'}. Totals exclude blank "
            f"'{dimension}' cells and missing or non-numeric {metric_label} values."
        ),
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    answer_payload["facts"] = [
        {
            "label": "Leader",
            "value": leader_label,
            "format": "text",
            "display": leader_label,
        },
        {
            "label": metric_label.capitalize(),
            "value": _safe_round(leader_value),
            "format": kind,
            "display": _format_value(leader_value, kind, currency),
        },
        {
            "label": "Share of total",
            "value": share,
            "format": "percent",
            "display": f"{share:.1f}%",
        },
        {
            "label": "Groups compared",
            "value": groups,
            "format": "number",
            "display": str(groups),
        },
    ]
    answer_payload["table"] = _table(
        title,
        [dim_label, metric_label.capitalize(), "Share"],
        rows,
        note=note,
    )
    answer_payload["chart"] = _chart(
        title=title,
        chart_type=chart_type,
        kind=kind,
        x_label=dim_label,
        y_label=metric_label.capitalize(),
        points=chart_points,
        total=total,
        truncated=groups > MAX_CHART_POINTS,
    )
    if groups > MAX_GROUP_VALUES:
        answer_payload["warnings"].append(
            f"'{dimension}' has more than {MAX_GROUP_VALUES} distinct values; the chart shows "
            "only the largest groups."
        )
    return answer_payload


def _trend(
    q: str,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
) -> dict[str, Any]:
    date_column = mapping.get("date")
    if date_column not in frame.columns:
        date_column = _mentioned_column(q, frame, dimensions_only=True)
        if date_column is None or _date_ratio(frame[date_column]) < 0.5:
            date_column = next(
                (
                    str(name)
                    for name in frame.columns
                    if _date_ratio(frame[name]) >= 0.75
                ),
                None,
            )
    if date_column is None:
        return _unsupported(
            q,
            "This dataset does not have a date column I can group by, so I can't build "
            "a trend. Map an order date on the Analytics page to see trends.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
            kind="missing_date_column",
        )

    dates = analytics.date_values(frame[date_column])
    valid = dates.notna()
    if not valid.any():
        return _unsupported(
            q,
            f"'{_pretty(date_column)}' does not contain parseable dates.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
            kind="missing_date_column",
        )

    span_days = max(0, int((dates[valid].max() - dates[valid].min()).days))
    if _has(q, "monthly", "month", "by month"):
        buckets = dates.dt.to_period("M").dt.start_time
        grain = "month"
        label_format = "%b %Y"
        grain_note = "month"
    elif _has(q, "yearly", "year", "annual"):
        buckets = dates.dt.to_period("Y").dt.start_time
        grain = "year"
        label_format = "%Y"
        grain_note = "year"
    elif _has(q, "daily", "day", "by day"):
        buckets = dates.dt.to_period("D").dt.start_time
        grain = "day"
        label_format = "%d %b %Y"
        grain_note = "day"
    else:
        buckets, grain, label_format = analytics._date_bucket(dates, span_days)
        grain_note = grain

    measure, kind, metric_label, metric_calculation = _measure(q, frame, mapping, currency)
    work = pd.DataFrame(
        {"bucket": buckets[valid], "value": pd.Series(measure, index=frame.index)[valid]}
    ).dropna()
    if work.empty:
        return _unsupported(
            q,
            "There are no usable dates and values after the active filters.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )
    grouped = work.groupby("bucket")["value"].sum().sort_index()
    total = float(grouped.sum())
    points = [
        {"label": pd.Timestamp(index).strftime(label_format), "value": float(value)}
        for index, value in grouped.tail(MAX_CHART_POINTS).items()
    ]
    first = float(grouped.iloc[0])
    last = float(grouped.iloc[-1])
    change = round((last - first) / first * 100, 1) if first else None
    peak_index = grouped.idxmax()
    peak_label = pd.Timestamp(peak_index).strftime(label_format)
    peak_value = float(grouped.max())

    direction = (
        "rose"
        if last > first
        else "fell"
        if last < first
        else "stayed flat"
    )
    change_text = (
        f" from {_format_value(first, kind, currency)} to {_format_value(last, kind, currency)}"
        f" ({change:+.1f}%)"
        if change is not None
        else ""
    )
    answer = (
        f"{metric_label.capitalize()} is shown by {grain_note} across {grouped.size} periods. "
        f"The latest period total is {_format_value(last, kind, currency)}, and the series "
        f"{direction}{change_text}. The strongest {grain_note} is {peak_label} at "
        f"{_format_value(peak_value, kind, currency)}."
    )
    if change is None:
        answer = (
            f"{metric_label.capitalize()} is shown by {grain_note} across {grouped.size} periods. "
            f"The series starts at {_format_value(first, kind, currency)} and ends at "
            f"{_format_value(last, kind, currency)}. The strongest {grain_note} is "
            f"{peak_label} at {_format_value(peak_value, kind, currency)}."
        )

    table_rows = [
        [
            pd.Timestamp(index).strftime(label_format),
            _format_value(float(value), kind, currency),
        ]
        for index, value in grouped.tail(MAX_TABLE_ROWS).items()
    ]

    payload = _base_answer(
        question=q,
        intent="trend",
        title=f"{metric_label.capitalize()} by {grain_note}",
        answer=answer,
        calculation=(
            f"{metric_calculation} Dates from '{date_column}' are grouped by calendar "
            f"{grain_note}, summed, and sorted chronologically. Rows with unparseable dates "
            "are excluded."
        ),
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    payload["facts"] = [
        {
            "label": "Periods",
            "value": int(grouped.size),
            "format": "number",
            "display": str(grouped.size),
        },
        {
            "label": f"Latest {grain}",
            "value": _safe_round(last),
            "format": kind,
            "display": _format_value(last, kind, currency),
        },
        {
            "label": f"Strongest {grain}",
            "value": peak_label,
            "format": "text",
            "display": peak_label,
        },
        {
            "label": "Change, first to last",
            "value": change,
            "format": "percent",
            "display": f"{change:+.1f}%" if change is not None else "Not available",
        },
    ]
    payload["table"] = _table(
        "Period totals",
        [grain.capitalize(), metric_label.capitalize()],
        table_rows,
        note=f"Showing the most recent {len(table_rows)} periods.",
    )
    payload["chart"] = _chart(
        title=f"{metric_label.capitalize()} by {grain_note}",
        chart_type="area" if kind == "currency" else "line",
        kind=kind,
        x_label=grain.capitalize(),
        y_label=metric_label.capitalize(),
        points=points,
        total=total,
        truncated=int(grouped.size) > MAX_CHART_POINTS,
    )
    if grouped.size < 2:
        payload["warnings"].append(
            "Only one time period is available, so a trend direction cannot be measured."
        )
    return payload


def _total_revenue(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    question: str,
) -> dict[str, Any]:
    revenue = _revenue(frame, mapping, currency)
    if revenue is None:
        numeric_columns = [
            str(name)
            for name in frame.columns
            if _numeric_ratio(frame[name]) >= 0.6
            and not analytics.looks_like_identifier(frame[name], str(name))
        ]
        return _unsupported(
            question,
            "I can't calculate revenue because no revenue column is mapped and there is no "
            "price + quantity pair to multiply. Nothing was estimated or invented.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
            kind="ambiguous_mapping" if numeric_columns else "unsupported_calculation",
        )
    series, kind, note = revenue
    label, calculation = note.split("|", 1)
    values = series.dropna()
    if values.empty:
        return _unsupported(
            question,
            "The revenue measure has no usable numeric values after the active filters.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )
    total = float(values.sum())
    average = float(values.mean())
    excluded = int(series.isna().sum())
    rows = int(values.size)
    payload = _base_answer(
        question=question,
        intent="total_revenue",
        title="Total revenue",
        answer=(
            f"Total {label} is {_format_value(total, kind, currency)} across {rows:,} "
            f"rows with a usable value. The average per row is "
            f"{_format_value(average, kind, currency)}."
        ),
        calculation=f"{calculation} {rows:,} rows contributed after filtering.",
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    payload["facts"] = [
        {
            "label": "Total revenue",
            "value": _safe_round(total),
            "format": kind,
            "display": _format_value(total, kind, currency),
        },
        {
            "label": "Rows contributing",
            "value": rows,
            "format": "number",
            "display": f"{rows:,}",
        },
        {
            "label": "Average per row",
            "value": _safe_round(average),
            "format": kind,
            "display": _format_value(average, kind, currency),
        },
    ]
    if excluded:
        payload["warnings"].append(
            f"{excluded:,} row(s) had no usable revenue value and were excluded from the total."
        )
    return payload


def _orders(
    q: str,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    *,
    average_value: bool,
) -> dict[str, Any]:
    orders = _order_count(frame, mapping)
    if orders is None:
        return _unsupported(
            q,
            "I can't count orders because no order ID column is mapped. Map one on the "
            "Analytics page, or confirm that each row is one order.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    if not average_value:
        payload = _base_answer(
            question=q,
            intent="order_count",
            title="Orders",
            answer=f"There are {orders:,} distinct orders in the selected data.",
            calculation=(
                f"Distinct non-empty values in the mapped order ID column "
                f"'{mapping.get('order_id')}'."
                if mapping.get("order_id")
                else "Row count, used because 'each row is one order' is confirmed."
            ),
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            followed=_followups(frame, mapping),
        )
        payload["facts"] = [
            {
                "label": "Orders",
                "value": orders,
                "format": "number",
                "display": f"{orders:,}",
            },
            {
                "label": "Rows analysed",
                "value": int(frame.shape[0]),
                "format": "number",
                "display": f"{int(frame.shape[0]):,}",
            },
        ]
        return payload

    revenue = _revenue(frame, mapping, currency)
    if revenue is None:
        return _unsupported(
            q,
            "Average order value needs revenue. No revenue column or price + quantity pair "
            "is mapped, so I won't estimate it.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )
    series, kind, note = revenue
    label, calculation = note.split("|", 1)
    total = float(series.dropna().sum())
    if orders <= 0:
        return _unsupported(
            q,
            "There are no orders left after the active filters, so average order value "
            "cannot be calculated.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )
    aov = total / orders
    payload = _base_answer(
        question=q,
        intent="average_order_value",
        title="Average order value",
        answer=(
            f"Average order value is {_format_value(aov, 'currency', currency)}: "
            f"{_format_value(total, 'currency', currency)} of {label} divided by {orders:,} "
            "orders."
        ),
        calculation=f"Total {label} ÷ distinct order count. {calculation}",
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    payload["facts"] = [
        {
            "label": "Average order value",
            "value": _safe_round(aov),
            "format": "currency",
            "display": _format_value(aov, "currency", currency),
        },
        {
            "label": "Total revenue",
            "value": _safe_round(total),
            "format": "currency",
            "display": _format_value(total, "currency", currency),
        },
        {
            "label": "Orders",
            "value": orders,
            "format": "number",
            "display": f"{orders:,}",
        },
    ]
    return payload


def _resolve_named_column(
    q: str, frame: pd.DataFrame, mapping: dict[str, Any]
) -> tuple[str | None, str | None]:
    """Find the column a question names, or the unknown phrase it used."""

    quoted = re.search(r"[\"“']([^\"”']{2,80})[\"”']", q)
    if quoted:
        phrase = quoted.group(1).strip()
        for name in frame.columns:
            if _norm(str(name)) == _norm(phrase):
                return str(name), None
        return None, phrase

    q = _norm(q)
    explicit = _mentioned_column(q, frame, dimensions_only=False)
    if explicit:
        return explicit, None

    for role, aliases in _ROLE_ALIASES:
        if any(_has(q, alias) for alias in aliases):
            column = mapping.get(role)
            if column in frame.columns:
                return str(column), None
            if role == "revenue":
                revenue = analytics.revenue_series(frame, mapping)
                if revenue is not None:
                    return "__revenue__", None

    phrase_match = re.search(
        r"(?:average|avg|mean|total|sum|maximum|max|minimum|min|count|number)\s+"
        r"(?:of\s+|for\s+)?([a-z0-9 _-]{2,60})",
        q,
    )
    if phrase_match:
        phrase = " ".join(
            word
            for word in phrase_match.group(1).split()
            if word not in _STOPWORDS
        ).strip()
        if phrase:
            for name in frame.columns:
                normalized = _norm(str(name))
                if normalized == phrase or normalized.replace(" ", "") == phrase.replace(" ", ""):
                    return str(name), None
            return None, phrase
    return None, None


def _single_number(
    q: str,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
) -> dict[str, Any]:
    q_norm = _norm(q)
    aggregation = next(
        (
            name
            for name, aliases in _AGGREGATIONS
            if any(_has(q_norm, alias) for alias in aliases)
        ),
        None,
    )
    if aggregation is None:
        return _unsupported(
            q,
            "I couldn't match that wording to a calculation.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    column, unknown = _resolve_named_column(q, frame, mapping)
    if unknown:
        return _unsupported(
            q,
            f"I couldn't find a column called '{_pretty(unknown)}'.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
            kind="missing_column",
        )
    if column is None:
        candidates = [
            str(name)
            for name in frame.columns
            if _numeric_ratio(frame[name]) >= 0.6
            and not analytics.looks_like_identifier(frame[name], str(name))
        ]
        if len(candidates) > 1:
            return _unsupported(
                q,
                "I couldn't tell which numeric column you mean: "
                + ", ".join(candidates[:12])
                + ". Name one exactly, for example 'average of "
                + candidates[0]
                + "'.",
                dataset=dataset,
                filtered_rows=filtered_rows,
                total_rows=total_rows,
                filters=filters,
                currency=currency,
                frame=frame,
                mapping=mapping,
                kind="ambiguous_mapping",
            )
        return _unsupported(
            q,
            "I couldn't match that to a mapped measure or a column in this dataset.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    if column == "__revenue__":
        return _total_revenue(
            frame, mapping, currency, dataset, filtered_rows, total_rows, filters, q
        )
    if column not in frame.columns:
        return _unsupported(
            q,
            f"The column '{column}' is not in this dataset version.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )
    if analytics.looks_like_identifier(frame[column], str(column)):
        return _unsupported(
            q,
            f"'{column}' looks like an identifier, so averaging or summing it would be "
            "misleading.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )
    if _numeric_ratio(frame[column]) < 0.6:
        return _unsupported(
            q,
            f"'{column}' is mostly text, so I can't {aggregation} it.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    values = analytics.coerce_numeric(frame[column]).dropna()
    if values.empty:
        return _unsupported(
            q,
            f"'{column}' has no numeric values after the active filters.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    monetary = any(
        mapping.get(role) == column for role in {"revenue", "price", "cost", "profit"}
    ) or bool(re.search(r"(?i)(price|cost|profit|revenue|amount|sales)", str(column)))
    kind = "currency" if monetary else "number"
    if aggregation == "sum":
        value = float(values.sum())
    elif aggregation == "avg":
        value = float(values.mean())
    elif aggregation == "max":
        value = float(values.max())
    elif aggregation == "min":
        value = float(values.min())
    else:
        value = float(values.size)

    action = {
        "sum": "Total",
        "avg": "Average",
        "max": "Highest",
        "min": "Lowest",
        "count": "Count",
    }[aggregation]
    unit = "" if aggregation == "count" else f" {_pretty(column)}"
    answer = (
        f"{action}{unit} is {_format_value(value, 'number' if aggregation == 'count' else kind, currency)} "
        f"across {int(values.size):,} rows with a usable value."
    )
    payload = _base_answer(
        question=q,
        intent=f"{aggregation}_column",
        title=f"{action} {_pretty(column)}",
        answer=answer,
        calculation=(
            f"{action} of '{column}' after the active filters. Missing, blank and "
            "non-numeric cells are excluded; no values were inferred."
        ),
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    payload["facts"] = [
        {
            "label": action,
            "value": _safe_round(value),
            "format": kind if aggregation != "count" else "number",
            "display": _format_value(value, kind if aggregation != "count" else "number", currency),
        },
        {
            "label": "Rows contributing",
            "value": int(values.size),
            "format": "number",
            "display": f"{int(values.size):,}",
        },
    ]
    excluded = int(analytics.coerce_numeric(frame[column]).isna().sum())
    if excluded:
        payload["warnings"].append(
            f"{excluded:,} row(s) in '{column}' had no usable number and were excluded."
        )
    return payload


def _anomalies(
    q: str,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
) -> dict[str, Any]:
    measure, kind, metric_label, metric_calculation = _measure(q, frame, mapping, currency)
    values = pd.Series(measure, index=frame.index).dropna()
    if values.size < 8:
        return _unsupported(
            q,
            "There are not enough usable values after the active filters to judge what is "
            "unusual. At least 8 rows are needed.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filters,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    q1 = float(values.quantile(0.25))
    q3 = float(values.quantile(0.75))
    iqr = q3 - q1
    if iqr > 0:
        lower = q1 - 1.5 * iqr
        upper = q3 + 1.5 * iqr
        rule = "1.5 × IQR outside the middle 50%"
    else:
        mean = float(values.mean())
        std = float(values.std(ddof=0))
        if std <= 0:
            lower = upper = mean
            rule = "no variation in the measure"
        else:
            lower, upper = mean - 3 * std, mean + 3 * std
            rule = "3 standard deviations from the mean (the IQR was zero)"

    outlier_mask = (values < lower) | (values > upper)
    outlier_values = values[outlier_mask]
    count = int(outlier_values.size)
    share = _percent(count, int(values.size))

    typical = f"{_format_value(lower, kind, currency)} to {_format_value(upper, kind, currency)}"
    if count:
        direction = "above" if float(outlier_values.max()) > upper else "below"
        answer = (
            f"I found {count:,} unusual {metric_label} value(s) out of {int(values.size):,} "
            f"({share:.1f}%) using the {rule}. They fall outside the typical range of "
            f"{typical}. The most extreme is {direction} that range at "
            f"{_format_value(float(outlier_values.max() if direction == 'above' else outlier_values.min()), kind, currency)}."
        )
    else:
        answer = (
            f"No unusual {metric_label} values were found among {int(values.size):,} usable "
            f"rows using the {rule}. The typical range is {typical}."
        )

    table = None
    if count:
        work = pd.DataFrame({"value": values})
        date_column = mapping.get("date")
        rows: list[list[Any]] = []
        ordered = (
            work.assign(deviation=(work["value"] - (upper if direction == "above" else lower)).abs())
            .sort_values("deviation", ascending=False)
            .head(MAX_TABLE_ROWS)
        )
        for index, row in ordered.iterrows():
            cells: list[Any] = []
            if date_column in frame.columns:
                date_value = analytics.date_values(frame.loc[[index], date_column]).iloc[0]
                cells.append(
                    pd.Timestamp(date_value).strftime("%d %b %Y")
                    if pd.notna(date_value)
                    else "No date"
                )
            cells.append(_format_value(float(row["value"]), kind, currency))
            cells.append("Above typical" if float(row["value"]) > upper else "Below typical")
            rows.append(cells)
        columns = (["Date"] if date_column in frame.columns else []) + [
            metric_label.capitalize(),
            "Direction",
        ]
        table = _table("Most extreme values", columns, rows)

    bins = min(10, max(4, int(math.sqrt(int(values.size)))))
    counts, edges = pd.cut(values, bins=bins, retbins=True, include_lowest=True)
    chart_points = []
    for position, category in enumerate(counts.cat.categories):
        chart_points.append(
            {
                "label": f"{_format_value(float(edges[position]), kind, currency)}–"
                f"{_format_value(float(edges[position + 1]), kind, currency)}",
                "value": int((counts == category).sum()),
            }
        )

    payload = _base_answer(
        question=q,
        intent="unusual_values",
        title=f"Unusual {metric_label} values",
        answer=answer,
        calculation=(
            f"{metric_calculation} The middle 50% of {metric_label} values is "
            f"{_format_value(q1, kind, currency)} to {_format_value(q3, kind, currency)}. "
            f"Values outside {typical} are flagged using {rule}. This is a statistical "
            "pattern, not proof of a cause."
        ),
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    payload["facts"] = [
        {
            "label": "Unusual values",
            "value": count,
            "format": "number",
            "display": f"{count:,}",
        },
        {
            "label": "Share of usable rows",
            "value": share,
            "format": "percent",
            "display": f"{share:.1f}%",
        },
        {
            "label": "Typical range",
            "value": typical,
            "format": "text",
            "display": typical,
        },
        {
            "label": "Rows checked",
            "value": int(values.size),
            "format": "number",
            "display": f"{int(values.size):,}",
        },
    ]
    payload["table"] = table
    payload["chart"] = _chart(
        title=f"Distribution of {metric_label}",
        chart_type="histogram",
        kind="number",
        x_label=metric_label.capitalize(),
        y_label="Rows",
        points=chart_points,
        total=float(values.size),
    )
    return payload


def _summary(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    dataset: dict[str, Any],
    filtered_rows: int,
    total_rows: int,
    filters: list[str],
    question: str,
) -> dict[str, Any]:
    rows = int(frame.shape[0])
    columns = int(frame.shape[1])
    stats = analytics.summary_statistics(frame, mapping)
    roles = [role for role in analytics.ROLES if mapping.get(role) in frame.columns]
    date_column = mapping.get("date") if mapping.get("date") in frame.columns else None
    date_range = None
    if date_column:
        dates = analytics.date_values(frame[date_column]).dropna()
        if not dates.empty:
            date_range = (
                f"{dates.min().date().isoformat()} to {dates.max().date().isoformat()}"
            )

    notes: list[str] = []
    revenue = analytics.revenue_series(frame, mapping)
    for role in ("product", "category", "location"):
        column = mapping.get(role)
        if revenue is None or column not in frame.columns:
            continue
        totals = _group_totals(frame, str(column), revenue)
        if not totals.empty:
            notes.append(
                f"Top {_pretty(column).lower()}: {totals.index[0]} "
                f"({_format_value(float(totals.iloc[0]), 'currency', currency)} revenue)"
            )

    version_phrase = (
        "original upload"
        if dataset.get("version") == "original"
        else "cleaned data version"
    )
    answer_parts = [
        f"The {version_phrase} has {rows:,} rows and {columns} columns.",
    ]
    if date_range:
        answer_parts.append(f"Dates span {date_range}.")
    if roles:
        answer_parts.append(
            "Mapped roles: "
            + ", ".join(f"{role.replace('_', ' ')} = {_pretty(mapping[role])}" for role in roles)
            + "."
        )
    else:
        answer_parts.append("No sales-specific column roles are mapped.")
    if notes:
        answer_parts.append("; ".join(notes) + ".")
    answer_parts.append(
        "Values are descriptive statistics from this upload — no outside data is used."
    )

    payload = _base_answer(
        question=question,
        intent="summary",
        title="Dataset summary",
        answer=" ".join(answer_parts),
        calculation=(
            "Row and column counts from the selected dataset version after active filters; "
            "numeric statistics exclude missing and non-numeric cells; rankings sum the "
            "mapped revenue measure. No values are estimated."
        ),
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filters,
        currency=currency,
        followed=_followups(frame, mapping),
    )
    payload["facts"] = [
        {
            "label": "Rows",
            "value": rows,
            "format": "number",
            "display": f"{rows:,}",
        },
        {
            "label": "Columns",
            "value": columns,
            "format": "number",
            "display": str(columns),
        },
        {
            "label": "Date range",
            "value": date_range or "Not available",
            "format": "text",
            "display": date_range or "No date column",
        },
        {
            "label": "Currency",
            "value": currency or "Not set",
            "format": "text",
            "display": currency or "Not set",
        },
    ]
    numeric_rows = [
        [
            _pretty(item["column"]),
            f"{item['count']:,}",
            _format_value(item["mean"], "number", None),
            _format_value(item["median"], "number", None),
            _format_value(item["min"], "number", None),
            _format_value(item["max"], "number", None),
        ]
        for item in stats["numeric"][:MAX_TABLE_ROWS]
    ]
    payload["table"] = _table(
        "Numeric columns",
        ["Column", "Values", "Mean", "Median", "Min", "Max"],
        numeric_rows,
        note="Missing and non-numeric cells are excluded. Monetary columns show raw numbers here.",
    ) if numeric_rows else None

    category = mapping.get("category")
    if revenue is not None and category in frame.columns:
        totals = _group_totals(frame, str(category), revenue)
        if not totals.empty:
            points = [
                {"label": str(label), "value": float(value)}
                for label, value in totals.head(MAX_CHART_POINTS).items()
            ]
            payload["chart"] = _chart(
                title=f"Revenue by {_pretty(category)}",
                chart_type="donut" if bool((totals >= 0).all()) else "bar",
                kind="currency",
                x_label=_title(str(category)),
                y_label="Revenue",
                points=points,
                total=float(totals.sum()),
                truncated=int(totals.size) > MAX_CHART_POINTS,
            )
    if currency is None and any(mapping.get(role) for role in analytics.MONETARY_ROLES):
        payload["warnings"].append(
            "No currency is selected, so monetary totals are shown without a currency symbol."
        )
    return payload


# --- Entry point -----------------------------------------------------------


def answer_question(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    question: str,
    *,
    dataset: dict[str, Any],
    filters: dict[str, Any] | None = None,
    history: list[dict[str, str]] | None = None,
) -> dict[str, Any]:
    """Answer one question using only allowlisted calculations over ``frame``.

    ``frame`` must already be filtered. Callers validate the mapping first.
    """

    settings = get_settings()
    cleaned = " ".join(question.split()).strip()
    if not cleaned:
        raise AssistantError("Type a question about your dataset.")
    if len(cleaned) > settings.assistant_max_question_length:
        raise AssistantError(
            f"Questions are limited to {settings.assistant_max_question_length} characters."
        )

    q = _norm(cleaned)
    if not q:
        raise AssistantError("Type a question using letters or numbers.")

    filtered_rows = int(frame.shape[0])
    total_rows = int(dataset.get("total_rows") or filtered_rows)
    filter_list = _describe_filters(filters or {})
    if filtered_rows == 0:
        return _unsupported(
            cleaned,
            "The active filters leave no rows to analyse. Clear or widen a filter and try again.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filter_list,
            currency=currency,
            frame=frame,
            mapping=mapping,
        )

    # A follow-up that continues a previous question ("and by city?") is
    # interpreted only when it adds no new subject of its own.
    effective = q
    if history and (len(q.split()) <= 3 or _has(q, "and", "what about", "how about")):
        for turn in reversed(history):
            if turn.get("role") == "user":
                previous = _norm(turn.get("content", ""))
                if previous:
                    effective = f"{previous} {q}"
                break

    common = dict(
        dataset=dataset,
        filtered_rows=filtered_rows,
        total_rows=total_rows,
        filters=filter_list,
        currency=currency,
    )

    # Predictions, advice and opinions are outside this assistant's scope. Each
    # category has its own message so the user knows what would be possible.
    if _has(
        effective,
        "predict",
        "prediction",
        "forecast",
        "forecasting",
        "future",
        "will be",
        "what will",
        "how much will",
        "next month",
        "next quarter",
        "next year",
        "projected",
        "projection",
        "expected sales",
        "expected revenue",
    ):
        return _unsupported(
            cleaned,
            "That asks for a prediction or forecast, which this version cannot calculate.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filter_list,
            currency=currency,
            frame=frame,
            mapping=mapping,
            kind="prediction_request",
        )

    if _has(
        effective,
        "should",
        "recommend",
        "recommendation",
        "advice",
        "advise",
        "suggest",
        "why did",
        "why is",
        "why are",
        "how can",
        "how do i increase",
        "how to increase",
        "improve",
        "strategy",
        "fire",
        "hire",
        "opinion",
        "best way",
        "what if",
    ):
        return _unsupported(
            cleaned,
            "That asks for a recommendation, explanation or opinion rather than a calculated fact.",
            dataset=dataset,
            filtered_rows=filtered_rows,
            total_rows=total_rows,
            filters=filter_list,
            currency=currency,
            frame=frame,
            mapping=mapping,
            kind="advice_request",
        )

    if _has(effective, "summarize", "summarise", "summary", "overview", "describe dataset", "describe the data", "what is in this dataset"):
        return _summary(frame, mapping, question=cleaned, **common)

    if _has(effective, "unusual", "anomaly", "anomalies", "outlier", "outliers", "spike", "spikes", "weird", "abnormal"):
        return _anomalies(cleaned, frame, mapping, **common)

    if _has(effective, "average order value", "avg order value", "aov", "average order size"):
        return _orders(cleaned, frame, mapping, **common, average_value=True)

    if _has(
        effective,
        "how many order",
        "how many orders",
        "order count",
        "number of orders",
        "count orders",
        "orders placed",
        "orders were placed",
        "transactions",
    ):
        return _orders(cleaned, frame, mapping, **common, average_value=False)

    if _has(effective, "trend", "trends", "over time", "monthly", "by month", "time series", "per month", "by week", "by day") and not _has(effective, "which", "highest", "top"):
        return _trend(cleaned, frame, mapping, **common)

    compare = _has(effective, "compare", "comparison", "versus", " vs ")
    worst = _has(effective, "poorly", "worst", "lowest", "weakest", "underperform", "least", "bottom", "fewest")
    top = _has(
        effective,
        "highest",
        "top",
        "best",
        "most",
        "largest",
        "biggest",
        "leading",
        "leads",
        "which",
    )
    # "Revenue by category" is a grouped result even without a ranking word.
    dimension, dimension_reason = _dimension(effective, frame, mapping)
    grouped_by = _has(effective, "by") and dimension_reason != "fallback"
    if (compare or worst or top or grouped_by) and not _has(effective, "average order"):
        # A fallback group column is not proof that the question is a ranking.
        # "What is the highest price?" must fall through to a single metric.
        if dimension is not None and (
            dimension_reason != "fallback" or compare or worst
        ):
            intent = "compare_groups" if compare else "lowest_group" if worst else "highest_group"
            return _ranking(
                cleaned,
                frame,
                mapping,
                **common,
                intent=intent,
                worst=worst and not compare,
                compare=compare,
            )

    if _has(effective, "revenue", "sales", "turnover", "income", "gmv", "earned") and not _has(
        effective, "average", "avg", "mean", "max", "min", "highest", "lowest"
    ):
        return _total_revenue(frame, mapping, **common, question=cleaned)

    if _has(effective, "how many rows", "row count", "number of rows", "count rows", "how many records", "number of records"):
        payload = _base_answer(
            question=cleaned,
            intent="row_count",
            title="Rows analysed",
            answer=f"There are {filtered_rows:,} rows in the selected data after active filters.",
            calculation="Count of rows remaining after the active filters.",
            **common,
            followed=_followups(frame, mapping),
        )
        payload["facts"] = [
            {
                "label": "Rows analysed",
                "value": filtered_rows,
                "format": "number",
                "display": f"{filtered_rows:,}",
            },
            {
                "label": "Dataset rows",
                "value": total_rows,
                "format": "number",
                "display": f"{total_rows:,}",
            },
        ]
        return payload

    return _single_number(cleaned, frame, mapping, **common)


def _describe_filters(filters: dict[str, Any]) -> list[str]:
    descriptions: list[str] = []
    date_filter = filters.get("date")
    if date_filter:
        descriptions.append(
            f"Date {date_filter.get('column')}: {date_filter.get('start')} to {date_filter.get('end')}"
        )
    for item in filters.get("categories") or []:
        values = list(item.get("values") or [])[:3]
        suffix = "…" if len(item.get("values") or []) > 3 else ""
        descriptions.append(f"{item.get('column')}: {', '.join(map(str, values))}{suffix}")
    for item in filters.get("numeric") or []:
        descriptions.append(
            f"{item.get('column')}: {item.get('min')} to {item.get('max')}"
        )
    return descriptions


def supported_questions(frame: pd.DataFrame, mapping: dict[str, Any]) -> list[str]:
    """Suggested questions that this specific dataset can actually answer."""

    return _followups(frame, mapping)

