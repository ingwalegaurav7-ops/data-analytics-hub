"""Stage 4.4 generated dashboards.

Dashboards are built from the same deterministic pandas calculations used by
the analytics page. The generator picks a small, explainable set of KPI cards
and chart definitions from the confirmed mapping; the browser can rename,
reorder, hide, resize and change chart types, then save the result locally.

No AI provider is involved, and no uploaded rows leave the backend. Every KPI
and chart is recalculated against the selected dataset version when the
dashboard is opened, so a saved dashboard never shows stale numbers.
"""

from __future__ import annotations

import json
import logging
import math
import re
from datetime import datetime, timezone
from typing import Any

import pandas as pd

from app.core.config import get_settings
from app.core.session import current_session_or_anonymous
from app.schemas.dashboards import DashboardWidget
from app.services import analytics, database

logger = logging.getLogger(__name__)

MAX_GENERATED_CHARTS = 4
MAX_GENERATED_KPIS = 4
_KPI_PRIORITY = (
    "revenue",
    "growth",
    "margin",
    "orders",
    "customers",
    "profit",
    "units",
    "top_product",
    "top_category",
    "top_location",
)

# Words in a written brief that point at a metric. Matching is a plain
# keyword check — deterministic, explainable and with no AI provider.
_KPI_HINTS: dict[str, tuple[str, ...]] = {
    "revenue": ("revenue", "sales", "income", "turnover"),
    "profit": ("profit", "earnings", "margin"),
    "margin": ("margin", "profitability"),
    "growth": ("growth", "grow", "trend", "change"),
    "orders": ("order", "transaction", "sale count"),
    "customers": ("customer", "client", "buyer"),
    "units": ("unit", "quantity", "volume", "items sold"),
    "top_product": ("product", "item", "sku", "best seller"),
    "top_category": ("category", "categories", "segment"),
    "top_location": ("location", "city", "cities", "region", "market"),
}

# "top 5 products" in a brief limits the grouped charts to that many rows.
_TOP_N = re.compile(r"\btop\s+(\d{1,2})\b")

_DIMENSION_HINTS: tuple[tuple[str, tuple[str, ...]], ...] = (
    (
        "trend",
        ("trend", "over time", "monthly", "month", "weekly", "week", "daily", "timeline"),
    ),
    ("product", ("product", "item", "sku", "best seller")),
    ("category", ("category", "categories", "segment")),
    ("location", ("location", "city", "cities", "region", "country", "market")),
)


class DashboardError(Exception):
    """A dashboard request that cannot be calculated or saved."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _isolation_enabled() -> bool:
    return get_settings().session_isolation_enabled


def _current_session() -> str:
    return current_session_or_anonymous()



def _measure(
    mapping: dict[str, Any], frame: pd.DataFrame, prefer_profit: bool = False
) -> tuple[str, str]:
    """Profit or revenue when calculable, otherwise honest row counts."""

    if prefer_profit:
        profit_column = mapping.get("profit")
        if profit_column in frame.columns:
            return str(profit_column), "sum"
    if analytics.revenue_series(frame, mapping) is not None:
        return "__revenue__", "sum"
    return "__count__", "count"


def _chart_spec(
    *,
    kind: str,
    x: str,
    y: str,
    aggregation: str,
    limit: int = 10,
) -> dict[str, Any]:
    return {
        "type": kind,
        "x": x,
        "y": y,
        "aggregation": aggregation,
        "group_by": None,
        "sort": "value_desc",
        "limit": limit,
    }


def _focus_limit(description: str | None) -> int | None:
    """Read an explicit "top N" from the brief, bounded by the API limits."""

    match = _TOP_N.search(description or "")
    if not match:
        return None
    return max(1, min(50, int(match.group(1))))


def _generated_chart_specs(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    prefer_profit: bool = False,
    description: str | None = None,
) -> list[dict[str, Any]]:
    specs: list[dict[str, Any]] = []
    y, aggregation = _measure(mapping, frame, prefer_profit)
    measure_label = "Revenue" if y == "__revenue__" else ("Rows" if y == "__count__" else str(y))
    focus_limit = _focus_limit(description)

    date_column = mapping.get("date")
    if date_column in frame.columns:
        specs.append(
            {
                "id": "trend",
                "title": f"{measure_label} over time",
                "spec": _chart_spec(
                    kind="area" if y == "__revenue__" else "line",
                    x=date_column,
                    y=y,
                    aggregation=aggregation,
                    limit=30,
                ),
            }
        )

    for role, widget_id, chart_type, limit in (
        ("category", "category", "donut" if y == "__revenue__" else "bar", 8),
        ("product", "product", "horizontal_bar", 8),
        ("location", "location", "horizontal_bar", 8),
    ):
        column = mapping.get(role)
        if column not in frame.columns:
            continue
        specs.append(
            {
                "id": widget_id,
                "title": f"{measure_label} by {column}",
                "spec": _chart_spec(
                    kind=chart_type,
                    x=column,
                    y=y,
                    aggregation=aggregation,
                    limit=focus_limit or limit,
                ),
            }
        )

    numeric_column = None
    for name in list(mapping.get("numeric") or []) + [
        mapping.get(role) for role in ("revenue", "price", "quantity", "profit", "cost")
    ]:
        if name and name in frame.columns:
            numeric_column = name
            break
    if numeric_column:
        specs.append(
            {
                "id": "distribution",
                "title": f"Distribution of {numeric_column}",
                "spec": _chart_spec(
                    kind="histogram",
                    x=numeric_column,
                    y="__count__",
                    aggregation="count",
                    limit=12,
                ),
            }
        )

    _sort_specs_by_focus(specs, description)
    return specs[:MAX_GENERATED_CHARTS]


def _focus(description: str | None) -> tuple[list[str], list[str], bool]:
    """Turn a written brief into KPI ids, chart dimensions and a measure hint."""

    text = " ".join((description or "").lower().split())
    kpis = [
        kpi_id
        for kpi_id, hints in _KPI_HINTS.items()
        if any(hint in text for hint in hints)
    ]
    dimensions = [
        dimension
        for dimension, hints in _DIMENSION_HINTS
        if any(hint in text for hint in hints)
    ]
    prefer_profit = any(
        hint in text for hint in ("profit", "margin", "earning")
    )
    return kpis, dimensions, prefer_profit


def _sort_specs_by_focus(
    specs: list[dict[str, Any]], description: str | None
) -> None:
    """Put the charts the brief mentions first, keeping the rest as fallback."""

    _, dimensions, _ = _focus(description)
    if not dimensions:
        return
    order = {dimension: index for index, dimension in enumerate(dimensions)}
    specs.sort(key=lambda entry: order.get(str(entry["id"]), len(order)))


def _concise_name(text: str, filename: str) -> str:
    """A short title derived from the brief, never a truncated sentence."""

    lower = text.lower()
    if "sales" in lower and ("performance" in lower or "overview" in lower):
        return "Sales performance dashboard"

    kpis, dimensions, prefer_profit = _focus(text)
    if prefer_profit and "profit" in kpis:
        measure = "Profit"
    elif "revenue" in kpis or "sales" in lower:
        measure = "Revenue"
    else:
        measure = None
    dimension = dimensions[0] if dimensions else None
    label = {
        "trend": "time",
        "product": "product",
        "category": "category",
        "location": "location",
    }.get(dimension or "", None)

    if measure and label:
        return f"{measure} by {label} dashboard"[:80]
    if measure:
        return f"{measure} dashboard"[:80]
    if label:
        return f"Sales by {label} dashboard"[:80]
    return _suggest_name(filename)


def suggest_name(description: str | None, filename: str) -> str:
    """Use a short written brief as the draft name, otherwise summarise it."""

    text = " ".join((description or "").strip().split()).rstrip(".")
    if not text:
        return _suggest_name(filename)
    # Short briefs are already titles ("Profit by product"); long sentences are
    # descriptions and must not leak into the dashboard title.
    if len(text) <= 48 and len(text.split()) <= 7:
        return text[:80]
    return _concise_name(text, filename)


def generate_dashboard(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    description: str | None = None,
) -> dict[str, Any]:
    """Choose KPI and chart widgets that this dataset can actually support."""

    widgets: list[dict[str, Any]] = []
    preferred_kpis, _, prefer_profit = _focus(description)

    kpis = analytics.compute_kpis(frame, mapping, currency)
    by_id = {str(kpi["id"]): kpi for kpi in kpis}
    chosen: list[str] = []
    for kpi_id in [*preferred_kpis, *_KPI_PRIORITY]:
        if kpi_id in by_id and kpi_id not in chosen:
            chosen.append(kpi_id)
        if len(chosen) >= MAX_GENERATED_KPIS:
            break
    if len(chosen) < MAX_GENERATED_KPIS:
        for kpi in kpis:
            kpi_id = str(kpi["id"])
            if kpi_id == "rows" or kpi_id in chosen:
                continue
            chosen.append(kpi_id)
            if len(chosen) >= MAX_GENERATED_KPIS:
                break

    for kpi_id in chosen:
        kpi = by_id[kpi_id]
        widgets.append(
            {
                "id": f"kpi:{kpi_id}",
                "kind": "kpi",
                "title": str(kpi["label"]),
                "visible": True,
                "width": "half",
                "kpi_id": kpi_id,
                "chart": None,
            }
        )

    for entry in _generated_chart_specs(
        frame, mapping, prefer_profit, description
    ):
        try:
            chart = analytics.build_chart(frame, mapping, entry["spec"])
        except analytics.AnalyticsError as exc:
            # A mapping can suggest a chart the selected frame cannot draw.
            # Generation skips it instead of failing the whole dashboard.
            logger.info("Skipping generated chart %s: %s", entry["id"], exc.message)
            continue
        widgets.append(
            {
                "id": f"chart:{entry['id']}",
                "kind": "chart",
                "title": str(chart.get("title") or entry["title"]),
                "visible": True,
                "width": "full" if entry["id"] == "trend" else "half",
                "kpi_id": None,
                "chart": entry["spec"],
            }
        )

    return {"widgets": widgets}


def _aggregate_series(
    series: pd.Series, aggregation: str, label: str, source: str
) -> tuple[float | int, str, str]:
    """Apply one allowlisted aggregation and describe it in plain language."""

    if aggregation == "sum":
        value = float(series.sum(skipna=True))
        title = "Total revenue" if label == "Revenue" else f"Total {label}"
        definition = f"Sum of {source}."
    elif aggregation == "avg":
        value = float(series.mean(skipna=True)) if series.notna().any() else 0.0
        title = "Average revenue" if label == "Revenue" else f"Average {label}"
        definition = f"Mean of {source}."
    elif aggregation == "min":
        value = float(series.min(skipna=True)) if series.notna().any() else 0.0
        title = f"Minimum {label}"
        definition = f"Minimum of {source}."
    elif aggregation == "max":
        value = float(series.max(skipna=True)) if series.notna().any() else 0.0
        title = f"Maximum {label}"
        definition = f"Maximum of {source}."
    else:
        raise DashboardError("Unknown KPI aggregation.")
    if not math.isfinite(float(value)):
        raise DashboardError("That KPI cannot be calculated from this data.")
    return round(float(value), 2), title, definition


def compute_custom_kpi(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    spec: dict[str, Any],
) -> dict[str, Any]:
    """Calculate a user-configured KPI with a validated column and aggregation."""

    aggregation = str(spec.get("aggregation") or "sum")
    column = spec.get("column")
    output_format = str(spec.get("format") or "number")
    decimals = int(spec.get("decimals") or 0)

    if column in (None, "", "__count__"):
        if aggregation in ("sum", "count"):
            return {
                "id": "custom",
                "label": "Rows",
                "value": int(frame.shape[0]),
                "format": output_format,
                "definition": "Number of rows in the current selection.",
                "decimals": decimals,
            }
        raise DashboardError("Choose a column for this KPI aggregation.")

    if column == "__revenue__":
        series = analytics.revenue_series(frame, mapping)
        if series is None:
            raise DashboardError(
                "Revenue cannot be calculated from the mapped price and quantity columns."
            )
        value, label, definition = _aggregate_series(
            series, aggregation, "Revenue", "Price × Quantity"
        )
    else:
        if column not in frame.columns:
            raise DashboardError(
                f"Column '{column}' is not in this dataset version."
            )
        if aggregation == "distinct":
            text = frame[column].astype("string").str.strip()
            clean = text.mask(text.isna() | (text == ""))
            value = int(clean.nunique())
            label = f"Distinct {column}"
            definition = f"Distinct non-empty values in '{column}'."
        elif aggregation == "count":
            value = int(frame[column].notna().sum())
            label = f"Count of {column}"
            definition = f"Non-empty values in '{column}'."
        else:
            series = analytics.coerce_numeric(frame[column])
            if int(series.notna().sum()) == 0:
                raise DashboardError(
                    f"'{column}' has no numeric values to aggregate."
                )
            value, label, definition = _aggregate_series(
                series,
                aggregation,
                str(column),
                f"'{column}', excluding non-numeric cells",
            )

    return {
        "id": "custom",
        "label": label,
        "value": value,
        "format": output_format,
        "definition": definition,
        "decimals": decimals,
    }


def compute_widgets(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    widgets: list[dict[str, Any]],
    currency: str | None,
) -> list[dict[str, Any]]:
    """Add current calculated values to each widget definition.

    A chart that no longer works (for example after cleaning changed a column)
    is returned with an error message so the rest of the dashboard still
    renders. KPI cards that are no longer produced are marked the same way.
    """

    needs_kpis = any(widget.get("kind") == "kpi" for widget in widgets)
    kpi_map: dict[str, dict[str, Any]] = {}
    if needs_kpis:
        kpi_map = {
            str(kpi["id"]): kpi
            for kpi in analytics.compute_kpis(frame, mapping, currency)
        }

    computed: list[dict[str, Any]] = []
    for raw in widgets:
        config = dict(raw)
        entry: dict[str, Any] = {
            "config": config,
            "kpi": None,
            "chart": None,
            "error": None,
        }
        if config.get("kind") == "kpi":
            spec = config.get("kpi")
            if isinstance(spec, dict):
                try:
                    entry["kpi"] = compute_custom_kpi(frame, mapping, spec)
                except DashboardError as exc:
                    entry["error"] = exc.message
                except Exception:  # pragma: no cover - defensive
                    logger.exception("Custom KPI failed")
                    entry["error"] = (
                        "This KPI could not be calculated. Check the metric and "
                        "aggregation."
                    )
            else:
                kpi = kpi_map.get(str(config.get("kpi_id")))
                if kpi is None:
                    entry["error"] = (
                        "This KPI is not produced for the current dataset version. "
                        "Remove the card or review the column mappings."
                    )
                else:
                    entry["kpi"] = kpi
        else:
            spec = config.get("chart")
            if not isinstance(spec, dict):
                entry["error"] = "This widget has no chart definition."
            else:
                try:
                    entry["chart"] = analytics.build_chart(frame, mapping, spec)
                except analytics.AnalyticsError as exc:
                    entry["error"] = exc.message
                except Exception:  # pragma: no cover - defensive
                    logger.exception("Dashboard chart failed")
                    entry["error"] = "This chart could not be calculated. Try another chart type."
        computed.append(entry)
    return computed


def _suggest_name(filename: str) -> str:
    stem = filename.rsplit(".", 1)[0].strip() or filename
    return f"{stem} dashboard"[:80]


def generated_payload(
    dataset_id: str,
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    widgets: list[dict[str, Any]],
    currency: str | None,
    *,
    name: str | None,
    filename: str,
) -> dict[str, Any]:
    computed = compute_widgets(frame, mapping, widgets, currency)
    return {
        "saved": False,
        "name": (name or "").strip() or _suggest_name(filename),
        "widgets": computed,
        "dataset_id": dataset_id,
        "currency": currency,
        "total_rows": int(frame.shape[0]),
        "generated_at": _now(),
    }


# --- Persistence -----------------------------------------------------------


def _widgets_from_json(raw: str) -> list[dict[str, Any]]:
    try:
        items = json.loads(raw)
        if not isinstance(items, list):
            raise ValueError("widgets must be a list")
        validated = [DashboardWidget.model_validate(item).model_dump() for item in items]
    except Exception as exc:
        raise DashboardError(
            "This saved dashboard is unreadable. Delete it and generate a new one."
        ) from exc
    if not validated:
        raise DashboardError("This saved dashboard has no widgets.")
    return validated


def _summary(row) -> dict[str, Any]:
    try:
        widgets = json.loads(row["widgets_json"])
        widget_count = len(widgets) if isinstance(widgets, list) else 0
    except (TypeError, ValueError):
        widget_count = 0
    return {
        "id": int(row["id"]),
        "dataset_id": row["dataset_id"],
        "name": row["name"],
        "version": row["version"],
        "widget_count": widget_count,
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def save_dashboard(
    *,
    dataset_id: str,
    name: str,
    version: str,
    mapping: dict[str, Any],
    filters: dict[str, Any],
    widgets: list[dict[str, Any]],
) -> int:
    clean_name = name.strip()
    if not clean_name:
        raise DashboardError("Give this dashboard a name before saving it.")
    created = _now()
    connection = database.connect()
    try:
        with connection:
            cursor = connection.execute(
                """
                INSERT INTO dashboards (
                    dataset_id, name, version, mapping_json, filters_json,
                    widgets_json, created_at, updated_at, session_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    dataset_id,
                    clean_name[:80],
                    version,
                    json.dumps(mapping, ensure_ascii=False),
                    json.dumps(filters, ensure_ascii=False),
                    json.dumps(widgets, ensure_ascii=False),
                    created,
                    created,
                    _current_session(),
                ),
            )
            return int(cursor.lastrowid)
    except Exception as exc:
        logger.exception("Could not save dashboard for %s", dataset_id)
        raise DashboardError("The dashboard could not be saved locally. Try again.") from exc
    finally:
        connection.close()


def list_dashboards(dataset_id: str) -> list[dict[str, Any]]:
    connection = database.connect()
    try:
        if _isolation_enabled():
            rows = connection.execute(
                "SELECT * FROM dashboards WHERE dataset_id = ? AND session_id = ? ORDER BY updated_at DESC, id DESC",
                (dataset_id, _current_session()),
            ).fetchall()
        else:
            rows = connection.execute(
                "SELECT * FROM dashboards WHERE dataset_id = ? ORDER BY updated_at DESC, id DESC",
                (dataset_id,),
            ).fetchall()
    finally:
        connection.close()
    return [_summary(row) for row in rows]


def get_dashboard(dataset_id: str, dashboard_id: int) -> dict[str, Any]:
    connection = database.connect()
    try:
        if _isolation_enabled():
            row = connection.execute(
                "SELECT * FROM dashboards WHERE dataset_id = ? AND id = ? AND session_id = ?",
                (dataset_id, dashboard_id, _current_session()),
            ).fetchone()
        else:
            row = connection.execute(
                "SELECT * FROM dashboards WHERE dataset_id = ? AND id = ?",
                (dataset_id, dashboard_id),
            ).fetchone()
    finally:
        connection.close()
    if row is None:
        raise DashboardError("That saved dashboard no longer exists. Refresh the list.")
    try:
        mapping = json.loads(row["mapping_json"])
        filters = json.loads(row["filters_json"])
        if not isinstance(mapping, dict) or not isinstance(filters, dict):
            raise ValueError("invalid dashboard selection")
    except (TypeError, ValueError) as exc:
        raise DashboardError(
            "This saved dashboard is unreadable. Delete it and generate a new one."
        ) from exc
    return {
        "id": int(row["id"]),
        "dataset_id": row["dataset_id"],
        "name": row["name"],
        "version": row["version"],
        "mapping": mapping,
        "filters": filters,
        "widgets": _widgets_from_json(row["widgets_json"]),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def update_dashboard(
    dataset_id: str,
    dashboard_id: int,
    *,
    name: str | None,
    widgets: list[dict[str, Any]] | None,
) -> None:
    current = get_dashboard(dataset_id, dashboard_id)
    next_name = current["name"] if name is None else name.strip()
    if not next_name:
        raise DashboardError("Give this dashboard a name before saving it.")
    next_widgets = current["widgets"] if widgets is None else widgets
    connection = database.connect()
    try:
        with connection:
            if _isolation_enabled():
                changed = connection.execute(
                    """
                    UPDATE dashboards
                    SET name = ?, widgets_json = ?, updated_at = ?
                    WHERE dataset_id = ? AND id = ? AND session_id = ?
                    """,
                    (
                        next_name[:80],
                        json.dumps(next_widgets, ensure_ascii=False),
                        _now(),
                        dataset_id,
                        dashboard_id,
                        _current_session(),
                    ),
                ).rowcount
            else:
                changed = connection.execute(
                    """
                    UPDATE dashboards
                    SET name = ?, widgets_json = ?, updated_at = ?
                    WHERE dataset_id = ? AND id = ?
                    """,
                    (
                        next_name[:80],
                        json.dumps(next_widgets, ensure_ascii=False),
                        _now(),
                        dataset_id,
                        dashboard_id,
                    ),
                ).rowcount
    finally:
        connection.close()
    if not changed:
        raise DashboardError("That saved dashboard no longer exists. Refresh the list.")


def delete_dashboard(dataset_id: str, dashboard_id: int) -> None:
    connection = database.connect()
    try:
        with connection:
            if _isolation_enabled():
                changed = connection.execute(
                    "DELETE FROM dashboards WHERE dataset_id = ? AND id = ? AND session_id = ?",
                    (dataset_id, dashboard_id, _current_session()),
                ).rowcount
            else:
                changed = connection.execute(
                    "DELETE FROM dashboards WHERE dataset_id = ? AND id = ?",
                    (dataset_id, dashboard_id),
                ).rowcount
    finally:
        connection.close()
    if not changed:
        raise DashboardError("That saved dashboard no longer exists. Refresh the list.")


def dashboard_payload(
    saved: dict[str, Any],
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
) -> dict[str, Any]:
    """Compute one saved dashboard against the current dataset version."""

    widgets = compute_widgets(frame, mapping, saved["widgets"], currency)
    return {
        "saved": True,
        "id": saved["id"],
        "name": saved["name"],
        "version": saved["version"],
        "dataset_id": saved["dataset_id"],
        "created_at": saved["created_at"],
        "updated_at": saved["updated_at"],
        "widgets": widgets,
        "mapping": mapping,
        "filters": saved["filters"],
        "currency": currency,
        "total_rows": int(frame.shape[0]),
        "generated_at": _now(),
    }
