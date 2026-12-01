"""Stage 3 analytics: column meaning, KPIs, filtering and chart aggregation.

Everything here is derived from a dataset that is already in memory. No SQL,
expressions or code from the browser is executed. Columns are resolved against
the frame, aggregations come from a fixed set, and every chart is capped so a
large upload never produces an unbounded response.

The service deliberately refuses to invent business meaning. A column name is
only a hint: numeric roles must actually parse as numbers, identifiers are never
summed, and metrics such as orders, customers and conversion are omitted unless
the mapped data supports them.
"""

from __future__ import annotations

import math
import re
from datetime import date, datetime, timezone
from typing import Any

import pandas as pd

from app.services.detection import (
    MISSING_TOKENS,
    blank_mask,
    detect_dates,
    detect_kind,
    is_blank,
    is_identifier_name,
    looks_like_identifier,
    non_blank_values,
)

ROLES = (
    "date",
    "revenue",
    "price",
    "quantity",
    "order_id",
    "customer_id",
    "product",
    "category",
    "location",
    "cost",
    "profit",
)
NUMERIC_ROLES = {"revenue", "price", "quantity", "cost", "profit"}
MONETARY_ROLES = {"revenue", "price", "cost", "profit"}
IDENTIFIER_ROLES = {"order_id", "customer_id"}
TEXT_ROLES = {"product", "category", "location"}

# Explicit time buckets. ``pandas`` period aliases are avoided for yearly so
# the label reads ``2025`` rather than a fiscal-year string.
INTERVALS: dict[str, tuple[str, str, str]] = {
    "daily": ("D", "%d %b %Y", "Day"),
    "weekly": ("W", "%d %b %Y", "Week"),
    "monthly": ("M", "%b %Y", "Month"),
    "quarterly": ("Q", "%b %Y", "Quarter"),
    "yearly": ("Y", "%Y", "Year"),
}

MAX_CHART_POINTS = 60
MAX_SCATTER_POINTS = 400
MAX_CATEGORY_VALUES = 100
MAX_FILTER_CATEGORIES = 6

CURRENCY_PATTERNS: list[tuple[str, tuple[str, ...], tuple[str, ...]]] = [
    ("INR", ("inr", "rupee", "rupees", "rs", "₹"), ("₹", "inr", "rs.", "rs ", "rupee")),
    ("USD", ("usd", "dollar", "dollars", "$"), ("$", "usd", "usd ")),
    ("EUR", ("eur", "euro", "euros", "€"), ("€", "eur", "eur ")),
    ("GBP", ("gbp", "pound", "pounds", "£"), ("£", "gbp", "gbp ")),
    ("AED", ("aed", "dirham", "dirhams"), ("aed", "dirham")),
]


class AnalyticsError(Exception):
    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


# --- Coercion --------------------------------------------------------------


def coerce_numeric(series: pd.Series) -> pd.Series:
    """Parse a column as numbers, tolerating common spreadsheet formatting.

    Handles Indian and western grouping commas, currency symbols, percent
    signs and parentheses negatives. Values that do not parse become NaN. This
    is only used for measures and numeric filters; identifiers stay text.
    """

    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors="coerce").astype(float)

    # Vectorised parsing matters here: analytics calls this for every measure
    # and for numeric filters on possibly 200k-row uploads.
    text = series.astype("string").str.strip()
    text = text.str.replace(r"^\((.*)\)$", r"-\1", regex=True).str.strip()
    text = text.str.replace(
        r"(?i)(₹|\$|€|£|¥|\binr\b|\busd\b|\beur\b|\bgbp\b|\baed\b|\brs\.?\b|\brupees?\b)",
        "",
        regex=True,
    )
    text = (
        text.str.replace(",", "", regex=False)
        .str.replace("%", "", regex=False)
        .str.strip()
    )
    text = text.mask(text.isin(MISSING_TOKENS) | (text == ""), pd.NA)
    return pd.to_numeric(text, errors="coerce").astype(float)


def date_values(series: pd.Series) -> pd.Series:
    """Return datetimes for a date-like column, with NaT for bad cells."""
    detection = detect_dates(series)
    if detection.ok and detection.format:
        return pd.to_datetime(series, format=detection.format, errors="coerce")
    # Format is already known to be unreliable here; mixed parsing is only used
    # after mapping validation, and every unparseable value becomes NaT.
    return pd.to_datetime(series, format="mixed", errors="coerce")


def _text(series: pd.Series) -> pd.Series:
    """Trimmed text with blanks represented as an empty string.

    Vectorised because this feeds KPI grouping, filter options and charts for
    every visible column. A Python callback per cell was a measurable cost on
    20k+ row uploads.
    """
    text = series.astype("string").str.strip()
    return text.mask(blank_mask(series)).fillna("")


def _numeric_ratio(series: pd.Series) -> float:
    values = series.map(lambda value: not is_blank(value)).astype(bool)
    total = int(values.sum())
    if not total:
        return 0.0
    numbers = coerce_numeric(series)
    return float(numbers.notna().sum()) / total


def _date_ratio(series: pd.Series) -> float:
    values = series.map(lambda value: not is_blank(value)).astype(bool)
    total = int(values.sum())
    if not total:
        return 0.0
    detection = detect_dates(series)
    valid = detection.parsed
    invalid = detection.invalid
    if valid + invalid == 0:
        return 0.0
    return float(valid) / float(valid + invalid)


def _norm_name(name: str) -> str:
    return " ".join(re.split(r"[^a-z0-9]+", name.lower())).strip()


def _has(name: str, *needles: str) -> bool:
    return any(needle in name for needle in needles)


def _round(value: float | None, digits: int = 4) -> float | None:
    if value is None or not math.isfinite(value):
        return None
    return round(float(value), digits)


def _format_for(measure: str | None) -> str:
    if measure in {"__revenue__", "__profit__", "__price__", "__cost__"}:
        return "currency"
    return "number"


def _measure_series(
    frame: pd.DataFrame, mapping: dict[str, Any], column: str | None
) -> pd.Series | None:
    if column in (None, "", "__count__"):
        return None
    if column == "__revenue__":
        return revenue_series(frame, mapping)
    if column in frame.columns:
        return coerce_numeric(frame[column])
    raise AnalyticsError(f"Column '{column}' is not in this dataset version.")


def revenue_series(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> pd.Series | None:
    """Revenue is the mapped revenue column, or price × quantity.

    A price column alone is never summed and called revenue.
    """
    if mapping.get("revenue") in frame.columns:
        return coerce_numeric(frame[mapping["revenue"]])
    price = mapping.get("price")
    quantity = mapping.get("quantity")
    if price in frame.columns and quantity in frame.columns:
        return coerce_numeric(frame[price]) * coerce_numeric(frame[quantity])
    return None


def profit_series(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> pd.Series | None:
    if mapping.get("profit") in frame.columns:
        return coerce_numeric(frame[mapping["profit"]])
    cost = mapping.get("cost")
    if cost in frame.columns:
        revenue = revenue_series(frame, mapping)
        if revenue is not None:
            return revenue - coerce_numeric(frame[cost])
    return None


# --- Column catalog and suggestions ---------------------------------------


def detect_currency(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> dict[str, Any]:
    used = [mapping.get(role) for role in MONETARY_ROLES if mapping.get(role)]
    if not used:
        return {"code": None, "confidence": 0.0, "source": None}

    scores: dict[str, float] = {}
    sources: dict[str, set[str]] = {}
    for column in used:
        if column not in frame.columns:
            continue
        name = _norm_name(str(column))
        samples = [str(v).lower() for v in non_blank_values(frame[column])[:80]]
        for code, name_needles, value_needles in CURRENCY_PATTERNS:
            name_hit = any(needle in name.split() or needle in name for needle in name_needles)
            value_hit = any(any(needle in sample for needle in value_needles) for sample in samples)
            if name_hit:
                scores[code] = scores.get(code, 0.0) + 2.0
                sources.setdefault(code, set()).add("column name")
            if value_hit:
                scores[code] = scores.get(code, 0.0) + 1.0
                sources.setdefault(code, set()).add("cell values")

    if not scores:
        return {"code": None, "confidence": 0.0, "source": None}
    code = max(scores, key=scores.get)
    evidence = sources.get(code, set())
    confidence = 0.9 if len(evidence) > 1 else 0.65
    return {
        "code": code,
        "confidence": confidence,
        "source": " and ".join(sorted(evidence)),
    }


def _role_candidates(
    name: str,
    kind: str,
    numeric_ratio: float,
    date_ratio: float,
    identifier_like: bool,
    unique_count: int,
) -> list[dict[str, Any]]:
    normalized = _norm_name(name)
    candidates: list[dict[str, Any]] = []

    def add(role: str, confidence: float, reason: str) -> None:
        candidates.append(
            {"role": role, "confidence": round(min(0.98, confidence), 2), "reason": reason}
        )

    if date_ratio >= 0.75 or kind == "date":
        bonus = 0.08 if _has(normalized, "date", "day", "month", "year", "time") else 0.0
        add("date", 0.86 + bonus, "Values parse as dates")

    if kind != "date" and (identifier_like or _has(normalized, "id", "number", "no")):
        if _has(normalized, "order", "invoice", "transaction", "txn", "receipt"):
            add("order_id", 0.96, "Name looks like an order/invoice identifier")
        if _has(normalized, "customer", "client", "buyer", "user", "account"):
            add("customer_id", 0.96, "Name looks like a customer identifier")

    numeric_ok = numeric_ratio >= 0.9 and not identifier_like
    if numeric_ok:
        if _has(normalized, "revenue", "sales", "gmv", "turnover", "income", "billed"):
            add("revenue", 0.93, "Numeric column with a revenue/sales name")
        elif _has(normalized, "amount", "total", "net", "gross", "value"):
            add("revenue", 0.74, "Numeric amount — confirm whether it is revenue")
        if _has(normalized, "unit price", "price", "mrp", "rate", "selling price"):
            add("price", 0.93, "Numeric column with a price name")
        if _has(normalized, "quantity", "qty", "units", "pieces", "volume"):
            add("quantity", 0.94, "Numeric column with a quantity/units name")
        if _has(normalized, "cost", "cogs", "purchase price", "expense"):
            add("cost", 0.92, "Numeric column with a cost name")
        if _has(normalized, "profit", "margin"):
            add("profit", 0.93, "Numeric column with a profit/margin name")

    if kind in {"text", "boolean"} or (kind == "numeric" and unique_count <= 30):
        if _has(normalized, "product", "item", "title", "sku", "model"):
            add("product", 0.9, "Name looks like a product/item")
        if _has(normalized, "category", "segment", "department", "type", "class", "group", "brand"):
            add("category", 0.9, "Name looks like a category")
        if _has(
            normalized,
            "city",
            "region",
            "state",
            "country",
            "location",
            "territory",
            "zone",
            "area",
            "store",
            "branch",
        ):
            add("location", 0.9, "Name looks like a location")

    candidates.sort(key=lambda item: item["confidence"], reverse=True)
    return candidates[:4]


def column_catalog(frame: pd.DataFrame) -> list[dict[str, Any]]:
    columns: list[dict[str, Any]] = []
    for raw_name in frame.columns:
        name = str(raw_name)
        series = frame[raw_name]
        blank = blank_mask(series)
        missing_count = int(blank.sum())
        present = series[~blank]
        values = present.astype(str).tolist()
        unique_values = set(values)
        unique_count = len(unique_values)
        numeric_dtype = pd.api.types.is_numeric_dtype(series)

        # Avoid running the full formatter over clearly textual columns. The
        # sample spans the file, so a genuinely numeric column still gets the
        # exact pass; it only skips columns where no value parses at all.
        numeric_hint = numeric_dtype
        if values and not numeric_hint:
            step = max(1, len(present) // 100)
            numeric_hint = bool(coerce_numeric(present.iloc[::step].head(100)).notna().any())
        numbers = coerce_numeric(series) if numeric_hint else pd.Series(
            math.nan, index=series.index, dtype=float
        )
        numeric_ratio = (
            float(numbers.notna().sum()) / len(values) if values else 0.0
        )

        dates = None
        date_ratio = 0.0
        if not values:
            kind = "empty"
        elif unique_count <= 2 and {
            value.strip().lower() for value in unique_values
        } <= {"true", "yes", "y", "false", "no", "n"}:
            kind = "boolean"
        elif numeric_ratio >= 0.9:
            kind = "numeric"
        else:
            dates = detect_dates(series)
            counted_dates = dates.parsed + dates.invalid
            date_ratio = (
                float(dates.parsed) / counted_dates if counted_dates else 0.0
            )
            kind = "date" if dates.ok else "text"

        identifier = is_identifier_name(name)
        if not identifier and numeric_ratio >= 0.9:
            identifier = any(
                re.match(r"^[+-]?0\d+$", value.strip()) for value in values
            )
        candidates = _role_candidates(
            name, kind, numeric_ratio, date_ratio, identifier, unique_count
        )

        item: dict[str, Any] = {
            "name": name,
            "kind": kind,
            "kind_label": {
                "numeric": "Number",
                "date": "Date",
                "boolean": "Boolean",
                "text": "Text",
                "empty": "Empty",
            }.get(kind, "Text"),
            "missing_count": missing_count,
            "unique_count": unique_count,
            "numeric_ratio": round(numeric_ratio, 3),
            "date_ratio": round(date_ratio, 3),
            "identifier_like": identifier,
            "samples": values[:3],
            "suggested_role": candidates[0]["role"] if candidates else None,
            "suggested_confidence": candidates[0]["confidence"] if candidates else 0.0,
            "suggested_reason": candidates[0]["reason"] if candidates else None,
            "candidates": candidates,
        }

        if numeric_ratio > 0:
            parsed = numbers.dropna()
            if not parsed.empty:
                item["numeric_min"] = _round(float(parsed.min()))
                item["numeric_max"] = _round(float(parsed.max()))
        if dates is not None and date_ratio > 0 and dates.format:
            parsed_dates = pd.to_datetime(
                series, format=dates.format, errors="coerce"
            ).dropna()
            if not parsed_dates.empty:
                item["date_min"] = parsed_dates.min().date().isoformat()
                item["date_max"] = parsed_dates.max().date().isoformat()

        columns.append(item)
    return columns


def suggest_mapping(
    frame: pd.DataFrame, columns: list[dict[str, Any]] | None = None
) -> dict[str, Any]:
    columns = columns or column_catalog(frame)
    mapping: dict[str, Any] = {role: None for role in ROLES}
    used: set[str] = set()

    # Assign the strongest, least ambiguous role first. Type-only candidates
    # (generic numbers and text) never become business roles here.
    candidates: list[tuple[float, str, str]] = []
    for column in columns:
        for candidate in column["candidates"]:
            candidates.append(
                (float(candidate["confidence"]), str(candidate["role"]), column["name"])
            )
    candidates.sort(reverse=True)

    for confidence, role, name in candidates:
        if confidence < 0.6 or mapping.get(role) is not None or name in used:
            continue
        mapping[role] = name
        used.add(name)

    numeric: list[str] = []
    categorical: list[str] = []
    for column in columns:
        name = column["name"]
        if name in used:
            continue
        if column["numeric_ratio"] >= 0.9 and not column["identifier_like"]:
            numeric.append(name)
        elif column["kind"] in {"text", "boolean"} and column["unique_count"] <= 200:
            categorical.append(name)

    mapping["numeric"] = numeric[:20]
    mapping["categorical"] = categorical[:20]
    mapping["rows_are_orders"] = False
    detected = detect_currency(frame, mapping)
    mapping["currency"] = detected["code"]
    return mapping


def catalog_payload(frame: pd.DataFrame) -> dict[str, Any]:
    columns = column_catalog(frame)
    mapping = suggest_mapping(frame, columns)
    detected = detect_currency(frame, mapping)
    warnings: list[str] = []
    if mapping["currency"] is None and any(mapping.get(role) for role in MONETARY_ROLES):
        warnings.append(
            "Money columns were detected but no currency. Choose a currency before analysing so "
            "values are not labelled with the wrong symbol."
        )
    if not any(mapping.get(role) for role in ROLES):
        warnings.append(
            "No sales-specific roles were detected. Generic record, numeric and category statistics "
            "will be available; confirm the mappings if this is a sales dataset."
        )
    return {
        "columns": columns,
        "suggestions": mapping,
        "detected_currency": detected,
        "warnings": warnings,
    }


# --- Validation ------------------------------------------------------------


def validate_mapping(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> list[str]:
    columns = {str(column) for column in frame.columns}
    warnings: list[str] = []
    seen: dict[str, str] = {}

    for role in ROLES:
        name = mapping.get(role)
        if not name:
            continue
        if name not in columns:
            raise AnalyticsError(
                f"The mapped {role.replace('_', ' ')} column '{name}' is not in this dataset "
                "version. The dataset may have been cleaned or renamed."
            )
        if name in seen:
            raise AnalyticsError(
                f"'{name}' is mapped to both {seen[name].replace('_', ' ')} and "
                f"{role.replace('_', ' ')}. Each role needs a different column."
            )
        seen[name] = role
        series = frame[name]

        if role == "date":
            if _date_ratio(series) < 0.5:
                raise AnalyticsError(
                    f"'{name}' does not contain enough parseable dates to use as the date column."
                )
        elif role in NUMERIC_ROLES:
            if looks_like_identifier(series, name):
                raise AnalyticsError(
                    f"'{name}' looks like an identifier, code or phone number and cannot be used "
                    f"as {role.replace('_', ' ')}."
                )
            ratio = _numeric_ratio(series)
            if ratio < 0.6:
                raise AnalyticsError(
                    f"'{name}' is mapped as {role.replace('_', ' ')} but fewer than 60% of its "
                    "values are numbers."
                )
            if ratio < 1:
                warnings.append(
                    f"{round((1 - ratio) * 100)}% of '{name}' could not be read as a number; "
                    "those cells are excluded from totals."
                )

    numeric = mapping.get("numeric") or []
    categorical = mapping.get("categorical") or []
    for name in numeric:
        if name not in columns:
            raise AnalyticsError(f"Numeric column '{name}' is not in this dataset version.")
        if _numeric_ratio(frame[name]) < 0.6:
            raise AnalyticsError(f"'{name}' is listed as numeric but is mostly text.")
    for name in categorical:
        if name not in columns:
            raise AnalyticsError(f"Categorical column '{name}' is not in this dataset version.")
        if name in numeric:
            raise AnalyticsError(f"'{name}' cannot be both numeric and categorical.")

    if mapping.get("rows_are_orders"):
        warnings.append(
            "Row count is being used as the order count because 'each row is one order' was confirmed."
        )
    if mapping.get("currency") is None and any(mapping.get(role) for role in MONETARY_ROLES):
        warnings.append(
            "No currency is selected for this dataset. Monetary values will be shown without a "
            "currency symbol."
        )
    return warnings


# --- Filtering -------------------------------------------------------------


def apply_filters(
    frame: pd.DataFrame, filters: dict[str, Any]
) -> pd.DataFrame:
    mask = pd.Series(True, index=frame.index)

    date_filter = filters.get("date")
    if date_filter:
        column = date_filter.get("column")
        if column not in frame.columns:
            raise AnalyticsError(f"Date filter column '{column}' is not in this dataset.")
        dates = date_values(frame[column])
        start = pd.Timestamp(date_filter["start"])
        end = pd.Timestamp(date_filter["end"]) + pd.Timedelta(days=1) - pd.Timedelta(microseconds=1)
        mask &= dates.between(start, end).fillna(False)

    for item in filters.get("categories") or []:
        column = item.get("column")
        values = item.get("values") or []
        if column not in frame.columns:
            raise AnalyticsError(f"Category filter column '{column}' is not in this dataset.")
        wanted = {str(value).strip().casefold() for value in values}
        haystack = _text(frame[column]).str.casefold()
        mask &= haystack.isin(wanted)

    for item in filters.get("numeric") or []:
        column = item.get("column")
        if column not in frame.columns:
            raise AnalyticsError(f"Numeric filter column '{column}' is not in this dataset.")
        numbers = coerce_numeric(frame[column])
        lower = item.get("min")
        upper = item.get("max")
        if lower is not None and upper is not None and lower > upper:
            raise AnalyticsError(
                f"The minimum for '{column}' is greater than its maximum."
            )
        if lower is not None:
            mask &= numbers.ge(lower).fillna(False)
        if upper is not None:
            mask &= numbers.le(upper).fillna(False)

    return frame.loc[mask]


def filter_options(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    columns: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    catalog = {
        str(item["name"]): item
        for item in (columns if columns is not None else column_catalog(frame))
    }
    date_column = mapping.get("date")
    if date_column not in frame.columns:
        date_column = next(
            (name for name, item in catalog.items() if item["date_ratio"] >= 0.75),
            None,
        )

    date_option = None
    if date_column:
        dates = date_values(frame[date_column]).dropna()
        if not dates.empty:
            date_option = {
                "column": date_column,
                "min": dates.min().date().isoformat(),
                "max": dates.max().date().isoformat(),
            }

    selected: list[str] = []
    for role in ("category", "product", "location"):
        name = mapping.get(role)
        if name in frame.columns and name not in selected and catalog[name]["unique_count"] <= 500:
            selected.append(name)
    for name in mapping.get("categorical") or []:
        if (
            name in frame.columns
            and name not in selected
            and catalog.get(name, {}).get("unique_count", 0) <= 200
        ):
            selected.append(name)
    selected = selected[:MAX_FILTER_CATEGORIES]

    categories = []
    for name in selected:
        counts = _text(frame[name]).loc[lambda value: value != ""].value_counts()
        options = [
            {"value": str(value), "count": int(count)}
            for value, count in counts.head(MAX_CATEGORY_VALUES).items()
        ]
        categories.append(
            {
                "column": name,
                "values": options,
                "truncated": int(counts.size) > MAX_CATEGORY_VALUES,
            }
        )

    numeric_candidates = [
        mapping.get("revenue"),
        mapping.get("price"),
        mapping.get("quantity"),
        mapping.get("cost"),
        mapping.get("profit"),
        *(mapping.get("numeric") or []),
    ]
    numeric: list[dict[str, Any]] = []
    for name in numeric_candidates:
        if not name or name in {item["column"] for item in numeric} or name not in frame.columns:
            continue
        numbers = coerce_numeric(frame[name]).dropna()
        if numbers.empty:
            continue
        numeric.append(
            {
                "column": name,
                "min": _round(float(numbers.min())),
                "max": _round(float(numbers.max())),
            }
        )
        if len(numeric) >= 4:
            break

    return {"date": date_option, "categories": categories, "numeric": numeric}


# --- KPI and charts --------------------------------------------------------


def _add_kpi(
    kpis: list[dict[str, Any]],
    *,
    id: str,
    label: str,
    value: float | int | str,
    format: str,
    definition: str,
    comparison: str | None = None,
    change: float | None = None,
) -> None:
    kpi: dict[str, Any] = {
        "id": id,
        "label": label,
        "value": value,
        "format": format,
        "definition": definition,
    }
    if comparison is not None:
        kpi["comparison"] = comparison
    if change is not None:
        kpi["change"] = _round(change, 2)
    kpis.append(kpi)


def _top_group_value(
    frame: pd.DataFrame, group_column: str, measure: pd.Series
) -> str | None:
    if group_column not in frame.columns:
        return None
    work = pd.DataFrame(
        {"group": _text(frame[group_column]), "measure": measure}
    )
    work = work.loc[(work["group"] != "") & work["measure"].notna()]
    if work.empty:
        return None
    totals = work.groupby("group")["measure"].sum().sort_values(ascending=False)
    return str(totals.index[0]) if not totals.empty else None


def _growth(
    frame: pd.DataFrame, mapping: dict[str, Any], revenue: pd.Series
) -> tuple[float | None, str | None]:
    date_column = mapping.get("date")
    if date_column not in frame.columns:
        return None, None
    dates = date_values(frame[date_column])
    valid = dates.notna()
    if int(valid.sum()) < 4:
        return None, None
    min_date = dates[valid].min()
    max_date = dates[valid].max()
    span_days = (max_date - min_date).days
    if span_days < 2:
        return None, None
    period_days = max(1, (span_days + 1) // 2)
    latest_start = max_date - pd.Timedelta(days=period_days)
    previous_start = latest_start - pd.Timedelta(days=period_days)

    latest = revenue.loc[valid & (dates > latest_start) & (dates <= max_date)].sum()
    previous = revenue.loc[
        valid & (dates >= previous_start) & (dates <= latest_start)
    ].sum()
    if not math.isfinite(float(latest)) or not math.isfinite(float(previous)) or previous <= 0:
        return None, None
    latest_label = f"{latest_start + pd.Timedelta(days=1):%d %b %Y} to {max_date:%d %b %Y}"
    previous_label = f"{previous_start:%d %b %Y} to {latest_start:%d %b %Y}"
    comparison = (
        f"{latest_label} ({int((valid & (dates > latest_start) & (dates <= max_date)).sum())} periods) "
        f"vs. {previous_label} ({int((valid & (dates >= previous_start) & (dates <= latest_start)).sum())} periods)"
    )
    return (float(latest) - float(previous)) / float(previous) * 100, comparison


def compute_kpis(
    frame: pd.DataFrame, mapping: dict[str, Any], currency: str | None
) -> list[dict[str, Any]]:
    kpis: list[dict[str, Any]] = []
    revenue = revenue_series(frame, mapping)
    has_business_roles = any(mapping.get(role) for role in ROLES)
    rows = int(frame.shape[0])

    if revenue is not None:
        total_revenue = float(revenue.sum(skipna=True))
        derived = not mapping.get("revenue")
        _add_kpi(
            kpis,
            id="revenue",
            label="Total revenue",
            value=_round(total_revenue, 2) or 0,
            format="currency",
            definition=(
                "Sum of Price × Quantity."
                if derived
                else f"Sum of the mapped revenue column '{mapping['revenue']}'."
            ),
        )

    orders: int | None = None
    if mapping.get("order_id") in frame.columns:
        values = _text(frame[mapping["order_id"]])
        orders = int(values.loc[values != ""].nunique())
        definition = f"Distinct non-empty values in '{mapping['order_id']}'."
    elif mapping.get("rows_are_orders") and rows:
        orders = rows
        definition = "Row count, used only because 'each row is one order' was confirmed."
    if orders is not None:
        _add_kpi(
            kpis,
            id="orders",
            label="Total orders",
            value=orders,
            format="number",
            definition=definition,
        )

    if mapping.get("quantity") in frame.columns:
        quantity = coerce_numeric(frame[mapping["quantity"]])
        _add_kpi(
            kpis,
            id="units",
            label="Units sold",
            value=_round(float(quantity.sum(skipna=True)), 2) or 0,
            format="number",
            definition=f"Sum of '{mapping['quantity']}', excluding non-numeric cells.",
        )

    if revenue is not None and orders:
        _add_kpi(
            kpis,
            id="aov",
            label="Average order value",
            value=_round(float(revenue.sum(skipna=True)) / orders, 2) or 0,
            format="currency",
            definition="Total revenue ÷ total orders.",
        )

    if mapping.get("price") in frame.columns:
        price = coerce_numeric(frame[mapping["price"]])
        _add_kpi(
            kpis,
            id="avg_price",
            label="Average unit price",
            value=_round(float(price.mean()), 2) if price.notna().any() else 0,
            format="currency",
            definition=f"Mean of '{mapping['price']}', excluding non-numeric cells.",
        )

    if mapping.get("customer_id") in frame.columns:
        customers = _text(frame[mapping["customer_id"]])
        _add_kpi(
            kpis,
            id="customers",
            label="Unique customers",
            value=int(customers.loc[customers != ""].nunique()),
            format="number",
            definition=f"Distinct non-empty values in '{mapping['customer_id']}'.",
        )

    if revenue is not None and mapping.get("product") in frame.columns:
        top_product = _top_group_value(frame, mapping["product"], revenue)
        if top_product:
            _add_kpi(
                kpis,
                id="top_product",
                label="Top-selling product",
                value=top_product,
                format="text",
                definition=f"Product with the highest revenue in '{mapping['product']}'.",
            )

    if revenue is not None and mapping.get("category") in frame.columns:
        top_category = _top_group_value(frame, mapping["category"], revenue)
        if top_category:
            _add_kpi(
                kpis,
                id="top_category",
                label="Best-performing category",
                value=top_category,
                format="text",
                definition=f"Category with the highest revenue in '{mapping['category']}'.",
            )

    if revenue is not None and mapping.get("location") in frame.columns:
        top_location = _top_group_value(frame, mapping["location"], revenue)
        if top_location:
            _add_kpi(
                kpis,
                id="top_location",
                label="Top location",
                value=top_location,
                format="text",
                definition=f"Location with the highest revenue in '{mapping['location']}'.",
            )

    profit = profit_series(frame, mapping)
    if profit is not None:
        total_profit = float(profit.sum(skipna=True))
        _add_kpi(
            kpis,
            id="profit",
            label="Gross profit",
            value=_round(total_profit, 2) or 0,
            format="currency",
            definition=(
                f"Sum of '{mapping['profit']}'."
                if mapping.get("profit")
                else "Revenue minus the mapped cost column."
            ),
        )
        if revenue is not None:
            total_revenue = float(revenue.sum(skipna=True))
            if total_revenue:
                _add_kpi(
                    kpis,
                    id="margin",
                    label="Profit margin",
                    value=_round(total_profit / total_revenue * 100, 2) or 0,
                    format="percent",
                    definition="Gross profit ÷ total revenue × 100.",
                )

    if revenue is not None:
        change, comparison = _growth(frame, mapping, revenue)
        if change is not None:
            _add_kpi(
                kpis,
                id="growth",
                label="Revenue growth",
                value=_round(change, 2) or 0,
                format="percent",
                comparison=comparison,
                definition="Latest period revenue compared with the immediately preceding period.",
            )

    # A generic dataset still gets honest descriptive KPIs. No conversion,
    # retention or profit metric is invented.
    if not has_business_roles or (revenue is None and mapping.get("quantity") is None):
        numeric_columns = [
            name
            for name in (mapping.get("numeric") or [])
            if name in frame.columns and _numeric_ratio(frame[name]) >= 0.6
        ][:3]
        for name in numeric_columns:
            numbers = coerce_numeric(frame[name])
            if numbers.notna().any():
                _add_kpi(
                    kpis,
                    id=f"avg_{name}",
                    label=f"Average {name}",
                    value=_round(float(numbers.mean()), 2) or 0,
                    format="number",
                    definition=f"Mean of '{name}', excluding missing and non-numeric cells.",
                )
        categorical = [
            name
            for name in (mapping.get("categorical") or [])
            if name in frame.columns
        ][:1]
        for name in categorical:
            values = _text(frame[name]).loc[lambda value: value != ""]
            if not values.empty:
                counts = values.value_counts()
                _add_kpi(
                    kpis,
                    id=f"common_{name}",
                    label=f"Most common {name}",
                    value=str(counts.index[0]),
                    format="text",
                    definition=f"Most frequent non-empty value in '{name}'.",
                )
        # A generic category mapping (for example a 'group' column) is still
        # useful without revenue. Report its most common value, not a sum.
        category_name = mapping.get("category")
        if category_name in frame.columns and category_name not in categorical:
            values = _text(frame[category_name]).loc[lambda value: value != ""]
            if not values.empty:
                counts = values.value_counts()
                _add_kpi(
                    kpis,
                    id=f"common_{category_name}",
                    label=f"Most common {category_name}",
                    value=str(counts.index[0]),
                    format="text",
                    definition=f"Most frequent non-empty value in '{category_name}'.",
                )

    _add_kpi(
        kpis,
        id="rows",
        label="Rows analysed",
        value=rows,
        format="number",
        definition="Rows remaining after the active filters.",
    )
    return kpis


def _category_points(
    frame: pd.DataFrame,
    group_column: str,
    measure: pd.Series | None,
    limit: int = 8,
) -> tuple[list[dict[str, Any]], float, bool]:
    work = pd.DataFrame(
        {
            "group": _text(frame[group_column]).replace("", "(blank)"),
            "measure": pd.Series(1.0, index=frame.index) if measure is None else measure,
        }
    ).dropna(subset=["measure"])
    if work.empty:
        return [], 0, False
    totals = work.groupby("group")["measure"].sum().sort_values(ascending=False)
    total = float(totals.sum())
    truncated = int(totals.size) > limit
    top = totals.head(limit)
    points = [{"label": str(label), "value": float(value)} for label, value in top.items()]
    if truncated:
        other = float(totals.iloc[limit:].sum())
        if other:
            points.append({"label": "Others", "value": other})
    return points, total, truncated


def _date_bucket(
    dates: pd.Series, span_days: int, interval: str | None = None
) -> tuple[pd.Series, str, str]:
    """Bucket dates by an explicit interval, or by the range when unset.

    Missing periods are never inserted: only buckets that contain at least one
    row are returned, so a gap in the data is not silently drawn as zero.
    """
    if interval:
        spec = INTERVALS.get(interval)
        if spec is None:
            raise AnalyticsError(
                "Unsupported time interval. Choose Daily, Weekly, Monthly, "
                "Quarterly or Yearly."
            )
        alias, label_format, grain = spec
        return dates.dt.to_period(alias).dt.start_time, grain.lower(), label_format
    if span_days <= 45:
        return dates.dt.to_period("D").dt.start_time, "day", "%d %b %Y"
    if span_days <= 370:
        return dates.dt.to_period("W").dt.start_time, "week", "%d %b %Y"
    if span_days <= 365 * 3:
        return dates.dt.to_period("M").dt.start_time, "month", "%b %Y"
    return dates.dt.to_period("Q").dt.start_time, "quarter", "%b %Y"


def _trend_chart(
    frame: pd.DataFrame, mapping: dict[str, Any], revenue: pd.Series | None
) -> dict[str, Any] | None:
    date_column = mapping.get("date")
    if date_column not in frame.columns:
        return None
    dates = date_values(frame[date_column])
    valid = dates.notna()
    if not valid.any():
        return None
    span_days = max(0, (dates[valid].max() - dates[valid].min()).days)
    buckets, grain, label_format = _date_bucket(dates, span_days)
    measure = revenue if revenue is not None else pd.Series(1.0, index=frame.index)
    work = pd.DataFrame(
        {"bucket": buckets[valid], "value": measure[valid]}
    ).dropna()
    if work.empty:
        return None
    grouped = work.groupby("bucket")["value"].sum().sort_index()
    truncated = int(grouped.size) > MAX_CHART_POINTS
    grouped = grouped.tail(MAX_CHART_POINTS)
    points = [
        {"label": pd.Timestamp(index).strftime(label_format), "value": float(value)}
        for index, value in grouped.items()
    ]
    return {
        "id": "trend",
        "title": "Revenue over time" if revenue is not None else "Records over time",
        "type": "area" if revenue is not None else "line",
        "format": "currency" if revenue is not None else "number",
        "x_label": grain.capitalize(),
        "y_label": "Revenue" if revenue is not None else "Rows",
        "points": points,
        "total": float(grouped.sum()),
        "truncated": truncated,
    }


def _histogram(
    numbers: pd.Series, label: str, limit: int = 12
) -> dict[str, Any] | None:
    values = numbers.dropna()
    if values.empty:
        return None
    minimum = float(values.min())
    maximum = float(values.max())
    if minimum == maximum:
        points = [{"label": f"{_short(minimum)}", "value": int(values.size)}]
    else:
        counts, edges = pd.cut(
            values, bins=min(limit, 20), retbins=True, include_lowest=True
        )
        points = []
        for index, count in counts.value_counts(sort=False).items():
            left = float(edges[list(counts.cat.categories).index(index)])
            right = float(edges[list(counts.cat.categories).index(index) + 1])
            points.append(
                {
                    "label": f"{_short(left)}–{_short(right)}",
                    "value": int(count),
                }
            )
    return {
        "id": "distribution",
        "title": f"Distribution of {label}",
        "type": "histogram",
        "format": "number",
        "x_label": label,
        "y_label": "Rows",
        "points": points,
        "total": int(values.size),
        "truncated": False,
    }


def _short(value: float) -> str:
    if abs(value) >= 10_000_000:
        return f"{value / 10_000_000:.1f}Cr"
    if abs(value) >= 100_000:
        return f"{value / 100_000:.1f}L"
    if abs(value) >= 1_000:
        return f"{value / 1_000:.1f}k"
    if value == int(value):
        return str(int(value))
    return f"{value:.2f}".rstrip("0").rstrip(".")


def default_charts(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> list[dict[str, Any]]:
    charts: list[dict[str, Any]] = []
    revenue = revenue_series(frame, mapping)

    trend = _trend_chart(frame, mapping, revenue)
    if trend:
        charts.append(trend)

    measure = revenue
    format_name = "currency" if revenue is not None else "number"
    if mapping.get("category") in frame.columns:
        points, total, truncated = _category_points(
            frame, mapping["category"], measure
        )
        if points:
            charts.append(
                {
                    "id": "category",
                    "title": f"Revenue by {mapping['category']}"
                    if revenue is not None
                    else f"Rows by {mapping['category']}",
                    "type": "donut"
                    if all(point["value"] >= 0 for point in points)
                    else "bar",
                    "format": format_name,
                    "x_label": mapping["category"],
                    "y_label": "Revenue" if revenue is not None else "Rows",
                    "points": points,
                    "total": total,
                    "truncated": truncated,
                }
            )

    if mapping.get("product") in frame.columns:
        points, total, truncated = _category_points(
            frame, mapping["product"], measure
        )
        if points:
            charts.append(
                {
                    "id": "product",
                    "title": f"Top products by {mapping.get('product')}"
                    if revenue is not None
                    else f"Top {mapping['product']}",
                    "type": "horizontal_bar",
                    "format": format_name,
                    "x_label": "Revenue" if revenue is not None else "Rows",
                    "y_label": mapping["product"],
                    "points": points,
                    "total": total,
                    "truncated": truncated,
                }
            )

    if mapping.get("location") in frame.columns:
        points, total, truncated = _category_points(
            frame, mapping["location"], measure
        )
        if points:
            charts.append(
                {
                    "id": "location",
                    "title": f"Revenue by {mapping['location']}"
                    if revenue is not None
                    else f"Rows by {mapping['location']}",
                    "type": "horizontal_bar",
                    "format": format_name,
                    "x_label": "Revenue" if revenue is not None else "Rows",
                    "y_label": mapping["location"],
                    "points": points,
                    "total": total,
                    "truncated": truncated,
                }
            )

    distribution_column = None
    distribution_label = None
    distribution_values = None
    for role in ("revenue", "price", "quantity"):
        name = mapping.get(role)
        if name in frame.columns and _numeric_ratio(frame[name]) >= 0.6:
            distribution_column = name
            distribution_label = name
            distribution_values = coerce_numeric(frame[name])
            break
    if distribution_values is None and (mapping.get("numeric") or []):
        name = mapping["numeric"][0]
        if name in frame.columns:
            distribution_column = name
            distribution_label = name
            distribution_values = coerce_numeric(frame[name])
    if distribution_column and distribution_values is not None:
        histogram = _histogram(distribution_values, distribution_label or distribution_column)
        if histogram:
            charts.append(histogram)

    return charts


# --- Summary statistics ----------------------------------------------------


def summary_statistics(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> dict[str, Any]:
    numeric_names = [
        name
        for name in (mapping.get("numeric") or [])
        if name in frame.columns
    ][:6]
    for role in ("revenue", "price", "quantity", "cost", "profit"):
        name = mapping.get(role)
        if name in frame.columns and name not in numeric_names:
            numeric_names.insert(0, name)
    numeric: list[dict[str, Any]] = []
    for name in numeric_names[:6]:
        numbers = coerce_numeric(frame[name]).dropna()
        if numbers.empty:
            continue
        numeric.append(
            {
                "column": name,
                "count": int(numbers.size),
                "mean": _round(float(numbers.mean()), 2),
                "median": _round(float(numbers.median()), 2),
                "min": _round(float(numbers.min())),
                "max": _round(float(numbers.max())),
                "sum": _round(float(numbers.sum()), 2),
            }
        )

    categorical_names = [
        name
        for name in (mapping.get("categorical") or [])
        if name in frame.columns
    ][:3]
    for role in ("category", "location", "product"):
        name = mapping.get(role)
        if name in frame.columns and name not in categorical_names:
            categorical_names.insert(0, name)
    categorical: list[dict[str, Any]] = []
    for name in categorical_names[:4]:
        counts = _text(frame[name]).loc[lambda value: value != ""].value_counts()
        if counts.empty:
            continue
        categorical.append(
            {
                "column": name,
                "unique": int(counts.size),
                "top": [
                    {"value": str(value), "count": int(count)}
                    for value, count in counts.head(5).items()
                ],
            }
        )

    return {
        "records": int(frame.shape[0]),
        "numeric": numeric,
        "categorical": categorical,
    }


# --- Custom chart builder --------------------------------------------------


def _metric_values(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    spec: dict[str, Any],
) -> tuple[pd.Series, str]:
    aggregation = spec.get("aggregation", "sum")
    if aggregation == "count":
        return pd.Series(1.0, index=frame.index), "number"
    y = spec.get("y")
    if y == "__revenue__":
        values = revenue_series(frame, mapping)
        if values is None:
            raise AnalyticsError(
                "Revenue is not available. Map a revenue column or map both price and quantity."
            )
        return values, "currency"
    if y in frame.columns:
        if looks_like_identifier(frame[y], str(y)):
            raise AnalyticsError(
                f"'{y}' looks like an identifier and cannot be used as a metric."
            )
        if _numeric_ratio(frame[y]) < 0.6:
            raise AnalyticsError(f"'{y}' is not numeric enough to aggregate.")
        return coerce_numeric(frame[y]), "number"
    raise AnalyticsError("Choose a numeric metric for the Y axis.")


def build_chart(
    frame: pd.DataFrame, mapping: dict[str, Any], spec: dict[str, Any]
) -> dict[str, Any]:
    chart_type = spec.get("type", "bar")
    aggregation = spec.get("aggregation", "sum")
    if aggregation not in {"sum", "avg", "count", "min", "max"}:
        raise AnalyticsError("Unsupported aggregation.")
    limit = int(spec.get("limit", 10))
    x = spec.get("x")
    y = spec.get("y")
    group_by = spec.get("group_by")

    if chart_type == "histogram":
        if x not in frame.columns:
            raise AnalyticsError("Choose a numeric column for the histogram.")
        if _numeric_ratio(frame[x]) < 0.6:
            raise AnalyticsError(f"'{x}' is not numeric enough for a histogram.")
        histogram = _histogram(coerce_numeric(frame[x]), x, min(limit, 20))
        if histogram is None:
            raise AnalyticsError("That column has no numeric values to plot.")
        histogram["warnings"] = []
        return histogram

    if chart_type == "scatter":
        if x not in frame.columns or y not in frame.columns:
            raise AnalyticsError("Choose numeric X and Y columns for a scatter plot.")
        for column in (x, y):
            if _numeric_ratio(frame[column]) < 0.6:
                raise AnalyticsError(f"'{column}' is not numeric enough for a scatter plot.")
        work = pd.DataFrame(
            {"x": coerce_numeric(frame[x]), "y": coerce_numeric(frame[y])}
        ).dropna()
        truncated = int(work.shape[0]) > MAX_SCATTER_POINTS
        if truncated:
            work = work.head(MAX_SCATTER_POINTS)
        return {
            "type": "scatter",
            "title": f"{y} vs {x}",
            "format": "number",
            "x_label": x,
            "y_label": y,
            "points": [
                {"x": float(row.x), "y": float(row.y)}
                for row in work.itertuples(index=False)
            ],
            "series": [],
            "total": int(work.shape[0]),
            "truncated": truncated,
            "warnings": ["Scatter plots show at most 400 points."] if truncated else [],
        }

    if x not in frame.columns:
        if chart_type in {"line", "area"} and mapping.get("date") in frame.columns:
            x = mapping["date"]
        else:
            raise AnalyticsError("Choose an X-axis column.")

    if chart_type in {"line", "area"} and _date_ratio(frame[x]) < 0.5:
        raise AnalyticsError("Line and area charts need a date column on the X axis.")
    if chart_type in {"bar", "horizontal_bar", "stacked_bar", "donut"} and _numeric_ratio(frame[x]) >= 0.9:
        raise AnalyticsError(
            "Bar and pie charts need a category or date on the X axis, not a continuous number."
        )
    if group_by and group_by not in frame.columns:
        raise AnalyticsError(f"Group column '{group_by}' is not in this dataset.")
    if group_by == x:
        raise AnalyticsError("Choose a group column different from the X axis.")
    if chart_type in {"donut", "histogram"} and group_by:
        raise AnalyticsError("Grouping is not supported for this chart type.")

    measure, value_format = _metric_values(frame, mapping, spec)
    measure = measure.astype(float)

    def aggregate(values: pd.Series) -> float:
        values = values.dropna()
        if values.empty:
            return 0.0
        if aggregation == "sum":
            return float(values.sum())
        if aggregation == "avg":
            return float(values.mean())
        if aggregation == "min":
            return float(values.min())
        if aggregation == "max":
            return float(values.max())
        return float(values.count())

    warnings: list[str] = []
    series_names: list[str] = []
    rows: list[dict[str, Any]] = []

    if chart_type in {"line", "area"}:
        dates = date_values(frame[x])
        valid = dates.notna()
        span_days = max(0, (dates[valid].max() - dates[valid].min()).days) if valid.any() else 0
        interval = spec.get("interval")
        if interval and interval not in INTERVALS:
            raise AnalyticsError(
                "Unsupported time interval. Choose Daily, Weekly, Monthly, "
                "Quarterly or Yearly."
            )
        buckets, grain, label_format = _date_bucket(dates, span_days, interval)
        work = pd.DataFrame(
            {
                "bucket": buckets,
                "value": measure,
                "group": _text(frame[group_by]).replace("", "(blank)")
                if group_by
                else "Value",
            }
        ).dropna(subset=["bucket"])
        if work.empty:
            raise AnalyticsError("There are no valid dates to plot.")
        grouped = work.groupby(["bucket", "group"])["value"].agg(aggregate).reset_index()
        pivot = grouped.pivot(index="bucket", columns="group", values="value").sort_index()
        if pivot.empty:
            raise AnalyticsError("There is no data to plot after filtering.")
        truncated = pivot.shape[0] > MAX_CHART_POINTS
        pivot = pivot.tail(MAX_CHART_POINTS)
        if group_by:
            keep = (
                pivot.sum().sort_values(ascending=False).head(5).index.tolist()
            )
            series_names = [str(name) for name in keep]
            pivot = pivot[keep]
        else:
            series_names = ["Value"]
        for index, row in pivot.iterrows():
            item: dict[str, Any] = {
                "label": pd.Timestamp(index).strftime(label_format)
            }
            for name in series_names:
                value = row.get(name)
                item[name] = 0.0 if pd.isna(value) else float(value)
            rows.append(item)
        x_label = grain.capitalize()
        y_label = "Revenue" if y == "__revenue__" else ("Rows" if aggregation == "count" else y or "Value")
        if interval:
            # The title states the bucket so a monthly chart cannot be mistaken
            # for raw daily rows.
            title = f"{interval.capitalize()} {y_label.lower()}"
        else:
            title = f"{y_label} over time"
        if truncated:
            warnings.append("Only the most recent 60 time points are shown.")
    elif chart_type in {"bar", "horizontal_bar", "stacked_bar", "donut"}:
        work = pd.DataFrame(
            {
                "x": _text(frame[x]).replace("", "(blank)"),
                "value": measure,
                "group": _text(frame[group_by]).replace("", "(blank)")
                if group_by
                else "Value",
            }
        ).dropna(subset=["x"])
        if work.empty:
            raise AnalyticsError("There is no data to plot after filtering.")
        grouped = work.groupby(["x", "group"])["value"].agg(aggregate).reset_index()
        if group_by:
            totals = grouped.groupby("x")["value"].sum().sort_values(ascending=False)
            keep = totals.head(limit).index.tolist()
            grouped = grouped.loc[grouped["x"].isin(keep)]
            series_names = [
                str(name)
                for name in grouped.groupby("group")["value"]
                .sum()
                .sort_values(ascending=False)
                .head(5)
                .index
            ]
            for label in keep:
                item: dict[str, Any] = {"label": str(label)}
                subset = grouped.loc[grouped["x"] == label]
                for name in series_names:
                    value = subset.loc[subset["group"] == name, "value"]
                    item[name] = float(value.iloc[0]) if not value.empty else 0.0
                rows.append(item)
        else:
            grouped = grouped.groupby("x")["value"].agg(aggregate)
            if chart_type == "donut" and bool((grouped < 0).any()):
                raise AnalyticsError(
                    "A donut chart cannot show negative values. Choose a bar chart instead."
                )
            if spec.get("sort") == "label_asc":
                grouped = grouped.sort_index()
            elif spec.get("sort") == "label_desc":
                grouped = grouped.sort_index(ascending=False)
            elif spec.get("sort") == "value_asc":
                grouped = grouped.sort_values(ascending=True)
            else:
                grouped = grouped.sort_values(ascending=False)
            truncated = int(grouped.size) > limit
            top = grouped.head(limit)
            rows = [{"label": str(label), "Value": float(value)} for label, value in top.items()]
            series_names = ["Value"]
            if truncated:
                warnings.append(f"Showing the top {limit} categories; the rest are omitted.")
        x_label = x
        y_label = "Revenue" if y == "__revenue__" else ("Rows" if aggregation == "count" else y or "Value")
        title = f"{y_label} by {x}"
    else:  # pragma: no cover - chart types are validated by Pydantic
        raise AnalyticsError("Unsupported chart type.")

    return {
        "type": chart_type,
        "title": title,
        "format": value_format,
        "x_label": x_label,
        "y_label": y_label,
        "rows": rows,
        "series": series_names,
        "total": float(sum(sum(row.get(name, 0) for name in series_names) for row in rows)),
        "truncated": any("Only" in warning or "Showing" in warning for warning in warnings),
        "warnings": warnings,
    }


# --- Filtered table --------------------------------------------------------


def table_page(
    frame: pd.DataFrame,
    page: int,
    page_size: int,
    sort_by: str | None,
    sort_dir: str,
) -> dict[str, Any]:
    total_rows = int(frame.shape[0])
    total_pages = max(1, (total_rows + page_size - 1) // page_size)
    page = max(1, min(page, total_pages))
    ordered = frame
    if sort_by:
        if sort_by not in frame.columns:
            raise AnalyticsError(f"Cannot sort by '{sort_by}': that column is not in this dataset.")
        series = frame[sort_by]
        if _numeric_ratio(series) >= 0.6:
            ordered = frame.assign(__sort=coerce_numeric(series))
        elif _date_ratio(series) >= 0.5:
            ordered = frame.assign(__sort=date_values(series))
        else:
            ordered = frame.assign(__sort=_text(series))
        ordered = ordered.sort_values(
            "__sort", ascending=sort_dir == "asc", na_position="last", kind="stable"
        )
    start = (page - 1) * page_size
    window = ordered.iloc[start : start + page_size]
    kinds = {
        str(name): {
            "kind": "numeric"
            if pd.api.types.is_numeric_dtype(frame[name])
            else detect_kind(frame[name], str(name))[0]
        }
        for name in frame.columns
    }
    return {
        "page": page,
        "page_size": page_size,
        "total_rows": total_rows,
        "total_pages": total_pages,
        "columns": [
            {
                "name": str(name),
                "kind": kinds.get(str(name), {}).get("kind", "text"),
            }
            for name in frame.columns
        ],
        "rows": [
            [None if is_blank(value) else str(value) for value in row]
            for row in window.itertuples(index=False, name=None)
        ],
    }


def generated_at() -> str:
    return datetime.now(timezone.utc).isoformat()
