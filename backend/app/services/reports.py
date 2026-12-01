"""Stage 5 report generation.

Every number in a report is recalculated from the selected dataset version,
the confirmed column mapping and the active filters. The deterministic
executive summary is composed from those calculated values — no paid AI API is
used and no metric is invented.

A report is a *configuration*. Saving one stores the template, sections,
version, mapping, filters and chart definitions; opening it recalculates
against the current dataset so a report never presents stale rows as fresh.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

import pandas as pd

from app.services import analytics, detection, forecasting, insights, profiling, recommendations

SECTION_ORDER = [
    "executive_summary",
    "dataset_overview",
    "kpi_cards",
    "revenue_analysis",
    "product_performance",
    "category_performance",
    "geographic_performance",
    "time_trends",
    "data_quality",
    "insights",
    "recommendations",
    "forecast",
    "data_tables",
    "methodology",
]

SECTION_LABELS = {
    "executive_summary": "Executive summary",
    "dataset_overview": "Dataset overview",
    "kpi_cards": "KPI cards",
    "revenue_analysis": "Revenue analysis",
    "product_performance": "Product performance",
    "category_performance": "Category performance",
    "geographic_performance": "Geographic performance",
    "time_trends": "Time trends",
    "data_quality": "Data quality findings",
    "insights": "Automatic insights",
    "recommendations": "Business recommendations",
    "forecast": "Forecast results",
    "data_tables": "Data tables",
    "methodology": "Methodology and limitations",
}

TEMPLATE_LABELS = {
    "executive_summary": "Executive Summary",
    "sales_performance": "Sales Performance Report",
    "data_quality": "Data Quality Report",
    "recommendations": "Business Recommendations Report",
    "forecasting": "Forecasting Report",
    "custom": "Custom Report",
}

TEMPLATE_SECTIONS = {
    "executive_summary": [
        "executive_summary",
        "dataset_overview",
        "kpi_cards",
        "time_trends",
        "insights",
        "methodology",
    ],
    "sales_performance": [
        "executive_summary",
        "dataset_overview",
        "kpi_cards",
        "revenue_analysis",
        "product_performance",
        "category_performance",
        "geographic_performance",
        "time_trends",
        "insights",
        "recommendations",
        "data_tables",
        "methodology",
    ],
    "data_quality": [
        "executive_summary",
        "dataset_overview",
        "data_quality",
        "insights",
        "recommendations",
        "methodology",
    ],
    "recommendations": [
        "executive_summary",
        "kpi_cards",
        "insights",
        "recommendations",
        "methodology",
    ],
    "forecasting": [
        "executive_summary",
        "kpi_cards",
        "time_trends",
        "forecast",
        "methodology",
    ],
    "custom": [],
}

MAX_TABLE_ROWS = 200
MAX_REPORT_ROWS = 5_000

CURRENCY_SYMBOLS = {
    "INR": "₹",
    "USD": "$",
    "EUR": "€",
    "GBP": "£",
    "AED": "AED ",
    "JPY": "¥",
}

CURRENCY_ALIASES = {"Rs.": "INR", "Rs": "INR"}


class ReportError(Exception):
    """A report request that cannot be calculated."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


# --- Formatting ------------------------------------------------------------


def group_indian(value: float, decimals: int = 0) -> str:
    """Format a number with Indian digit grouping (lakh/crore style)."""

    if value is None or not math.isfinite(float(value)):
        return "—"
    number = float(value)
    negative = number < 0
    text = f"{abs(number):.{decimals}f}"
    whole, _, fraction = text.partition(".")
    if len(whole) > 3:
        last_three = whole[-3:]
        rest = whole[:-3]
        groups: list[str] = []
        while len(rest) > 2:
            groups.insert(0, rest[-2:])
            rest = rest[:-2]
        if rest:
            groups.insert(0, rest)
        whole = ",".join(groups) + "," + last_three
    result = f"{whole}.{fraction}" if fraction else whole
    return f"-{result}" if negative else result


def format_metric(
    value: float | int | str | None,
    fmt: str = "number",
    currency: str | None = None,
    decimals: int | None = None,
) -> str:
    if value is None or value == "":
        return "—"
    if fmt == "text" or isinstance(value, str):
        return str(value)
    number = float(value)
    if not math.isfinite(number):
        return "—"
    if fmt == "percent":
        return f"{number:.{decimals if decimals is not None else 1}f}%"
    digits = decimals
    if digits is None:
        if fmt == "currency":
            digits = 0 if float(value).is_integer() else 2
        elif fmt == "number" and float(value).is_integer():
            digits = 0
        else:
            digits = 2
    text = group_indian(number, digits)
    if fmt == "currency":
        code = (currency or "").upper()
        symbol = CURRENCY_SYMBOLS.get(code)
        if symbol:
            return f"{symbol}{text}"
        if code:
            return f"{code} {text}"
        return text
    return text


def _money(value: float | None, currency: str | None) -> str:
    return format_metric(value, "currency", currency)


def _pct(value: float | None) -> str:
    return format_metric(value, "percent")


def _round(value: float | None, digits: int = 2) -> float | None:
    if value is None or not math.isfinite(float(value)):
        return None
    return round(float(value), digits)


def generated_at() -> str:
    return datetime.now(timezone.utc).isoformat()


# --- Capabilities ----------------------------------------------------------


def _numeric_columns(frame: pd.DataFrame, mapping: dict[str, Any]) -> list[str]:
    names: list[str] = []
    for role in ("revenue", "price", "quantity", "cost", "profit"):
        name = mapping.get(role)
        if name in frame.columns and name not in names:
            names.append(name)
    for name in mapping.get("numeric") or []:
        if name in frame.columns and name not in names:
            names.append(name)
    return names


def capabilities(frame: pd.DataFrame, mapping: dict[str, Any]) -> dict[str, Any]:
    """Which templates and sections the selected dataset can honestly support."""

    revenue = analytics.revenue_series(frame, mapping)
    date_column = mapping.get("date")
    has_date = date_column in frame.columns
    numeric = _numeric_columns(frame, mapping)
    roles = {role for role in analytics.ROLES if mapping.get(role)}

    template_reasons = {
        "executive_summary": (True, "Uses the overview, KPIs and automatic insights."),
        "sales_performance": (
            revenue is not None,
            "Needs a revenue column, or price and quantity columns."
            if revenue is None
            else "Revenue can be calculated from the confirmed mapping.",
        ),
        "data_quality": (True, "Uses missing values, duplicates and quality issues."),
        "recommendations": (True, "Evidence-based rules always produce findings."),
        "forecasting": (
            has_date and (revenue is not None or bool(numeric)),
            "Needs a mapped date column and at least one numeric measure."
            if not (has_date and (revenue is not None or bool(numeric)))
            else "A date column and numeric measure are available.",
        ),
        "custom": (True, "Choose any sections the dataset supports."),
    }
    section_availability: dict[str, tuple[bool, str | None]] = {
        "executive_summary": (True, None),
        "dataset_overview": (True, None),
        "kpi_cards": (bool(frame.shape[0]) or True, None),
        "revenue_analysis": (
            revenue is not None,
            None if revenue is not None else "No revenue measure is mapped.",
        ),
        "product_performance": (
            mapping.get("product") in frame.columns,
            None
            if mapping.get("product") in frame.columns
            else "No product column is mapped.",
        ),
        "category_performance": (
            mapping.get("category") in frame.columns,
            None
            if mapping.get("category") in frame.columns
            else "No category column is mapped.",
        ),
        "geographic_performance": (
            mapping.get("location") in frame.columns,
            None
            if mapping.get("location") in frame.columns
            else "No location column is mapped.",
        ),
        "time_trends": (
            has_date,
            None if has_date else "No date column is mapped.",
        ),
        "data_quality": (True, None),
        "insights": (True, None),
        "recommendations": (True, None),
        "forecast": template_reasons["forecasting"],
        "data_tables": (True, None),
        "methodology": (True, None),
    }
    sections = [
        {
            "id": section,
            "label": SECTION_LABELS[section],
            "available": section_availability[section][0],
            "reason": section_availability[section][1],
        }
        for section in SECTION_ORDER
    ]
    available = {
        section for section, (supported, _) in section_availability.items() if supported
    }
    # Derived here from the availability computed above. Calling
    # resolved_default_sections() instead would ask capabilities() for its own
    # sections and recurse forever.
    templates = [
        {
            "id": template,
            "label": TEMPLATE_LABELS[template],
            "supported": supported,
            "reason": reason,
            "default_sections": [
                section
                for section in (TEMPLATE_SECTIONS.get(template) or SECTION_ORDER)
                if section in available
            ],
        }
        for template, (supported, reason) in template_reasons.items()
    ]
    return {
        "templates": templates,
        "sections": sections,
        "roles": sorted(roles),
        "numeric_columns": numeric,
        "date_column": date_column if has_date else None,
    }


def resolved_default_sections(
    template: str, frame: pd.DataFrame, mapping: dict[str, Any]
) -> list[str]:
    available = {
        item["id"]
        for item in capabilities(frame, mapping)["sections"]
        if item["available"]
    }
    preferred = TEMPLATE_SECTIONS.get(template) or SECTION_ORDER
    return [section for section in preferred if section in available]


# --- Filters and overview --------------------------------------------------


def filter_summary(filters: dict[str, Any], mapping: dict[str, Any]) -> list[str]:
    parts: list[str] = []
    date_filter = filters.get("date")
    if date_filter:
        parts.append(
            f"{date_filter.get('column')} from {date_filter.get('start')} to {date_filter.get('end')}"
        )
    for item in filters.get("categories") or []:
        values = ", ".join(str(value) for value in item.get("values") or [])
        parts.append(f"{item.get('column')} is any of: {values}")
    for item in filters.get("numeric") or []:
        lower = item.get("min")
        upper = item.get("max")
        if lower is not None and upper is not None:
            parts.append(f"{item.get('column')} between {group_indian(float(lower), 2)} and {group_indian(float(upper), 2)}")
        elif lower is not None:
            parts.append(f"{item.get('column')} is at least {group_indian(float(lower), 2)}")
        elif upper is not None:
            parts.append(f"{item.get('column')} is at most {group_indian(float(upper), 2)}")
    return parts or ["No filters applied — the whole selected dataset version is included."]


def _date_range(frame: pd.DataFrame, mapping: dict[str, Any]) -> dict[str, str] | None:
    column = mapping.get("date")
    if column not in frame.columns:
        return None
    dates = analytics.date_values(frame[column]).dropna()
    if dates.empty:
        return None
    return {
        "column": str(column),
        "min": dates.min().date().isoformat(),
        "max": dates.max().date().isoformat(),
    }


# --- Charts ----------------------------------------------------------------


def _measure_spec(
    frame: pd.DataFrame, mapping: dict[str, Any]
) -> tuple[str, str]:
    revenue = analytics.revenue_series(frame, mapping)
    if revenue is not None:
        return "__revenue__", "sum"
    return "__count__", "count"


def _safe_chart(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    spec: dict[str, Any],
    warnings: list[str],
    title: str | None = None,
) -> dict[str, Any] | None:
    try:
        chart = analytics.build_chart(frame, mapping, spec)
    except analytics.AnalyticsError as exc:
        warnings.append(f"Chart skipped: {exc.message}")
        return None
    if title:
        chart["title"] = title
    return chart


def _charts(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    config: dict[str, Any],
    sections: list[str],
    currency: str | None,
    dataset_id: str | None,
    warnings: list[str],
) -> list[dict[str, Any]]:
    measure, aggregation = _measure_spec(frame, mapping)
    interval = config.get("interval")
    charts: list[dict[str, Any]] = []

    if "time_trends" in sections and mapping.get("date") in frame.columns:
        spec = {
            "type": "line",
            "x": mapping["date"],
            "y": measure,
            "aggregation": "sum" if measure == "__revenue__" else "count",
            "group_by": None,
            "sort": "label_asc",
            "limit": 50,
            "interval": interval,
        }
        chart = _safe_chart(frame, mapping, spec, warnings)
        if chart:
            charts.append(
                {"id": "time_trends", "title": chart["title"], "section": "time_trends", "chart": chart}
            )

    for section, role, chart_type in (
        ("product_performance", "product", "horizontal_bar"),
        ("category_performance", "category", "bar"),
        ("geographic_performance", "location", "horizontal_bar"),
    ):
        column = mapping.get(role)
        if section not in sections or column not in frame.columns:
            continue
        spec = {
            "type": chart_type,
            "x": column,
            "y": measure,
            "aggregation": aggregation,
            "group_by": None,
            "sort": "value_desc",
            "limit": 10,
        }
        chart = _safe_chart(frame, mapping, spec, warnings)
        if chart:
            charts.append({"id": section, "title": chart["title"], "section": section, "chart": chart})

    if (
        "revenue_analysis" in sections
        and measure == "__revenue__"
        and "time_trends" not in sections
    ):
        column = mapping.get("date")
        if column in frame.columns:
            spec = {
                "type": "line",
                "x": column,
                "y": "__revenue__",
                "aggregation": "sum",
                "group_by": None,
                "sort": "label_asc",
                "limit": 50,
                "interval": interval or "monthly",
            }
            chart = _safe_chart(frame, mapping, spec, warnings, title="Revenue trend")
            if chart:
                charts.append(
                    {"id": "revenue_trend", "title": chart["title"], "section": "revenue_analysis", "chart": chart}
                )

    for index, item in enumerate(config.get("charts") or []):
        spec = dict(item.get("chart") or {})
        chart = _safe_chart(frame, mapping, spec, warnings, title=item.get("title"))
        if chart:
            charts.append(
                {
                    "id": f"custom_{index}",
                    "title": item.get("title") or chart["title"],
                    "section": "custom",
                    "chart": chart,
                }
            )

    # Saved dashboards are loaded with their own mapping/filters and computed
    # against the same dataset. A deleted dashboard becomes a warning, not an
    # exception, so the rest of the report still generates.
    if dataset_id:
        from app.services import dashboards

        for dashboard_id in config.get("dashboard_ids") or []:
            try:
                saved = dashboards.get_dashboard(dataset_id, int(dashboard_id))
            except Exception:
                warnings.append(
                    f"Saved dashboard #{dashboard_id} is no longer available and was skipped."
                )
                continue
            saved_mapping = saved.get("mapping") or mapping
            try:
                dashboard_frame = analytics.apply_filters(
                    frame, saved.get("filters") or {}
                )
            except analytics.AnalyticsError:
                dashboard_frame = frame
            for widget in saved.get("widgets") or []:
                if widget.get("kind") != "chart":
                    continue
                spec = widget.get("chart")
                if not isinstance(spec, dict):
                    continue
                chart = _safe_chart(
                    dashboard_frame,
                    saved_mapping,
                    spec,
                    warnings,
                    title=widget.get("title"),
                )
                if chart:
                    charts.append(
                        {
                            "id": f"dashboard_{dashboard_id}_{widget.get('id', len(charts))}",
                            "title": widget.get("title") or chart["title"],
                            "section": "custom",
                            "chart": chart,
                        }
                    )
    return charts


# --- Tables ----------------------------------------------------------------


def _rows_table(
    frame: pd.DataFrame, columns: list[str], mapping: dict[str, Any], limit: int = MAX_TABLE_ROWS
) -> dict[str, Any]:
    rows: list[list[str | None]] = []
    for _, row in frame.head(limit).iterrows():
        item: list[str | None] = []
        for column in columns:
            value = row.get(column)
            if value is None or (isinstance(value, float) and math.isnan(value)):
                item.append(None)
            elif pd.isna(value):
                item.append(None)
            else:
                text = str(value)
                try:
                    number = float(text)
                    if number.is_integer():
                        text = str(int(number))
                except ValueError:
                    pass
                item.append(text)
        rows.append(item)
    return {
        "columns": [str(column) for column in columns],
        "rows": rows,
        "total_rows": int(frame.shape[0]),
        "shown": len(rows),
        "truncated": int(frame.shape[0]) > len(rows),
    }


def _group_table(
    frame: pd.DataFrame, mapping: dict[str, Any], column: str
) -> dict[str, Any] | None:
    if column not in frame.columns:
        return None
    revenue = analytics.revenue_series(frame, mapping)
    measure = revenue if revenue is not None else pd.Series(1.0, index=frame.index)
    label = "Revenue" if revenue is not None else "Rows"
    work = pd.DataFrame(
        {"group": analytics._text(frame[column]), "value": measure}  # noqa: SLF001
    )
    work = work.loc[(work["group"] != "") & work["value"].notna()]
    if work.empty:
        return None
    totals = work.groupby("group")["value"].sum().sort_values(ascending=False)
    total = float(totals.sum())
    rows = [
        [
            str(name),
            round(float(value), 2),
            round(float(value) / total * 100, 2) if total else 0.0,
        ]
        for name, value in totals.head(50).items()
    ]
    return {
        "columns": [str(column), label, "Share (%)"],
        "rows": rows,
        "total_rows": int(totals.size),
        "shown": len(rows),
        "truncated": int(totals.size) > len(rows),
        "measure": label,
    }


def _time_table(
    frame: pd.DataFrame, mapping: dict[str, Any], interval: str | None
) -> dict[str, Any] | None:
    column = mapping.get("date")
    if column not in frame.columns:
        return None
    revenue = analytics.revenue_series(frame, mapping)
    measure = revenue if revenue is not None else pd.Series(1.0, index=frame.index)
    label = "Revenue" if revenue is not None else "Rows"
    dates = analytics.date_values(frame[column])
    valid = dates.notna()
    if not valid.any():
        return None
    span_days = max(0, (dates[valid].max() - dates[valid].min()).days)
    buckets, _, label_format = analytics._date_bucket(  # noqa: SLF001
        dates, span_days, interval
    )
    work = pd.DataFrame({"bucket": buckets[valid], "value": measure[valid]}).dropna()
    if work.empty:
        return None
    grouped = work.groupby("bucket")["value"].sum().sort_index()
    rows = [
        [pd.Timestamp(index).strftime(label_format), round(float(value), 2)]
        for index, value in grouped.items()
    ]
    return {
        "columns": ["Period", label],
        "rows": rows,
        "total_rows": len(rows),
        "shown": len(rows),
        "truncated": False,
        "measure": label,
    }


# --- Forecast --------------------------------------------------------------


def _forecast(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    config: dict[str, Any],
) -> dict[str, Any] | None:
    settings = config.get("forecast") or {}
    column = mapping.get("date")
    if column not in frame.columns:
        return None
    target = settings.get("target_column")
    work = frame
    target_format = "number"
    label = target
    if not target or target not in frame.columns:
        revenue_column = mapping.get("revenue")
        if revenue_column in frame.columns:
            target = revenue_column
            label = revenue_column
            target_format = "currency"
        else:
            revenue = analytics.revenue_series(frame, mapping)
            if revenue is not None:
                work = frame.assign(__report_metric__=revenue)
                target = "__report_metric__"
                label = "Revenue"
                target_format = "currency"
            else:
                numeric = _numeric_columns(frame, mapping)
                if not numeric:
                    return None
                target = numeric[0]
                label = target
    elif target in {
        mapping.get(role) for role in analytics.MONETARY_ROLES
    }:
        target_format = "currency"

    try:
        result = forecasting.forecast(
            work,
            mapping,
            date_column=str(column),
            target_column=str(target),
            frequency=str(settings.get("frequency") or "week"),
            horizon=int(settings.get("horizon") or 8),
            aggregation="sum",
            currency=currency,
        )
    except forecasting.ForecastError as exc:
        return {"status": "error", "message": exc.message, "target_label": label}
    result["target_label"] = label
    result["target_format"] = target_format
    return result


# --- Data quality ----------------------------------------------------------


def _data_quality(frame: pd.DataFrame) -> dict[str, Any]:
    profile = profiling.profile_dataset(frame)
    summary = profile["summary"]
    columns = [
        {
            "name": column["name"],
            "kind": column.get("kind"),
            "missing_count": column.get("missing_count", 0),
            "missing_pct": column.get("missing_pct", 0),
            "unique_count": column.get("unique_count", 0),
            "whitespace_issues": column.get("whitespace_issues", 0),
        }
        for column in profile["columns"]
        if column.get("missing_count", 0) or column.get("whitespace_issues", 0)
    ]
    # Structural quality comes from the profiling heuristic. Business anomalies
    # are reported separately so a perfect structural score cannot be mistaken
    # for commercially valid data.
    business_anomalies: list[str] = []
    flagged_observations = 0
    anomaly_columns: set[str] = set()
    for column in frame.columns:
        series = frame[column]
        kind, detail = detection.detect_kind(series, str(column))
        if kind != "numeric" or detail.get("identifier_like"):
            numbers_series, invalid = detection.to_numeric_series(series)
            valid_ratio = (
                float(numbers_series.notna().sum()) / float(len(series))
                if len(series)
                else 0.0
            )
            if valid_ratio < 0.6 or detection.looks_like_identifier(series, str(column)):
                continue
            numbers = numbers_series.dropna()
        else:
            numbers_series, invalid = detection.to_numeric_series(series)
            numbers = numbers_series.dropna()
        if numbers.empty:
            continue
        zeros = int((numbers == 0).sum())
        negatives = int((numbers < 0).sum())
        if zeros:
            business_anomalies.append(
                f"{zeros} zero value(s) in {column} need business review (flagged value(s), not necessarily unique rows)"
            )
            flagged_observations += zeros
            anomaly_columns.add(str(column))
        if negatives:
            business_anomalies.append(
                f"{negatives} negative value(s) in {column} need business review"
            )
            flagged_observations += negatives
            anomaly_columns.add(str(column))
        if len(numbers) >= 8:
            q1 = float(numbers.quantile(0.25))
            q3 = float(numbers.quantile(0.75))
            upper = q3 + 1.5 * (q3 - q1)
            lower = q1 - 1.5 * (q3 - q1)
            extremes = int(((numbers < lower) | (numbers > upper)).sum())
            if extremes:
                business_anomalies.append(
                    f"{extremes} potential outlier value(s) in {column} may need review (1.5 × IQR rule)"
                )
                flagged_observations += extremes
                anomaly_columns.add(str(column))
    return {
        "rows": summary["rows"],
        "columns": summary["columns"],
        "missing_cells": summary["missing_cells"],
        "missing_pct": summary["missing_pct"],
        "duplicate_rows": summary["duplicate_rows"],
        "duplicate_pct": round(
            summary["duplicate_rows"] / summary["rows"] * 100, 2
        )
        if summary["rows"]
        else 0.0,
        "quality_score": summary["quality_score"],
        "structural_quality_score": summary["quality_score"],
        "quality_label": summary["quality_label"],
        "issues": summary["issues"],
        "problem_columns": columns,
        "business_anomalies": business_anomalies,
        "business_anomaly_count": flagged_observations,
        "business_anomaly_columns": len(anomaly_columns),
    }


# --- Executive summary -----------------------------------------------------


def _executive_summary(
    *,
    config: dict[str, Any],
    dataset: dict[str, Any],
    version_label: str,
    total_rows: int,
    filtered_rows: int,
    kpis: list[dict[str, Any]],
    insights_items: list[dict[str, Any]],
    recommendation_items: list[dict[str, Any]],
    quality: dict[str, Any] | None,
    forecast_result: dict[str, Any] | None,
    chart_items: list[dict[str, Any]],
    currency: str | None,
) -> dict[str, Any]:
    paragraphs: list[str] = []
    highlights: list[dict[str, Any]] = []

    scope = (
        f"{dataset.get('filename', 'The dataset')} ({version_label.lower()}) was analysed for this report. "
        f"{group_indian(filtered_rows)} rows and {group_indian(dataset.get('columns', 0))} columns are in scope"
    )
    if filtered_rows != total_rows:
        scope += f" after filters, from {group_indian(total_rows)} rows in the selected version."
    else:
        scope += "."
    paragraphs.append(scope)

    kpi_map = {str(kpi.get("id")): kpi for kpi in kpis}
    revenue = kpi_map.get("revenue")
    orders = kpi_map.get("orders")
    growth = kpi_map.get("growth")
    business_parts: list[str] = []
    if revenue:
        highlights.append(
            {
                "label": "Total revenue",
                "value": revenue.get("value"),
                "format": "currency",
            }
        )
        text = f"Total revenue was {_money(float(revenue['value']), currency)}"
        if orders:
            text += f" across {group_indian(int(orders['value']))} orders"
            highlights.append(
                {
                    "label": "Orders",
                    "value": orders.get("value"),
                    "format": "number",
                }
            )
        business_parts.append(text + ".")
        if growth and growth.get("change") is not None:
            business_parts.append(
                f"Revenue {('grew' if float(growth['change']) >= 0 else 'fell')} "
                f"{_pct(abs(float(growth['change'])))} {growth.get('comparison', '')}.".strip()
            )
            highlights.append(
                {
                    "label": "Revenue growth",
                    "value": growth.get("change"),
                    "format": "percent",
                }
            )
        for label, key in (
            ("Top product", "top_product"),
            ("Best category", "top_category"),
            ("Top location", "top_location"),
        ):
            kpi = kpi_map.get(key)
            if kpi:
                business_parts.append(f"{label}: {kpi['value']}.")
        top_product = kpi_map.get("top_product")
        if top_product:
            highlights.append(
                {
                    "label": "Top product",
                    "value": top_product.get("value"),
                    "format": "text",
                }
            )
    elif kpis:
        first = kpis[0]
        business_parts.append(
            f"The headline measure is {first['label']}: "
            f"{format_metric(first['value'], first['format'], currency)}."
        )
        highlights.append(
            {"label": first["label"], "value": first["value"], "format": first["format"]}
        )
    else:
        business_parts.append(
            "No revenue or numeric business measure is mapped, so this report describes "
            "the data rather than making commercial claims."
        )
    paragraphs.append(" ".join(business_parts))

    if chart_items:
        paragraphs.append(
            f"{len(chart_items)} chart{'s' if len(chart_items) != 1 else ''} in this report "
            "were calculated from the filtered rows."
        )

    if quality:
        paragraphs.append(
            f"Structural data quality scores "
            f"{quality.get('structural_quality_score', quality['quality_score'])}/100 "
            f"({quality['quality_label']}) with {group_indian(quality['missing_cells'])} missing cells and "
            f"{group_indian(quality['duplicate_rows'])} duplicate rows."
        )
        if quality.get("business_anomaly_count"):
            paragraphs.append(
                f"Potential business anomalies requiring review: "
                f"{group_indian(quality['business_anomaly_count'])} flagged value(s) across "
                f"{quality.get('business_anomaly_columns', 0)} column(s)."
            )
        highlights.append(
            {
                "label": "Quality score",
                "value": quality["quality_score"],
                "format": "number",
            }
        )

    if insights_items:
        paragraphs.append(
            f"Automatic analysis produced {len(insights_items)} finding"
            f"{'s' if len(insights_items) != 1 else ''}. "
            f"The first is: {insights_items[0]['title']}."
        )

    if recommendation_items:
        high = sum(1 for item in recommendation_items if item.get("priority") == "high")
        paragraphs.append(
            f"{len(recommendation_items)} recommendation"
            f"{'s' if len(recommendation_items) != 1 else ''} follow from the evidence"
            + (f", {high} of them high priority." if high else ".")
        )

    if forecast_result and forecast_result.get("status") == "ok":
        points = forecast_result.get("forecast") or []
        if points:
            fmt = forecast_result.get("target_format", "number")
            paragraphs.append(
                f"The {forecast_result.get('frequency_label', 'forecast').lower()} forecast "
                f"projects {forecast_result.get('target_label', 'the target')} of "
                f"{format_metric(points[-1].get('value'), fmt, currency)} for "
                f"{points[-1].get('label')}, based on "
                f"{forecast_result.get('available_points')} historical periods."
            )
            highlights.append(
                {
                    "label": f"Forecast · {points[-1].get('label')}",
                    "value": points[-1].get("value"),
                    "format": fmt,
                }
            )
    elif forecast_result and forecast_result.get("status") == "insufficient_data":
        paragraphs.append(
            "A forecast was requested but there is not enough history to make an "
            "honest projection; no forecast value is shown."
        )

    if config.get("description"):
        paragraphs.insert(
            0,
            f"Purpose: {config['description'].strip()}",
        )

    return {"paragraphs": paragraphs, "highlights": highlights}


# --- Main generation -------------------------------------------------------


def resolve_sections(
    config: dict[str, Any], frame: pd.DataFrame, mapping: dict[str, Any]
) -> tuple[list[str], list[str]]:
    """Return the requested sections in display order plus warnings."""

    available = {
        item["id"]
        for item in capabilities(frame, mapping)["sections"]
        if item["available"]
    }
    requested = [str(section) for section in config.get("sections") or []]
    if not requested:
        requested = TEMPLATE_SECTIONS.get(str(config.get("template")), [])
    if not requested:
        requested = [section for section in SECTION_ORDER if section in available]
    warnings: list[str] = []
    sections: list[str] = []
    for section in SECTION_ORDER:
        if section in requested and section in available:
            sections.append(section)
        elif section in requested:
            warnings.append(
                f"The {SECTION_LABELS[section].lower()} section was skipped because the "
                "selected dataset does not support it."
            )
    if not sections:
        sections = ["executive_summary", "dataset_overview", "methodology"]
    return sections, warnings


def generate_report(
    *,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    config: dict[str, Any],
    dataset: dict[str, Any],
    dataset_id: str | None,
    saved_id: int | None = None,
    reviews: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Calculate every selected section from the dataset."""

    version = config.get("version") or "cleaned"
    version_label = "Original upload" if version == "original" else "Cleaned data"
    sections, warnings = resolve_sections(config, frame, mapping)
    filtered = analytics.apply_filters(frame, config.get("filters") or {})
    section_set = set(sections)

    kpis = analytics.compute_kpis(filtered, mapping, currency) if "kpi_cards" in section_set else []
    quality = _data_quality(filtered) if "data_quality" in section_set else None

    insight_items: list[dict[str, Any]] = []
    if "insights" in section_set and not filtered.empty:
        insight_items = insights.generate_insights(filtered, mapping, currency)["insights"]
    recommendation_items: list[dict[str, Any]] = []
    if "recommendations" in section_set:
        recommendation_items = recommendations.build_recommendations(
            filtered, mapping, currency, reviews
        )

    chart_items = _charts(
        filtered,
        mapping,
        config,
        sections,
        currency,
        dataset_id,
        warnings,
    )

    forecast_result = (
        _forecast(filtered, mapping, currency, config) if "forecast" in section_set else None
    )

    revenue = analytics.revenue_series(filtered, mapping)
    revenue_analysis = None
    if "revenue_analysis" in section_set and revenue is not None:
        kpi_list = kpis or analytics.compute_kpis(filtered, mapping, currency)
        kpi_map = {str(item.get("id")): item for item in kpi_list}
        revenue_analysis = {
            "total": _round(float(revenue.sum(skipna=True))),
            "growth": _round(kpi_map.get("growth", {}).get("change")),
            "comparison": kpi_map.get("growth", {}).get("comparison"),
            "orders": kpi_map.get("orders", {}).get("value"),
            "average_order_value": _round(kpi_map.get("aov", {}).get("value")),
        }

    tables: dict[str, Any] = {}
    if "data_tables" in section_set:
        tables["filtered"] = _rows_table(filtered, list(filtered.columns)[:30], mapping)
        for name, role in (
            ("product", "product"),
            ("category", "category"),
            ("location", "location"),
        ):
            column = mapping.get(role)
            if column in filtered.columns:
                table = _group_table(filtered, mapping, str(column))
                if table:
                    tables[name] = table
        time_table = _time_table(filtered, mapping, config.get("interval"))
        if time_table:
            tables["time"] = time_table

    overview = {
        "filename": dataset.get("filename"),
        "file_type": dataset.get("file_type"),
        "uploaded_at": dataset.get("uploaded_at"),
        "version": version,
        "version_label": version_label,
        "rows": int(filtered.shape[0]),
        "total_rows": int(frame.shape[0]),
        "columns": int(frame.shape[1]),
        "filtered_rows": int(filtered.shape[0]),
        "date_range": _date_range(filtered, mapping),
        "mapped_roles": {
            role: mapping.get(role)
            for role in analytics.ROLES
            if mapping.get(role)
        },
        "currency": currency,
    }

    executive = (
        _executive_summary(
            config=config,
            dataset={**dataset, "columns": int(frame.shape[1])},
            version_label=version_label,
            total_rows=int(frame.shape[0]),
            filtered_rows=int(filtered.shape[0]),
            kpis=kpis,
            insights_items=insight_items,
            recommendation_items=recommendation_items,
            quality=quality,
            forecast_result=forecast_result,
            chart_items=chart_items,
            currency=currency,
        )
        if "executive_summary" in section_set
        else {"paragraphs": [], "highlights": []}
    )

    methodology = {
        "text": [
            "All values are calculated with pandas from the selected dataset version, the "
            "confirmed column mapping and the active filters.",
            "Revenue is the mapped revenue column, or price × quantity when both are mapped. "
            "It is never inferred from a price column alone.",
            "Orders are distinct non-empty order identifiers, unless 'each row is one order' "
            "was explicitly confirmed.",
            "Growth compares the latest half of the date range with the immediately preceding "
            "period of equal length; exact period boundaries are shown in the KPI definition.",
            "Data quality is a transparent heuristic over missing cells, duplicate rows, "
            "whitespace and inconsistent labels — not a statistical guarantee. "
            "Structural quality and potential business anomalies are reported separately. "
            "Potential outliers use 1.5 × IQR; recommendations separately flag extreme "
            "outliers using 3 × IQR.",
            "Charts aggregate the filtered rows in the backend; no SQL or browser code is "
            "executed against the dataset.",
            "Missing-value replacement strategies are applied during cleaning and recorded in "
            "the dataset history; reports calculate from the selected version exactly as stored.",
        ],
        "limitations": [
            "Reports describe the selected data only. They do not include external market, "
            "competitor or seasonality data.",
            "Predictions are linear-trend forecasts with optional day-of-week or month-of-year "
            "seasonality and holdout validation; they are not guarantees.",
            "Recommendations are rule-based and bounded to the strongest evidence. They do not "
            "estimate causal impact.",
            "Missing periods are not filled with zero; a gap in the source data remains a gap "
            "in the chart.",
            "Saved reports recalculate against the current dataset version when opened. They are "
            "not frozen snapshots unless the underlying dataset is unchanged.",
        ],
    }

    filter_parts = filter_summary(config.get("filters") or {}, mapping)
    return {
        "report": {
            "id": saved_id,
            "title": config.get("title"),
            "description": config.get("description") or "",
            "template": config.get("template") or "custom",
            "template_label": TEMPLATE_LABELS.get(
                str(config.get("template")), "Custom Report"
            ),
            "version": version,
            "version_label": version_label,
            "dataset_id": dataset_id,
            "dataset": dataset,
            "dataset_available": True,
            "currency": currency,
            "filters": config.get("filters") or {},
            "filter_summary": filter_parts,
            "generated_at": generated_at(),
            "calculation_mode": "live",
            "interval": config.get("interval"),
        },
        "sections": [
            {"id": section, "label": SECTION_LABELS[section]} for section in sections
        ],
        "executive_summary": executive,
        "dataset_overview": overview,
        "kpis": kpis,
        "revenue_analysis": revenue_analysis,
        "charts": chart_items,
        "insights": insight_items,
        "recommendations": recommendation_items,
        "forecast": forecast_result,
        "data_quality": quality,
        "tables": tables,
        "methodology": methodology,
        "warnings": warnings,
    }
