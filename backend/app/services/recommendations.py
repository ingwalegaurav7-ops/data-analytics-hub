"""Stage 4.5 evidence-based business recommendations.

Recommendations are deterministic rules over the selected dataset version and
filters. Each one states the observed fact, a concrete next action, the
supporting calculation and the columns used. No LLM invents a claim, and a
rule only fires when the confirmed mapping can calculate its evidence.

The browser can acknowledge or dismiss a recommendation for a dataset version.
That review is stored locally in SQLite; the evidence itself is always
recalculated so a review never hides a stale number.
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timezone
from typing import Any

import pandas as pd

from app.services import analytics, database
from app.services.detection import blank_mask

logger = logging.getLogger(__name__)

PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}
MIN_ANOMALY_BUCKETS = 5
MIN_GROUPS_FOR_CONCENTRATION = 3
MAX_RECOMMENDATIONS = 10


class RecommendationError(Exception):
    """A recommendation review request that cannot be applied."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def _money(value: float, currency: str | None) -> str:
    text = f"{abs(value):,.0f}"
    prefix = f"{currency} " if currency else ""
    return f"{'-' if value < 0 else ''}{prefix}{text}"


def _percent(value: float) -> str:
    return f"{value:.1f}%"


def _round(value: float | None, digits: int = 2) -> float | None:
    if value is None or not math.isfinite(float(value)):
        return None
    return round(float(value), digits)


def _text(series: pd.Series) -> pd.Series:
    return series.astype("string").str.strip().fillna("")


def _group_totals(frame: pd.DataFrame, column: str, measure: pd.Series) -> pd.Series:
    work = pd.DataFrame({"group": _text(frame[column]), "value": measure})
    work = work.loc[(work["group"] != "") & work["value"].notna()]
    if work.empty:
        return pd.Series(dtype=float)
    return work.groupby("group")["value"].sum().sort_values(ascending=False)


def _periods(
    dates: pd.Series, values: pd.Series
) -> tuple[float, float, int, pd.Timestamp, pd.Timestamp] | None:
    """Split the date range into two equal halves and total each half."""

    valid = dates.notna()
    if int(valid.sum()) < 4:
        return None
    minimum = dates[valid].min()
    maximum = dates[valid].max()
    span_days = int((maximum - minimum).days)
    if span_days < 2:
        return None
    period_days = max(1, (span_days + 1) // 2)
    latest_start = maximum - pd.Timedelta(days=period_days)
    previous_start = latest_start - pd.Timedelta(days=period_days)
    latest = float(values.loc[valid & (dates > latest_start) & (dates <= maximum)].sum())
    previous = float(
        values.loc[valid & (dates >= previous_start) & (dates <= latest_start)].sum()
    )
    if not math.isfinite(latest) or not math.isfinite(previous):
        return None
    return latest, previous, period_days, latest_start, previous_start


def _recommendation(
    *,
    recommendation_id: str,
    title: str,
    category: str,
    priority: str,
    summary: str,
    action: str,
    evidence: list[str],
    columns: list[str],
    metric_value: float | int | str | None = None,
    metric_format: str = "number",
) -> dict[str, Any]:
    return {
        "id": recommendation_id,
        "title": title,
        "category": category,
        "priority": priority,
        "summary": summary,
        "action": action,
        "evidence": evidence,
        "columns": [column for column in columns if column],
        "metric": (
            None
            if metric_value is None
            else {"value": metric_value, "format": metric_format}
        ),
    }


def _growth_recommendation(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    revenue: pd.Series,
    dates: pd.Series,
    currency: str | None,
) -> dict[str, Any] | None:
    split = _periods(dates, revenue)
    if split is None:
        return None
    latest, previous, period_days, latest_start, previous_start = split
    if previous <= 0:
        return None
    change = (latest - previous) / previous * 100
    if abs(change) < 0.5:
        return None
    direction = "grew" if change > 0 else "fell"
    evidence = [
        f"Latest {period_days} days ({latest_start + pd.Timedelta(days=1):%d %b %Y} to {dates.loc[dates.notna()].max():%d %b %Y}): {_money(latest, currency)}",
        f"Previous {period_days} days ({previous_start:%d %b %Y} to {latest_start:%d %b %Y}): {_money(previous, currency)}",
        f"Change: {change:+.1f}%",
        f"Date column: {mapping.get('date')}",
    ]
    if change <= -5:
        return _recommendation(
            recommendation_id="revenue_decline",
            title=f"Revenue {direction} {abs(change):.1f}% in the latest period",
            category="growth",
            priority="high" if change <= -15 else "medium",
            summary=(
                f"Revenue was {_money(latest, currency)} in the latest {period_days} days, "
                f"down from {_money(previous, currency)} in the previous {period_days} days."
            ),
            action=(
                "Identify the products, categories or locations behind the drop, then set a "
                "recovery target for the next period and review pricing and promotions."
            ),
            evidence=evidence,
            columns=[str(mapping.get("date")), "revenue"],
            metric_value=_round(change, 1),
            metric_format="percent",
        )
    if change >= 10:
        return _recommendation(
            recommendation_id="revenue_growth",
            title=f"Revenue {direction} {abs(change):.1f}% in the latest period",
            category="growth",
            priority="low",
            summary=(
                f"Revenue reached {_money(latest, currency)} in the latest {period_days} days, "
                f"up from {_money(previous, currency)} in the previous {period_days} days."
            ),
            action=(
                "Protect the drivers of this growth: confirm stock cover and capacity for the "
                "best-performing products, and keep the campaigns that contributed running."
            ),
            evidence=evidence,
            columns=[str(mapping.get("date")), "revenue"],
            metric_value=_round(change, 1),
            metric_format="percent",
        )
    return None


def _category_decline_recommendation(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    revenue: pd.Series,
    dates: pd.Series,
    currency: str | None,
) -> dict[str, Any] | None:
    column = mapping.get("category") or mapping.get("product")
    if column not in frame.columns:
        return None
    valid = dates.notna()
    if int(valid.sum()) < 4:
        return None
    minimum = dates[valid].min()
    maximum = dates[valid].max()
    span_days = int((maximum - minimum).days)
    if span_days < 2:
        return None
    period_days = max(1, (span_days + 1) // 2)
    latest_start = maximum - pd.Timedelta(days=period_days)
    previous_start = latest_start - pd.Timedelta(days=period_days)

    work = pd.DataFrame(
        {
            "group": _text(frame[column]),
            "value": revenue,
            "dates": dates,
        }
    )
    work = work.loc[valid & (work["group"] != "") & work["value"].notna()]
    if work.empty:
        return None
    latest = work.loc[(work["dates"] > latest_start) & (work["dates"] <= maximum)]
    previous = work.loc[
        (work["dates"] >= previous_start) & (work["dates"] <= latest_start)
    ]
    latest_totals = latest.groupby("group")["value"].sum()
    previous_totals = previous.groupby("group")["value"].sum()
    total_previous = float(previous_totals.sum())
    if total_previous <= 0:
        return None

    changes: list[tuple[str, float, float, float]] = []
    for group, previous_value in previous_totals.items():
        latest_value = float(latest_totals.get(group, 0.0))
        if previous_value <= 0 or previous_value < total_previous * 0.03:
            continue
        change = (latest_value - previous_value) / previous_value * 100
        if change <= -10:
            changes.append((str(group), float(previous_value), latest_value, change))
    if not changes:
        return None
    name, previous_value, latest_value, change = min(changes, key=lambda item: item[3])
    label = "category" if mapping.get("category") == column else "product"
    return _recommendation(
        recommendation_id="category_decline",
        title=f"{name} revenue fell {abs(change):.1f}% versus the previous period",
        category="product",
        priority="high" if change <= -25 else "medium",
        summary=(
            f"The {label} {name} contributed {_money(latest_value, currency)} in the latest "
            f"{period_days} days, down from {_money(previous_value, currency)} earlier."
        ),
        action=(
            f"Review {name}'s pricing, availability and promotion mix, and decide whether to "
            "replenish, reprice or shift marketing spend to a stronger alternative."
        ),
        evidence=[
            f"{label.capitalize()}: {name}",
            f"Latest {period_days} days: {_money(latest_value, currency)}",
            f"Previous {period_days} days: {_money(previous_value, currency)}",
            f"Change: {change:+.1f}%",
            f"Column: {column}",
        ],
        columns=[str(column), str(mapping.get("date")), "revenue"],
        metric_value=_round(change, 1),
        metric_format="percent",
    )


def _concentration_recommendation(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    revenue: pd.Series,
    currency: str | None,
) -> dict[str, Any] | None:
    column = mapping.get("product")
    if column not in frame.columns:
        column = mapping.get("category")
    if column not in frame.columns:
        return None
    totals = _group_totals(frame, column, revenue)
    if totals.size < MIN_GROUPS_FOR_CONCENTRATION:
        return None
    total = float(totals.sum())
    if total <= 0:
        return None
    top_name = str(totals.index[0])
    top_share = float(totals.iloc[0]) / total * 100
    if top_share < 35:
        return None
    top_three_share = float(totals.iloc[:3].sum()) / total * 100
    return _recommendation(
        recommendation_id="product_dependence",
        title=f"{top_name} accounts for {top_share:.1f}% of revenue",
        category="concentration",
        priority="high" if top_share >= 50 else "medium",
        summary=(
            f"Revenue is concentrated in {top_name} ({_money(float(totals.iloc[0]), currency)} "
            f"of {_money(total, currency)}); the top three rows account for "
            f"{top_three_share:.1f}%."
        ),
        action=(
            f"Reduce dependence on {top_name}: check stock and supplier cover, and test a "
            "second product or segment so a single disruption does not stall revenue."
        ),
        evidence=[
            f"Top group: {top_name} at {_money(float(totals.iloc[0]), currency)}",
            f"Top group share: {_percent(top_share)}",
            f"Top three share: {_percent(top_three_share)}",
            f"Groups measured: {totals.size}",
            f"Column: {column}",
        ],
        columns=[str(column), "revenue"],
        metric_value=_round(top_share, 1),
        metric_format="percent",
    )


def _profit_recommendations(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    revenue: pd.Series,
    profit: pd.Series,
    currency: str | None,
) -> list[dict[str, Any]]:
    recommendations: list[dict[str, Any]] = []
    valid_profit = profit.notna()
    profit_count = int(valid_profit.sum())
    if profit_count == 0:
        return recommendations

    negative = int((valid_profit & (profit < 0)).sum())
    negative_share = negative / profit_count * 100
    if negative_share >= 5:
        negative_value = float(profit.loc[valid_profit & (profit < 0)].sum())
        recommendations.append(
            _recommendation(
                recommendation_id="negative_profit_rows",
                title=f"{negative_share:.1f}% of profitable rows lose money",
                category="profitability",
                priority="high" if negative_share >= 15 else "medium",
                summary=(
                    f"{negative} of {profit_count} rows with valid profit are negative, "
                    f"totalling {_money(negative_value, currency)} in losses."
                ),
                action=(
                    "Inspect the negative rows by product, discount and cost; fix pricing or "
                    "cost assumptions, or stop promoting the offers that lose money."
                ),
                evidence=[
                    f"Rows with negative profit: {negative} of {profit_count}",
                    f"Share: {_percent(negative_share)}",
                    f"Combined loss: {_money(negative_value, currency)}",
                    f"Profit column: {mapping.get('profit') or 'revenue − cost'}",
                ],
                columns=[
                    str(mapping.get("profit") or mapping.get("cost") or ""),
                    "revenue",
                ],
                metric_value=_round(negative_share, 1),
                metric_format="percent",
            )
        )

    total_profit = float(profit.loc[valid_profit].sum())
    total_revenue = float(revenue.loc[profit.notna() & revenue.notna()].sum())
    margin = total_profit / abs(total_revenue) * 100 if total_revenue else None
    if margin is not None and margin < 10:
        recommendations.append(
            _recommendation(
                recommendation_id="low_margin",
                title=f"Overall margin is {margin:.1f}%",
                category="profitability",
                priority="high" if margin < 0 else "medium",
                summary=(
                    f"Profit is {_money(total_profit, currency)} on "
                    f"{_money(total_revenue, currency)} of revenue, a margin of "
                    f"{margin:.1f}%."
                ),
                action=(
                    "Check the largest cost lines and the discounts applied; even a small "
                    "margin improvement compounds across every order."
                ),
                evidence=[
                    f"Revenue: {_money(total_revenue, currency)}",
                    f"Profit: {_money(total_profit, currency)}",
                    f"Margin: {margin:.1f}%",
                    "Target in this rule: 10% or higher",
                ],
                columns=[
                    "revenue",
                    str(mapping.get("profit") or mapping.get("cost") or ""),
                ],
                metric_value=_round(margin, 1),
                metric_format="percent",
            )
        )
    return recommendations


def _customer_recommendation(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    revenue: pd.Series,
    currency: str | None,
) -> dict[str, Any] | None:
    column = mapping.get("customer")
    if column not in frame.columns:
        return None
    totals = _group_totals(frame, column, revenue)
    if totals.size < 3:
        return None
    total = float(totals.sum())
    if total <= 0:
        return None
    top_share = float(totals.iloc[0]) / total * 100
    if top_share < 30:
        return None
    top_name = str(totals.index[0])
    return _recommendation(
        recommendation_id="customer_concentration",
        title=f"One customer brings {top_share:.1f}% of revenue",
        category="customer",
        priority="high" if top_share >= 50 else "medium",
        summary=(
            f"Customer {top_name} contributed {_money(float(totals.iloc[0]), currency)} of "
            f"{_money(total, currency)} across {totals.size} customers."
        ),
        action=(
            f"Build a retention plan for {top_name} and a pipeline of new accounts; agree "
            "review dates and service levels so the relationship is not taken for granted."
        ),
        evidence=[
            f"Top customer: {top_name}",
            f"Top customer revenue: {_money(float(totals.iloc[0]), currency)}",
            f"Share of revenue: {_percent(top_share)}",
            f"Customers measured: {totals.size}",
            f"Column: {column}",
        ],
        columns=[str(column), "revenue"],
        metric_value=_round(top_share, 1),
        metric_format="percent",
    )


def _quality_recommendations(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
) -> list[dict[str, Any]]:
    recommendations: list[dict[str, Any]] = []
    total = int(frame.shape[0])
    if total == 0:
        return recommendations

    missing: list[tuple[str, float]] = []
    for column in frame.columns:
        share = float(blank_mask(frame[column]).mean()) * 100
        if share >= 10:
            missing.append((str(column), share))
    if missing:
        missing.sort(key=lambda item: item[1], reverse=True)
        column, share = missing[0]
        recommendations.append(
            _recommendation(
                recommendation_id="missing_values",
                title=f"{column} is missing in {share:.1f}% of rows",
                category="data_quality",
                priority="high" if share >= 30 else "medium",
                summary=(
                    f"{column} is blank or missing in about {share:.1f}% of the selected "
                    "rows, which weakens every total that relies on it."
                ),
                action=(
                    f"Open Cleaning and fill or remove the blanks in {column} before "
                    "presenting this dashboard to stakeholders."
                ),
                evidence=[
                    f"Column: {column}",
                    f"Missing share: {_percent(share)}",
                    f"Rows checked: {total:,}",
                    f"Columns with at least 10% missing: {len(missing)}",
                ],
                columns=[column],
                metric_value=_round(share, 1),
                metric_format="percent",
            )
        )

    duplicate_count = int(frame.duplicated().sum())
    duplicate_share = duplicate_count / total * 100 if total else 0.0
    if duplicate_share >= 2:
        recommendations.append(
            _recommendation(
                recommendation_id="duplicate_rows",
                title=f"{duplicate_share:.1f}% of rows are exact duplicates",
                category="data_quality",
                priority="high" if duplicate_share >= 10 else "medium",
                summary=(
                    f"{duplicate_count:,} of {total:,} selected rows repeat every column "
                    "value, which can inflate revenue and order counts."
                ),
                action=(
                    "Run duplicate removal in Cleaning, then confirm the row count and "
                    "totals on this page again."
                ),
                evidence=[
                    f"Duplicate rows: {duplicate_count:,} of {total:,}",
                    f"Share: {_percent(duplicate_share)}",
                    "Definition: every column value matches another row",
                ],
                columns=[],
                metric_value=_round(duplicate_share, 1),
                metric_format="percent",
            )
        )
    return recommendations


def _anomaly_recommendation(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    revenue: pd.Series,
    dates: pd.Series,
    currency: str | None,
) -> dict[str, Any] | None:
    valid = dates.notna()
    if int(valid.sum()) < MIN_ANOMALY_BUCKETS:
        return None
    work = pd.DataFrame({"date": dates.loc[valid], "value": revenue.loc[valid]}).dropna()
    if work.empty:
        return None
    span_days = int((work["date"].max() - work["date"].min()).days)
    if span_days < 4:
        return None
    rule = "D" if span_days <= 45 else "W" if span_days <= 400 else "MS"
    series = work.set_index("date")["value"].resample(rule).sum()
    if series.size < MIN_ANOMALY_BUCKETS:
        return None
    mean = float(series.mean())
    std = float(series.std(ddof=0))
    if std <= 0 or not math.isfinite(std):
        return None
    z_scores = (series - mean) / std
    index = z_scores.abs().idxmax()
    z = float(z_scores.loc[index])
    if abs(z) < 2.5:
        return None
    value = float(series.loc[index])
    direction = "above" if z > 0 else "below"
    return _recommendation(
        recommendation_id="unusual_period",
        title=f"Unusual revenue in the period starting {index.date()}",
        category="growth",
        priority="medium",
        summary=(
            f"Revenue was {_money(value, currency)} for that period, {abs(z):.1f} standard "
            f"deviations {direction} the average of {_money(mean, currency)}."
        ),
        action=(
            "Check what changed in that period (campaign, price change, stock-out or a "
            "one-off order) and decide whether the pattern should be repeated or corrected."
        ),
        evidence=[
            f"Period start: {index.date()}",
            f"Period revenue: {_money(value, currency)}",
            f"Average period revenue: {_money(mean, currency)}",
            f"Deviation: {z:+.2f} standard deviations",
            f"Buckets compared: {series.size}",
        ],
        columns=[str(mapping.get("date")), "revenue"],
        metric_value=_round(z, 2),
        metric_format="number",
    )


def _outlier_recommendation(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
) -> dict[str, Any] | None:
    candidates = [
        mapping.get(role)
        for role in ("revenue", "profit", "price", "quantity", "cost")
    ] + list(mapping.get("numeric") or [])
    for column in candidates:
        if not column or column not in frame.columns:
            continue
        values = analytics.coerce_numeric(frame[column]).dropna()
        if values.size < 10:
            continue
        lower = float(values.quantile(0.25))
        upper = float(values.quantile(0.75))
        spread = upper - lower
        if spread <= 0:
            continue
        low_fence = lower - 3 * spread
        high_fence = upper + 3 * spread
        outliers = int(((values < low_fence) | (values > high_fence)).sum())
        share = outliers / values.size * 100
        if share < 10:
            continue
        return _recommendation(
            recommendation_id="extreme_values",
            title=f"Extreme values in {column} affect {share:.1f}% of rows",
            category="data_quality",
            priority="medium" if share >= 20 else "low",
            summary=(
                f"{outliers:,} of {values.size:,} valid {column} values sit far outside the "
                "middle of the distribution, which can skew averages and charts."
            ),
            action=(
                f"Review the extreme {column} rows in Cleaning; confirm they are genuine "
                "large orders or correct data-entry errors before averaging them."
            ),
            evidence=[
                f"Column: {column}",
                f"Outliers beyond 3× the interquartile range: {outliers:,}",
                f"Share of valid rows: {_percent(share)}",
                f"Middle 50% range: {lower:,.2f} to {upper:,.2f}",
            ],
            columns=[str(column)],
            metric_value=_round(share, 1),
            metric_format="percent",
        )
    return None


def build_recommendations(
    frame: pd.DataFrame,
    mapping: dict[str, Any],
    currency: str | None,
    reviews: dict[str, dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Run every applicable rule and merge persisted review statuses."""

    reviews = reviews or {}
    if frame.empty:
        recommendations = [
            _recommendation(
                recommendation_id="empty_selection",
                title="No rows match the active filters",
                category="data_quality",
                priority="medium",
                summary="The selected filters leave no data, so no business evidence can be calculated.",
                action="Relax or reset the filters, then generate recommendations again.",
                evidence=["Filtered rows: 0"],
                columns=[],
                metric_value=0,
            )
        ]
    else:
        recommendations = []
        revenue = analytics.revenue_series(frame, mapping)
        profit = analytics.profit_series(frame, mapping)
        dates = (
            analytics.date_values(frame[mapping["date"]])
            if mapping.get("date") in frame.columns
            else None
        )

        if revenue is not None and dates is not None:
            growth = _growth_recommendation(frame, mapping, revenue, dates, currency)
            if growth:
                recommendations.append(growth)
            decline = _category_decline_recommendation(
                frame, mapping, revenue, dates, currency
            )
            if decline:
                recommendations.append(decline)
            anomaly = _anomaly_recommendation(frame, mapping, revenue, dates, currency)
            if anomaly:
                recommendations.append(anomaly)

        if revenue is not None:
            concentration = _concentration_recommendation(
                frame, mapping, revenue, currency
            )
            if concentration:
                recommendations.append(concentration)
            customer = _customer_recommendation(frame, mapping, revenue, currency)
            if customer:
                recommendations.append(customer)
            if profit is not None:
                recommendations.extend(
                    _profit_recommendations(frame, mapping, revenue, profit, currency)
                )

        recommendations.extend(_quality_recommendations(frame, mapping))
        outlier = _outlier_recommendation(frame, mapping)
        if outlier:
            recommendations.append(outlier)

        if revenue is None and dates is None:
            recommendations.append(
                _recommendation(
                    recommendation_id="define_roles",
                    title="Confirm the business columns to unlock revenue advice",
                    category="data_quality",
                    priority="low",
                    summary=(
                        "No revenue (or price × quantity) and date columns are mapped, so "
                        "growth, concentration and profitability rules cannot run."
                    ),
                    action=(
                        "Open Analytics and confirm the date, revenue or price/quantity "
                        "columns in the field mapping."
                    ),
                    evidence=["Mapped revenue: none", "Mapped date: none"],
                    columns=[],
                )
            )

    recommendations.sort(key=lambda item: PRIORITY_ORDER.get(item["priority"], 9))
    recommendations = recommendations[:MAX_RECOMMENDATIONS]
    for item in recommendations:
        review = reviews.get(item["id"])
        item["review_status"] = review["status"] if review else "open"
        item["reviewed_at"] = review["reviewed_at"] if review else None
    return recommendations


# --- Review persistence ----------------------------------------------------


def load_reviews(dataset_id: str, version: str) -> dict[str, dict[str, Any]]:
    connection = database.connect()
    try:
        rows = connection.execute(
            """
            SELECT recommendation_id, status, reviewed_at
            FROM recommendation_reviews
            WHERE dataset_id = ? AND version = ?
            """,
            (dataset_id, version),
        ).fetchall()
    finally:
        connection.close()
    return {
        row["recommendation_id"]: {
            "status": row["status"],
            "reviewed_at": row["reviewed_at"],
        }
        for row in rows
    }


def set_review(
    dataset_id: str,
    version: str,
    recommendation_id: str,
    status: str,
) -> dict[str, Any]:
    if status not in {"open", "acknowledged", "dismissed"}:
        raise RecommendationError("Unknown review status.")
    reviewed_at = datetime.now(timezone.utc).isoformat()
    connection = database.connect()
    try:
        with connection:
            if status == "open":
                connection.execute(
                    """
                    DELETE FROM recommendation_reviews
                    WHERE dataset_id = ? AND version = ? AND recommendation_id = ?
                    """,
                    (dataset_id, version, recommendation_id),
                )
                reviewed_at = None
            else:
                connection.execute(
                    """
                    INSERT INTO recommendation_reviews (
                        dataset_id, version, recommendation_id, status, reviewed_at
                    ) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(dataset_id, version, recommendation_id)
                    DO UPDATE SET status = excluded.status, reviewed_at = excluded.reviewed_at
                    """,
                    (dataset_id, version, recommendation_id, status, reviewed_at),
                )
    except Exception as exc:
        logger.exception("Could not save recommendation review")
        raise RecommendationError(
            "The review status could not be saved locally. Try again."
        ) from exc
    finally:
        connection.close()
    return {
        "recommendation_id": recommendation_id,
        "status": status,
        "reviewed_at": reviewed_at,
    }
