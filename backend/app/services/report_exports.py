"""Stage 5 report exports: PDF, Excel and CSV.

The PDF is a real A4 document built with ReportLab (vector charts, selectable
text, repeating table headers, page numbers) — not a screenshot of the web page.
Excel workbooks are written with openpyxl so headers stay styled, numbers keep
their numeric type, dates keep their date type and formulas cannot be injected
from uploaded text. CSV output uses a UTF-8 BOM so Excel opens it correctly.

Nothing here invents data: every table and chart comes from the generated
report payload or the stored dataset frame.
"""

from __future__ import annotations

import io
import math
import os
from datetime import date, datetime
from pathlib import Path
from typing import Any

import pandas as pd
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from app.services import detection
from app.services.reports import format_metric, group_indian

TEAL = "164D50"
TEAL_DARK = "103D40"
MINT = "DDF5E9"
MINT_SOFT = "EEF9F3"
GREY = "64748B"
RED = "B91C1C"

DANGEROUS_PREFIXES = ("=", "+", "-", "@", "\t", "\r", "\n")


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------


def safe_text(value: Any) -> str:
    """Neutralise spreadsheet formula injection without changing visible text."""

    text = "" if value is None else str(value)
    stripped = text.lstrip()
    if stripped[:1] in ("=", "+", "-", "@") or text[:1] in ("\t", "\r"):
        return "'" + text
    return text


def safe_cell(value: Any) -> Any:
    if value is None:
        return None
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        if isinstance(value, float) and not math.isfinite(value):
            return None
        return value
    if isinstance(value, (datetime, date, pd.Timestamp)):
        return value
    return safe_text(value)


def _file_stem(title: str) -> str:
    text = "".join(
        character if character.isalnum() or character in " -_" else "-"
        for character in (title or "report")
    )
    text = "-".join(part for part in text.split() if part)
    return (text or "report")[:70]


def export_filename(payload: dict[str, Any], extension: str) -> str:
    report = payload["report"]
    stamp = datetime.now().strftime("%Y-%m-%d")
    version = report.get("version") or "cleaned"
    return f"{_file_stem(report.get('title') or 'report')}-{version}-{stamp}.{extension}"


def _currency_decimals(currency: str | None, value: Any = None) -> int:
    code = (currency or "").upper()
    if code != "INR":
        return 2
    try:
        if value is not None and float(value).is_integer():
            return 0
    except (TypeError, ValueError):
        pass
    return 2


def _metric_cell(value: Any, fmt: str, currency: str | None) -> dict[str, Any]:
    if value is None or value == "":
        return {"value": None, "format": "text"}
    if fmt == "percent":
        try:
            return {"value": float(value) / 100.0, "format": "0.0%"}
        except (TypeError, ValueError):
            return {"value": safe_text(value), "format": "text"}
    if fmt == "currency":
        try:
            return {"value": float(value), "format": _currency_format(currency, value)}
        except (TypeError, ValueError):
            return {"value": safe_text(value), "format": "text"}
    if fmt == "number":
        try:
            return {"value": float(value), "format": "#,##0.00" if float(value) % 1 else "#,##0"}
        except (TypeError, ValueError):
            return {"value": safe_text(value), "format": "text"}
    return {"value": safe_text(value), "format": "text"}


def _currency_format(currency: str | None, value: Any = None) -> str:
    code = (currency or "").upper()
    symbol = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "JPY": "¥"}.get(code)
    decimals = _currency_decimals(currency, value)
    decimal_part = ".00" if decimals else ""
    if symbol:
        return f'"{symbol}"#,##0{decimal_part}'
    if code:
        return f'"{code} "#,##0{decimal_part}'
    return f"#,##0{decimal_part}"


# ---------------------------------------------------------------------------
# CSV
# ---------------------------------------------------------------------------


def _csv_escape(value: Any) -> str:
    text = safe_text(value) if not isinstance(value, (int, float)) else str(value)
    if any(character in text for character in [",", '"', "\n", "\r"]):
        return '"' + text.replace('"', '""') + '"'
    return text


def _csv_rows(headers: list[Any], rows: list[list[Any]]) -> bytes:
    lines = [",".join(_csv_escape(header) for header in headers)]
    for row in rows:
        lines.append(",".join(_csv_escape(cell) for cell in row))
    return ("\r\n".join(lines) + "\r\n").encode("utf-8-sig")


def report_csv(payload: dict[str, Any], kind: str = "summary") -> bytes:
    report = payload["report"]
    currency = report.get("currency")

    if kind == "kpi":
        rows = [
            [
                kpi.get("label"),
                kpi.get("value"),
                kpi.get("format"),
                kpi.get("definition"),
            ]
            for kpi in payload.get("kpis") or []
        ]
        return _csv_rows(["KPI", "Value", "Format", "Definition"], rows)

    if kind == "recommendations":
        rows = [
            [
                item.get("priority"),
                item.get("category"),
                item.get("title"),
                item.get("summary"),
                item.get("action"),
                "; ".join(item.get("evidence") or []),
            ]
            for item in payload.get("recommendations") or []
        ]
        return _csv_rows(
            ["Priority", "Category", "Title", "Summary", "Action", "Evidence"], rows
        )

    if kind == "forecast":
        forecast = payload.get("forecast") or {}
        rows: list[list[Any]] = []
        if forecast.get("status") == "ok":
            for point in forecast.get("forecast") or []:
                rows.append([point.get("label"), point.get("value"), "forecast"])
            for point in forecast.get("history") or []:
                rows.append([point.get("label"), point.get("value"), "history"])
        else:
            rows.append([forecast.get("message") or "No forecast available", "", ""])
        return _csv_rows(["Period", "Value", "Kind"], rows)

    if kind == "data":
        table = (payload.get("tables") or {}).get("filtered") or {}
        return _csv_rows(table.get("columns") or [], table.get("rows") or [])

    for _key, _title in (
        ("product", "Product"),
        ("category", "Category"),
        ("location", "Location"),
        ("time", "Time"),
    ):
        if kind == _key:
            table = (payload.get("tables") or {}).get(_key) or {}
            return _csv_rows(table.get("columns") or [], table.get("rows") or [])

    # Human-readable report summary: metadata followed by every selected section.
    lines: list[list[Any]] = [
        ["Report", report.get("title")],
        ["Template", report.get("template_label")],
        ["Dataset", (report.get("dataset") or {}).get("filename")],
        ["Version", report.get("version_label")],
        ["Currency", currency or "None"],
        ["Generated", report.get("generated_at")],
        ["Filters", "; ".join(report.get("filter_summary") or [])],
        ["", ""],
        ["Section", "Content"],
    ]
    if payload.get("executive_summary"):
        for paragraph in payload["executive_summary"].get("paragraphs") or []:
            lines.append(["Executive summary", paragraph])
    for kpi in payload.get("kpis") or []:
        lines.append(
            [
                "KPI",
                f"{kpi.get('label')}: "
                f"{format_metric(kpi.get('value'), kpi.get('format'), currency)}",
            ]
        )
    for insight in payload.get("insights") or []:
        lines.append(["Insight", f"{insight.get('title')} — {insight.get('detail')}"])
    for item in payload.get("recommendations") or []:
        lines.append(
            [
                "Recommendation",
                f"[{str(item.get('priority', '')).upper()}] {item.get('title')} — {item.get('action')}",
            ]
        )
    forecast = payload.get("forecast") or {}
    if forecast.get("status") == "ok":
        for point in forecast.get("forecast") or []:
            lines.append(
                [
                    "Forecast",
                    f"{point.get('label')}: "
                    f"{format_metric(point.get('value'), forecast.get('target_format', 'number'), currency)}",
                ]
            )
    if payload.get("data_quality"):
        quality = payload["data_quality"]
        lines.append(
            [
                "Data quality",
                f"Score {quality.get('quality_score')}/100, "
                f"{quality.get('missing_cells')} missing cells, "
                f"{quality.get('duplicate_rows')} duplicate rows",
            ]
        )
    return _csv_rows(["Field", "Value"], lines)


def dataset_csv(frame: pd.DataFrame) -> bytes:
    """CSV of a stored frame with no index column and safe text cells."""

    headers = [str(column) for column in frame.columns]
    rows: list[list[Any]] = []
    for record in frame.itertuples(index=False, name=None):
        row: list[Any] = []
        for value in record:
            if value is None:
                row.append("")
            elif isinstance(value, pd.Timestamp):
                row.append(value.date().isoformat() if not pd.isna(value) else "")
            elif isinstance(value, float) and math.isnan(value):
                row.append("")
            elif isinstance(value, (int, float)):
                row.append(value)
            else:
                row.append(safe_text(value))
        rows.append(row)
    return _csv_rows(headers, rows)


# ---------------------------------------------------------------------------
# Excel
# ---------------------------------------------------------------------------


HEADER_FILL = PatternFill("solid", fgColor=TEAL)
HEADER_FONT = Font(name="Calibri", bold=True, color="FFFFFF", size=10)
TITLE_FONT = Font(name="Calibri", bold=True, color=TEAL_DARK, size=15)
LABEL_FONT = Font(name="Calibri", bold=True, color=TEAL_DARK, size=10)
BODY_FONT = Font(name="Calibri", color="1F2937", size=10)
THIN = Side(style="thin", color="D8E3DF")


def _sheet_title(ws, title: str, subtitle: str | None = None) -> int:
    ws["A1"] = safe_text(title)
    ws["A1"].font = TITLE_FONT
    ws.row_dimensions[1].height = 24
    row = 2
    if subtitle:
        ws.cell(row=2, column=1, value=safe_text(subtitle)).font = Font(
            name="Calibri", color=GREY, size=9, italic=True
        )
        row = 3
    return row + 1


def _write_table(
    ws,
    headers: list[str],
    rows: list[list[Any]],
    *,
    start_row: int,
    column_formats: list[str | None] | None = None,
    widths: list[int] | None = None,
    freeze: bool = True,
    autofilter: bool = True,
) -> int:
    header_row = start_row
    for index, header in enumerate(headers, start=1):
        cell = ws.cell(row=header_row, column=index, value=safe_text(header))
        cell.fill = HEADER_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        cell.border = Border(bottom=THIN)
    ws.row_dimensions[header_row].height = 20
    for offset, row in enumerate(rows, start=1):
        for index, value in enumerate(row, start=1):
            if isinstance(value, dict):
                cell = ws.cell(row=header_row + offset, column=index, value=value.get("value"))
                if value.get("format"):
                    cell.number_format = value["format"]
            elif isinstance(value, (datetime, date, pd.Timestamp)):
                cell = ws.cell(row=header_row + offset, column=index, value=value)
                cell.number_format = "dd mmm yyyy"
            elif isinstance(value, (int, float)) and not isinstance(value, bool):
                cell = ws.cell(row=header_row + offset, column=index, value=value)
                if column_formats and column_formats[index - 1]:
                    cell.number_format = column_formats[index - 1] or "General"
            else:
                cell = ws.cell(row=header_row + offset, column=index, value=safe_cell(value))
            cell.font = BODY_FONT if not cell.font or not cell.font.bold else cell.font
            cell.alignment = Alignment(vertical="top", wrap_text=False)
    last_row = header_row + len(rows)
    if freeze:
        ws.freeze_panes = ws.cell(row=header_row + 1, column=1)
    if autofilter and rows:
        ws.auto_filter.ref = f"A{header_row}:{get_column_letter(len(headers))}{last_row}"
    for index, header in enumerate(headers, start=1):
        width = (
            widths[index - 1]
            if widths and index <= len(widths) and widths[index - 1]
            else max(12, min(42, len(str(header)) + 4))
        )
        ws.column_dimensions[get_column_letter(index)].width = width
    if rows:
        try:
            from openpyxl.worksheet.table import Table, TableStyleInfo

            safe_name = "".join(
                character for character in ws.title if character.isalnum() or character == "_"
            ) or "Table"
            if not (safe_name[0].isalpha() or safe_name[0] == "_"):
                safe_name = "T" + safe_name
            style = TableStyleInfo(
                name="TableStyleMedium9",
                showFirstColumn=False,
                showLastColumn=False,
                showRowStripes=True,
                showColumnStripes=False,
            )
            table = Table(
                displayName=safe_name[:28],
                ref=f"A{header_row}:{get_column_letter(len(headers))}{last_row}",
            )
            table.tableStyleInfo = style
            ws.add_table(table)
        except Exception:
            pass
    return last_row + 2


def _typed_cell(value: Any, kind: str, detail: dict[str, Any]) -> Any:
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    if isinstance(value, str) and detection.is_blank(value):
        return None
    if isinstance(value, pd.Timestamp):
        return None if pd.isna(value) else value.to_pydatetime()
    if isinstance(value, (datetime, date)):
        return value

    if kind == "numeric" and not detail.get("identifier_like"):
        number = pd.to_numeric(str(value).strip(), errors="coerce")
        if pd.isna(number):
            return safe_text(value)
        if detail.get("integer_only") and float(number).is_integer():
            return int(number)
        return float(number)

    if kind == "date":
        fmt = detail.get("format")
        if fmt:
            try:
                return datetime.strptime(str(value).strip(), fmt)
            except (TypeError, ValueError):
                return safe_text(value)
        parsed = pd.to_datetime(value, errors="coerce")
        if pd.isna(parsed):
            return safe_text(value)
        return parsed.to_pydatetime()

    return safe_text(value)


def _column_kind(frame: pd.DataFrame, column: str) -> tuple[str, dict[str, Any]]:
    try:
        return detection.detect_kind(frame[column], column)
    except Exception:
        return "text", {}


def _frame_rows(frame: pd.DataFrame, limit: int | None = None) -> list[list[Any]]:
    window = frame.head(limit) if limit else frame
    kinds = {str(column): _column_kind(frame, str(column)) for column in frame.columns}
    rows: list[list[Any]] = []
    for _, record in window.iterrows():
        row: list[Any] = []
        for column in frame.columns:
            kind, detail = kinds[str(column)]
            row.append(_typed_cell(record[column], kind, detail))
        rows.append(row)
    return rows


def _frame_formats(frame: pd.DataFrame) -> list[str | None]:
    formats: list[str | None] = []
    for column in frame.columns:
        kind, detail = _column_kind(frame, str(column))
        if kind == "numeric" and not detail.get("identifier_like"):
            converted = [
                _typed_cell(value, kind, detail)
                for value in frame[column].tolist()
            ]
            if all(
                isinstance(value, bool) is False
                and (isinstance(value, int) or (isinstance(value, float) and float(value).is_integer()))
                for value in converted
                if value is not None
            ) and any(value is not None for value in converted):
                formats.append("#,##0")
            else:
                formats.append("#,##0.00")
        elif kind == "date":
            formats.append("dd mmm yyyy")
        else:
            formats.append(None)
    return formats


def report_xlsx(
    payload: dict[str, Any],
    *,
    original: pd.DataFrame,
    cleaned: pd.DataFrame,
    filtered: pd.DataFrame,
) -> bytes:
    report = payload["report"]
    currency = report.get("currency")
    dataset = report.get("dataset") or {}
    workbook = Workbook()
    workbook.remove(workbook.active)

    # --- Executive summary -------------------------------------------------
    ws = workbook.create_sheet("Executive Summary")
    ws.sheet_view.showGridLines = False
    # Dark teal merged title banner.
    ws.merge_cells("A1:H1")
    banner = ws["A1"]
    banner.value = safe_text(report.get("title") or "Report")
    banner.font = Font(name="Calibri", bold=True, color="FFFFFF", size=16)
    banner.fill = PatternFill("solid", fgColor=TEAL_DARK)
    banner.alignment = Alignment(horizontal="left", vertical="center")
    ws.row_dimensions[1].height = 30
    ws["A2"] = safe_text(
        "Data Analytics Hub · deterministic report generated from the selected dataset"
    )
    ws["A2"].font = Font(name="Calibri", color=GREY, size=9, italic=True)
    ws.merge_cells("A2:H2")

    row = 4
    meta = [
        ("Dataset", dataset.get("filename")),
        ("Version", report.get("version_label")),
        ("Currency", currency or "Not set"),
        (
            "Generated",
            str(report.get("generated_at") or "").replace("T", " ")[:19] + " UTC",
        ),
        ("Template", report.get("template_label")),
        ("Filters", "; ".join(report.get("filter_summary") or [])),
    ]
    for label, value in meta:
        ws.cell(row=row, column=1, value=label).font = LABEL_FONT
        cell = ws.cell(row=row, column=2, value=safe_text(value))
        cell.font = BODY_FONT
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=6)
        ws.row_dimensions[row].height = 15 if len(str(value)) < 60 else 30
        row += 1
    row += 1

    # Large KPI cards with mint backgrounds.
    highlights = (payload.get("executive_summary") or {}).get("highlights") or []
    card_start = row
    cards_per_row = 3
    for index, item in enumerate(highlights[:6]):
        col = 1 + (index % cards_per_row) * 2
        card_row = card_start + (index // cards_per_row) * 4
        ws.merge_cells(
            start_row=card_row, start_column=col, end_row=card_row, end_column=col + 1
        )
        top = ws.cell(row=card_row, column=col, value=safe_text(item.get("label")))
        top.font = Font(name="Calibri", bold=True, color=TEAL_DARK, size=9)
        top.fill = PatternFill("solid", fgColor=MINT)
        top.alignment = Alignment(horizontal="left", vertical="center")
        top.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
        ws.merge_cells(
            start_row=card_row + 1, start_column=col, end_row=card_row + 1, end_column=col + 1
        )
        metric = _metric_cell(item.get("value"), item.get("format", "number"), currency)
        value_cell = ws.cell(row=card_row + 1, column=col, value=metric.get("value"))
        value_cell.font = Font(name="Calibri", bold=True, color=TEAL_DARK, size=14)
        value_cell.fill = PatternFill("solid", fgColor=MINT)
        value_cell.number_format = metric.get("format", "General")
        value_cell.alignment = Alignment(horizontal="left", vertical="center")
        value_cell.border = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
        ws.row_dimensions[card_row].height = 16
        ws.row_dimensions[card_row + 1].height = 24
    row = card_start + ((len(highlights[:6]) + cards_per_row - 1) // cards_per_row) * 4 + 1

    # Key findings section.
    ws.cell(row=row, column=1, value="Key findings").font = LABEL_FONT
    row += 1
    for paragraph in (payload.get("executive_summary") or {}).get("paragraphs") or []:
        cell = ws.cell(row=row, column=1, value=safe_text(paragraph))
        cell.font = BODY_FONT
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
        ws.row_dimensions[row].height = max(28, min(90, 15 * (len(paragraph) // 90 + 1)))
        row += 1
    row += 1

    # Priority recommendations section.
    if payload.get("recommendations"):
        ws.cell(row=row, column=1, value="Priority recommendations").font = LABEL_FONT
        row += 1
        for item in (payload.get("recommendations") or [])[:4]:
            text = (
                f"[{str(item.get('priority', '')).upper()}] {item.get('title')} — "
                f"{item.get('action')}"
            )
            cell = ws.cell(row=row, column=1, value=safe_text(text))
            cell.font = BODY_FONT
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=6)
            ws.row_dimensions[row].height = max(26, min(70, 14 * (len(text) // 80 + 1)))
            row += 1
        row += 1

    # Data quality summary.
    if payload.get("data_quality"):
        quality = payload["data_quality"]
        ws.cell(row=row, column=1, value="Data quality summary").font = LABEL_FONT
        row += 1
        facts = [
            ("Structural quality", f"{quality.get('structural_quality_score', quality.get('quality_score'))} / 100"),
            ("Potential business anomalies", quality.get("business_anomaly_count", 0)),
            ("Missing cells", quality.get("missing_cells")),
            ("Duplicate rows", quality.get("duplicate_rows")),
        ]
        for label, value in facts:
            ws.cell(row=row, column=1, value=label).font = LABEL_FONT
            ws.cell(row=row, column=2, value=safe_cell(value)).font = BODY_FONT
            row += 1
        row += 1

    ws.cell(row=row, column=1, value="Selected sections").font = LABEL_FONT
    row += 1
    for section in payload.get("sections") or []:
        ws.cell(row=row, column=1, value=safe_text(section.get("label"))).font = BODY_FONT
        row += 1

    for index, width in enumerate([24, 20, 18, 18, 16, 16, 16, 16], start=1):
        ws.column_dimensions[get_column_letter(index)].width = width

    # --- KPI summary -------------------------------------------------------
    if payload.get("kpis"):
        ws = workbook.create_sheet("KPI Summary")
        row = _sheet_title(ws, "KPI Summary", "Values calculated from the filtered dataset version")
        rows = []
        for kpi in payload["kpis"]:
            rows.append(
                [
                    safe_text(kpi.get("label")),
                    _metric_cell(kpi.get("value"), kpi.get("format"), currency),
                    format_metric(kpi.get("value"), kpi.get("format"), currency),
                    kpi.get("format"),
                    safe_text(kpi.get("definition")),
                ]
            )
        _write_table(
            ws,
            ["KPI", "Value", "Display", "Format", "Definition"],
            rows,
            start_row=row,
            widths=[30, 18, 20, 12, 70],
        )

    # --- Data sheets -------------------------------------------------------
    ws = workbook.create_sheet(
        "Original Data" if report.get("version") == "original" else "Cleaned Data"
    )
    row = _sheet_title(
        ws,
        "Original Data" if report.get("version") == "original" else "Cleaned Data",
        f"{len(original)} original rows · {len(cleaned)} cleaned rows",
    )
    selected = original if report.get("version") == "original" else cleaned
    _write_table(
        ws,
        [str(column) for column in selected.columns],
        _frame_rows(selected),
        start_row=row,
        column_formats=_frame_formats(selected),
    )

    if len(filtered) != len(selected) or report.get("filter_summary"):
        ws = workbook.create_sheet("Filtered Data")
        row = _sheet_title(
            ws,
            "Filtered Data",
            f"{len(filtered)} of {len(selected)} rows match the report filters",
        )
        _write_table(
            ws,
            [str(column) for column in filtered.columns],
            _frame_rows(filtered, limit=5_000),
            start_row=row,
            column_formats=_frame_formats(filtered),
        )

    # --- Analysis tables ---------------------------------------------------
    table_meta = [
        ("product", "Product Analysis"),
        ("category", "Category Analysis"),
        ("location", "Location Analysis"),
        ("time", "Time Trends"),
    ]
    analytical_ranges: dict[str, tuple[Any, int, int]] = {}
    for index, (key, name) in enumerate(table_meta, start=1):
        table = (payload.get("tables") or {}).get(key)
        if not table:
            continue
        ws = workbook.create_sheet(name)
        table_row = _sheet_title(ws, name, "Calculated from the filtered rows")
        if key == "time":
            time_rows = []
            for entry in table.get("rows") or []:
                label_raw = entry[0]
                try:
                    parsed_label = pd.to_datetime(label_raw, errors="raise")
                    label = parsed_label.to_pydatetime() if hasattr(parsed_label, "to_pydatetime") else parsed_label
                except (TypeError, ValueError):
                    label = safe_text(label_raw)
                value = (
                    entry[1]
                    if isinstance(entry[1], (int, float))
                    else safe_text(entry[1])
                )
                time_rows.append([label, value])
            time_columns = [str(column) for column in (table.get("columns") or [])]
            time_header = time_columns if time_columns else ["Period", "Value"]
            time_values = [
                entry[1]
                for entry in (table.get("rows") or [])
                if len(entry) > 1 and isinstance(entry[1], (int, float)) and not isinstance(entry[1], bool)
            ]
            if time_header and "revenue" in str(time_header[-1]).lower():
                if time_values and all(float(value).is_integer() for value in time_values):
                    time_format = _currency_format(currency, 1)
                else:
                    time_format = _currency_format(currency, 0.5)
            elif time_header and str(time_header[-1]).lower() in {"rows", "count", "orders"}:
                time_format = "#,##0"
            else:
                time_format = "#,##0.00"
            last_row = _write_table(
                ws,
                time_header,
                time_rows,
                start_row=table_row,
                column_formats=[None, time_format],
                widths=[24, 20],
            )
            analytical_ranges[key] = (ws, table_row, last_row - 2)
            continue
        rows = []
        for rank, entry in enumerate(table.get("rows") or [], start=1):
            label = safe_text(entry[0])
            value = (
                entry[1]
                if isinstance(entry[1], (int, float))
                else safe_text(entry[1])
            )
            share = (
                _metric_cell(entry[2], "percent", currency).get("value")
                if len(entry) > 2 and isinstance(entry[2], (int, float))
                else (safe_text(entry[2]) if len(entry) > 2 else None)
            )
            rows.append([rank, label, value, share])
        columns = [str(column) for column in (table.get("columns") or [])]
        header = ["Rank"] + (columns if columns else ["Group", "Value", "Share"])
        if len(header) < 4:
            header = header + ["Share"] * (4 - len(header))
        if columns and "revenue" in str(columns[1] if len(columns) > 1 else "").lower():
            numeric_values = [
                entry[1]
                for entry in (table.get("rows") or [])
                if len(entry) > 1 and isinstance(entry[1], (int, float)) and not isinstance(entry[1], bool)
            ]
            if numeric_values and all(float(value).is_integer() for value in numeric_values):
                value_format = _currency_format(currency, 1)
            else:
                value_format = _currency_format(currency, 0.5)
        elif columns and str(columns[1] if len(columns) > 1 else "").lower() in {"rows", "count", "orders"}:
            value_format = "#,##0"
        else:
            value_format = "#,##0.00"
        last_row = _write_table(
            ws,
            header[:4],
            rows,
            start_row=table_row,
            column_formats=[None, None, value_format, "0.0%"],
            widths=[8, 34, 20, 14],
        )
        from openpyxl.formatting.rule import DataBarRule
        if rows:
            try:
                ws.conditional_formatting.add(
                    f"D{table_row + 1}:D{last_row - 2}",
                    DataBarRule(start_type="min", end_type="max", color="238478"),
                )
            except Exception:
                pass
        analytical_ranges[key] = (ws, table_row, last_row - 2)

    # --- Data quality ------------------------------------------------------
    if payload.get("data_quality"):
        quality = payload["data_quality"]
        ws = workbook.create_sheet("Data Quality")
        row = _sheet_title(ws, "Data Quality", "Transparent heuristic over the filtered rows")
        facts = [
            ("Structural quality score", f"{quality.get('structural_quality_score', quality.get('quality_score'))} / 100"),
            ("Potential business anomalies", quality.get("business_anomaly_count", 0)),
            ("Rating", quality.get("quality_label")),
            ("Rows", quality.get("rows")),
            ("Columns", quality.get("columns")),
            ("Missing cells", quality.get("missing_cells")),
            ("Missing share", f"{quality.get('missing_pct')}%"),
            ("Duplicate rows", quality.get("duplicate_rows")),
            ("Duplicate share", f"{quality.get('duplicate_pct')}%"),
        ]
        for label, value in facts:
            ws.cell(row=row, column=1, value=label).font = LABEL_FONT
            ws.cell(row=row, column=2, value=safe_cell(value)).font = BODY_FONT
            row += 1
        row += 1
        ws.cell(row=row, column=1, value="Issues found").font = LABEL_FONT
        row += 1
        for issue in quality.get("issues") or []:
            ws.cell(row=row, column=1, value=safe_text(issue)).font = BODY_FONT
            row += 1
        row += 1
        if quality.get("business_anomalies"):
            ws.cell(row=row, column=1, value="Potential business anomalies").font = LABEL_FONT
            row += 1
            for anomaly in quality.get("business_anomalies") or []:
                ws.cell(row=row, column=1, value=safe_text(anomaly)).font = BODY_FONT
                row += 1
            row += 1
        _write_table(
            ws,
            ["Column", "Kind", "Missing", "Missing %", "Distinct values", "Whitespace issues"],
            [
                [
                    safe_text(item.get("name")),
                    safe_text(item.get("kind")),
                    item.get("missing_count"),
                    _metric_cell(item.get("missing_pct"), "percent", currency),
                    item.get("unique_count"),
                    item.get("whitespace_issues"),
                ]
                for item in quality.get("problem_columns") or []
            ],
            start_row=row,
            widths=[30, 12, 12, 12, 16, 18],
        )
        ws.column_dimensions["A"].width = 34
        ws.column_dimensions["B"].width = 28

    # --- Recommendations ---------------------------------------------------
    if payload.get("recommendations"):
        ws = workbook.create_sheet("Recommendations")
        row = _sheet_title(
            ws, "Recommendations", "Rule-based actions with the evidence behind each one"
        )
        rows = [
            [
                safe_text(str(item.get("priority", "")).capitalize()),
                safe_text(str(item.get("category", "")).replace("_", " ").capitalize()),
                safe_text(item.get("title")),
                safe_text(item.get("summary")),
                safe_text(item.get("action")),
                safe_text("; ".join(item.get("evidence") or [])),
            ]
            for item in payload["recommendations"]
        ]
        _write_table(
            ws,
            ["Priority", "Category", "Title", "Summary", "Action", "Evidence"],
            rows,
            start_row=row,
            widths=[10, 16, 40, 55, 55, 65],
        )

    # --- Forecast ----------------------------------------------------------
    forecast = payload.get("forecast") or {}
    if forecast and forecast.get("status") not in (None, "error"):
        ws = workbook.create_sheet("Forecast Results")
        row = _sheet_title(
            ws,
            "Forecast Results",
            "Linear trend with optional seasonality and holdout validation",
        )
        if forecast.get("status") == "ok":
            facts = [
                ("Target", forecast.get("target_label")),
                ("Frequency", forecast.get("frequency_label")),
                ("Horizon", forecast.get("horizon")),
                ("History periods", forecast.get("available_points")),
                ("Method", (forecast.get("model") or {}).get("label")),
                ("MAE", (forecast.get("validation") or {}).get("mae")),
                ("RMSE", (forecast.get("validation") or {}).get("rmse")),
                ("MAPE", (forecast.get("validation") or {}).get("mape")),
            ]
            for label, value in facts:
                ws.cell(row=row, column=1, value=label).font = LABEL_FONT
                ws.cell(row=row, column=2, value=safe_cell(value)).font = BODY_FONT
                row += 1
            row += 1
            rows = [
                [safe_text(point.get("label")), point.get("value"), "Forecast"]
                for point in forecast.get("forecast") or []
            ] + [
                [safe_text(point.get("label")), point.get("value"), "History"]
                for point in forecast.get("history") or []
            ]
            _write_table(
                ws,
                ["Period", "Value", "Kind"],
                rows,
                start_row=row,
                column_formats=[None, _currency_format(currency), None],
                widths=[22, 18, 12],
            )
        else:
            ws.cell(
                row=row,
                column=1,
                value=safe_text(forecast.get("message") or "Not enough data for a forecast."),
            ).font = BODY_FONT

    # --- Methodology -------------------------------------------------------
    methodology = payload.get("methodology") or {}
    ws = workbook.create_sheet("Methodology")
    row = _sheet_title(ws, "Methodology", "How this report was calculated")
    for line in methodology.get("text") or []:
        cell = ws.cell(row=row, column=1, value=safe_text(line))
        cell.font = BODY_FONT
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=5)
        ws.row_dimensions[row].height = max(24, min(60, 13 * (len(line) // 90 + 1)))
        row += 1
    row += 1
    ws.cell(row=row, column=1, value="Limitations").font = LABEL_FONT
    row += 1
    for line in methodology.get("limitations") or []:
        cell = ws.cell(row=row, column=1, value=safe_text(line))
        cell.font = BODY_FONT
        cell.alignment = Alignment(wrap_text=True, vertical="top")
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=5)
        ws.row_dimensions[row].height = max(24, min(60, 13 * (len(line) // 90 + 1)))
        row += 1
    for index, width in enumerate([34, 24, 20, 20, 20], start=1):
        ws.column_dimensions[get_column_letter(index)].width = width

    # Reorder worksheets: dashboard and analysis first, source data last.
    desired = [
        "Executive Summary",
        "KPI Summary",
        "Product Analysis",
        "Category Analysis",
        "Location Analysis",
        "Time Trends",
        "Data Quality",
        "Recommendations",
        "Forecast Results",
        "Methodology",
    ]
    data_sheets = []
    for name in ("Original Data", "Cleaned Data", "Filtered Data"):
        if name in workbook.sheetnames:
            data_sheets.append(name)
    desired.extend(data_sheets)
    for name in desired:
        if name in workbook.sheetnames:
            workbook.move_sheet(name, offset=len(workbook.sheetnames))
    # move_sheet to end sequentially results desired order? Actually moves to end, so iterate desired.

    # Native Excel charts referencing the analytical sheets.
    try:
        from openpyxl.chart import BarChart, LineChart, Reference

        exec_sheet = workbook["Executive Summary"]
        chart_specs = []
        if "product" in analytical_ranges:
            chart_specs.append(("product", "Revenue by Product", "bar", 11, 8))
        if "category" in analytical_ranges:
            chart_specs.append(("category", "Revenue by Category", "col", 11, 8))
        if "location" in analytical_ranges:
            chart_specs.append(("location", "Revenue by Location", "bar", 11, 8))
        if "time" in analytical_ranges:
            chart_specs.append(("time", "Revenue over Time", "line", 11, 8))
        anchors = ["I2", "T2", "I20", "T20"]
        for anchor, (key, title, kind, w, h) in zip(anchors, chart_specs):
            ws_data, trow, last = analytical_ranges[key]
            if kind in {"bar", "col"}:
                chart = BarChart()
                chart.type = kind
            else:
                chart = LineChart()
            chart.title = title
            data_ref = Reference(ws_data, min_col=3, min_row=trow, max_row=last)
            cats_ref = Reference(ws_data, min_col=2, min_row=trow + 1, max_row=last)
            chart.add_data(data_ref, titles_from_data=True)
            chart.set_categories(cats_ref)
            chart.height = h
            chart.width = w
            exec_sheet.add_chart(chart, anchor)
    except Exception:
        pass

    for _worksheet in workbook.worksheets:
        _worksheet.sheet_view.zoomScale = 90
        _worksheet.page_setup.orientation = "landscape"
        _worksheet.page_setup.fitToWidth = 1
        _worksheet.page_setup.fitToHeight = 0
        _worksheet.sheet_properties.pageSetUpPr.fitToPage = True
        _worksheet.page_margins.left = 0.4
        _worksheet.page_margins.right = 0.4
        _worksheet.page_margins.top = 0.5
        _worksheet.page_margins.bottom = 0.5
    try:
        workbook.active = workbook.sheetnames.index("Executive Summary")
    except ValueError:
        workbook.active = 0

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


# ---------------------------------------------------------------------------
# PDF
# ---------------------------------------------------------------------------

_PDF_FONTS: dict[str, str] = {"regular": "Helvetica", "bold": "Helvetica-Bold", "rupee": False}
_FONTS_READY = False


def _register_pdf_fonts() -> None:
    global _FONTS_READY
    if _FONTS_READY:
        return
    _FONTS_READY = True
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont

    candidates = [
        ("ReportSans", "ReportSans-Bold", "C:/Windows/Fonts/arial.ttf", "C:/Windows/Fonts/arialbd.ttf"),
        ("ReportSans", "ReportSans-Bold", "C:/Windows/Fonts/segoeui.ttf", "C:/Windows/Fonts/segoeuib.ttf"),
        ("ReportSans", "ReportSans-Bold", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
        ("ReportSans", "ReportSans-Bold", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf"),
        ("ReportSans", "ReportSans-Bold", "/System/Library/Fonts/Supplemental/Arial.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
    ]
    for regular_name, bold_name, regular_path, bold_path in candidates:
        if not (os.path.exists(regular_path) and os.path.exists(bold_path)):
            continue
        try:
            pdfmetrics.registerFont(TTFont(regular_name, regular_path))
            pdfmetrics.registerFont(TTFont(bold_name, bold_path))
            face = pdfmetrics.getFont(regular_name).face
            glyphs = getattr(face, "charToGlyph", {})
            _PDF_FONTS.update(
                {"regular": regular_name, "bold": bold_name, "rupee": 0x20B9 in glyphs}
            )
            return
        except Exception:  # pragma: no cover - font availability varies
            continue


def _pdf_metric(value: Any, fmt: str, currency: str | None) -> str:
    text = format_metric(value, fmt, currency)
    if not _PDF_FONTS["rupee"]:
        text = text.replace("₹", "INR ")
    return text


def _pdf_safe(value: Any) -> str:
    text = "" if value is None else str(value)
    if _PDF_FONTS.get("rupee"):
        return text
    # ReportLab's base-14 fonts use WinAnsi; unsupported glyphs are replaced so
    # no text is silently clipped or turned into black boxes.
    text = text.replace("₹", "INR ")
    return text.encode("cp1252", errors="replace").decode("cp1252")


def _wrap_label(label: str, width: int = 22) -> str:
    return label if len(label) <= width else label[: width - 1] + "…"


def _adaptive_labels(labels: list[str], maximum: int = 12) -> list[str]:
    if len(labels) <= maximum:
        return labels
    step = max(1, (len(labels) + maximum - 1) // maximum)
    return [
        label if (index % step == 0 or index == len(labels) - 1) else ""
        for index, label in enumerate(labels)
    ]


def _display_column_name(name: Any) -> str:
    text = str(name or "").strip()
    replacements = {
        "Order_ID": "Order ID",
        "Order_Date": "Order Date",
        "Unit_Price_INR": "Unit Price (INR)",
        "Payment_Method": "Payment Method",
    }
    if text in replacements:
        return replacements[text]
    spaced = text.replace("_", " ")
    return " ".join(part.capitalize() for part in spaced.split())


def _chart_drawing(chart: dict[str, Any], width: float, height: float = 190):
    from reportlab.graphics.charts.barcharts import HorizontalBarChart, VerticalBarChart
    from reportlab.graphics.charts.linecharts import HorizontalLineChart
    from reportlab.graphics.charts.piecharts import Pie
    from reportlab.graphics.shapes import Drawing, String
    from reportlab.lib.colors import HexColor

    rows = chart.get("rows") or []
    if not rows:
        return None
    series_name = (chart.get("series") or ["Value"])[0]
    chart_type = chart.get("type")
    drawing = Drawing(width, height)
    drawing.add(
        String(
            0,
            height - 10,
            _pdf_safe(_wrap_label(str(chart.get("title") or ""), 70)),
            fontName=_PDF_FONTS["bold"],
            fontSize=9,
            fillColor="#164D50",
        )
    )
    label_height = height - 32

    if chart_type == "donut":
        pie = Pie()
        pie.x = 120
        pie.y = 20
        pie.width = label_height - 10
        pie.height = label_height - 10
        limited = rows[:8]
        pie.data = [max(0.0, float(row.get(series_name, row.get("Value", 0)) or 0)) for row in limited]
        pie.labels = [_wrap_label(str(row.get("label")), 16) for row in limited]
        pie.slices.strokeColor = HexColor("#FFFFFF")
        pie.slices.strokeWidth = 1
        pie.slices.fontName = _PDF_FONTS["regular"]
        pie.slices.fontSize = 7
        palette = ["#164D50", "#3D8C86", "#77C9B4", "#A7E8C6", "#DDF5E9", "#0F3B3E", "#5FAFA1", "#B8E6D3"]
        for index in range(len(limited)):
            pie.slices[index].fillColor = HexColor(palette[index % 8])
        drawing.add(pie)
        return drawing

    limited = rows[-20:] if chart_type in {"line", "area"} else rows[:16]
    values = [float(row.get(series_name, row.get("Value", 0)) or 0) for row in limited]
    labels = [_wrap_label(str(row.get("label")), 14) for row in limited]
    import re as _re
    short_labels = [
        label[:-5] if _re.match(r"^\d{1,2} [A-Za-z]{3} \d{4}$", label) else label
        for label in labels
    ]

    if chart_type in {"line", "area"}:
        plot = HorizontalLineChart()
        plot.x = 48
        plot.y = 38
        plot.width = width - 70
        plot.height = label_height - 46
        plot.data = [values]
        plot.lines[0].strokeColor = HexColor("#164D50")
        plot.lines[0].strokeWidth = 1.6
        if chart_type == "area":
            plot.lines[0].fillColor = HexColor("#A7E8C6")
        plot.categoryAxis.categoryNames = _adaptive_labels(short_labels)
        plot.categoryAxis.labels.fontName = _PDF_FONTS["regular"]
        plot.categoryAxis.labels.fontSize = 6
        plot.categoryAxis.labels.angle = 45
        plot.categoryAxis.labels.dy = -8
        plot.valueAxis.labels.fontName = _PDF_FONTS["regular"]
        plot.valueAxis.labels.fontSize = 6.5
        plot.valueAxis.gridStrokeColor = HexColor("#E2ECE8")
    elif chart_type == "horizontal_bar":
        plot = HorizontalBarChart()
        plot.x = 92
        plot.y = 32
        plot.width = width - 116
        plot.height = label_height - 40
        plot.data = [values]
        plot.categoryAxis.categoryNames = labels
        plot.bars[0].fillColor = HexColor("#164D50")
        plot.categoryAxis.labels.fontName = _PDF_FONTS["regular"]
        plot.categoryAxis.labels.fontSize = 6.5
        plot.valueAxis.labels.fontName = _PDF_FONTS["regular"]
        plot.valueAxis.labels.fontSize = 6.5
        plot.valueAxis.gridStrokeColor = HexColor("#E2ECE8")
    else:
        plot = VerticalBarChart()
        plot.x = 48
        plot.y = 38
        plot.width = width - 70
        plot.height = label_height - 46
        plot.data = [values]
        plot.categoryAxis.categoryNames = _adaptive_labels(short_labels, maximum=8)
        plot.bars[0].fillColor = HexColor("#164D50")
        plot.categoryAxis.labels.fontName = _PDF_FONTS["regular"]
        plot.categoryAxis.labels.fontSize = 6
        plot.categoryAxis.labels.angle = 45
        plot.categoryAxis.labels.dy = -8
        plot.valueAxis.labels.fontName = _PDF_FONTS["regular"]
        plot.valueAxis.labels.fontSize = 6.5
        plot.valueAxis.gridStrokeColor = HexColor("#E2ECE8")
    try:
        _axis = getattr(plot, "valueAxis", None)
        if _axis is not None and "values" in locals() and values:
            _minimum = min(values)
            _maximum = max(values)
            if _minimum >= 0:
                _axis.valueMin = 0
            else:
                _axis.valueMin = min(0.0, _minimum)
            if _maximum <= 0:
                _axis.valueMax = 0
    except Exception:
        pass
    drawing.add(plot)
    return drawing


def report_pdf(payload: dict[str, Any]) -> bytes:
    _register_pdf_fonts()
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_LEFT
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import (
        BaseDocTemplate,
        Frame,
        KeepTogether,
        PageBreak,
        PageTemplate,
        Paragraph,
        Spacer,
        Table,
        TableStyle,
    )

    report = payload["report"]
    currency = report.get("currency")
    dataset = report.get("dataset") or {}
    regular = _PDF_FONTS["regular"]
    bold = _PDF_FONTS["bold"]

    styles = getSampleStyleSheet()
    body = ParagraphStyle(
        "Body",
        parent=styles["BodyText"],
        fontName=regular,
        fontSize=9,
        leading=13,
        textColor=colors.HexColor("#1F2937"),
        spaceAfter=5,
        alignment=TA_LEFT,
    )
    small = ParagraphStyle("Small", parent=body, fontSize=7.5, leading=10, textColor=colors.HexColor("#475569"))
    h1 = ParagraphStyle("H1", parent=styles["Heading1"], fontName=bold, fontSize=18, textColor=colors.HexColor("#164D50"), spaceAfter=4)
    h2 = ParagraphStyle("H2", parent=styles["Heading2"], fontName=bold, fontSize=12, textColor=colors.HexColor("#164D50"), spaceBefore=8, spaceAfter=4, keepWithNext=1)
    h3 = ParagraphStyle("H3", parent=styles["Heading3"], fontName=bold, fontSize=9.5, textColor=colors.HexColor("#103D40"), spaceBefore=4, spaceAfter=2, keepWithNext=1)
    meta_style = ParagraphStyle("Meta", parent=small, fontSize=8)

    buffer = io.BytesIO()

    def footer(canvas, doc) -> None:
        canvas.saveState()
        canvas.setStrokeColor(colors.HexColor("#D8E3DF"))
        canvas.setLineWidth(0.5)
        canvas.line(18 * mm, 16 * mm, A4[0] - 18 * mm, 16 * mm)
        canvas.setFont(regular, 7)
        canvas.setFillColor(colors.HexColor("#64748B"))
        canvas.drawString(18 * mm, 11 * mm, "Data Analytics Hub")
        canvas.drawRightString(A4[0] - 18 * mm, 11 * mm, f"Page {doc.page}")
        canvas.restoreState()

    doc = BaseDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=18 * mm,
        bottomMargin=22 * mm,
        title=_pdf_safe(report.get("title") or "Report"),
        author="Data Analytics Hub",
        subject=_pdf_safe(f"Report for {dataset.get('filename', 'dataset')}"),
    )
    frame = Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id="content")
    doc.addPageTemplates([PageTemplate(id="main", frames=[frame], onPage=footer)])

    story: list[Any] = []
    width = doc.width

    def section_title(text: str) -> None:
        if story:
            story.append(Spacer(1, 4))
        from reportlab.platypus import CondPageBreak

        story.append(CondPageBreak(40 * mm))
        story.append(Paragraph(_pdf_safe(text), h2))

    def table(data: list[list[Any]], col_widths: list[float] | None = None, header: bool = True) -> None:
        if not data:
            return
        widths = col_widths or [width / len(data[0])] * len(data[0])
        rows = []
        for row_index, row in enumerate(data):
            cells = []
            for cell in row:
                if isinstance(cell, Paragraph):
                    cells.append(cell)
                else:
                    style = h3 if (header and row_index == 0) else small
                    cells.append(Paragraph(_pdf_safe(cell if cell is not None else "—"), style))
            rows.append(cells)
        table_obj = Table(rows, colWidths=widths, repeatRows=1 if header else 0)
        commands = [
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#D8E3DF")),
            ("LEFTPADDING", (0, 0), (-1, -1), 4),
            ("RIGHTPADDING", (0, 0), (-1, -1), 4),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
            ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F7FBF9")]),
        ]
        if header:
            commands.append(("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DDF5E9")))
        table_obj.setStyle(TableStyle(commands))
        story.append(KeepTogether([table_obj]))

    # --- Cover / header ----------------------------------------------------
    story.append(Paragraph("DATA ANALYTICS HUB", ParagraphStyle("Brand", parent=small, fontName=bold, fontSize=8, textColor=colors.HexColor("#3D8C86"), spaceAfter=2)))
    story.append(Paragraph(_pdf_safe(report.get("title") or "Report"), h1))
    story.append(
        Paragraph(
            _pdf_safe(
                f"{dataset.get('filename', 'Dataset')} · {report.get('version_label')} · "
                f"{report.get('template_label')}"
            ),
            meta_style,
        )
    )
    generated = str(report.get("generated_at") or "")[:19].replace("T", " ")
    story.append(
        Paragraph(
            _pdf_safe(
                f"Generated {generated} UTC · Currency: {currency or 'not set'} · "
                f"{dataset.get('rows', '—')} rows in scope"
            ),
            meta_style,
        )
    )
    story.append(Spacer(1, 6))
    story.append(Paragraph("<b>Filters</b>", h3))
    for part in report.get("filter_summary") or []:
        story.append(Paragraph("• " + _pdf_safe(part), small))
    story.append(Spacer(1, 6))

    sections = {item["id"] for item in payload.get("sections") or []}

    if "executive_summary" in sections:
        highlights = (payload.get("executive_summary") or {}).get("highlights") or []
        if highlights:
            row_data = [
                [
                    Paragraph(_pdf_safe(item.get("label")), small),
                    Paragraph(
                        _pdf_safe(
                            _pdf_metric(item.get("value"), item.get("format", "number"), currency)
                        ),
                        h3,
                    ),
                ]
                for item in highlights[:6]
            ]
            table(row_data, header=False)

        for paragraph in (payload.get("executive_summary") or {}).get("paragraphs") or []:
            story.append(Paragraph(_pdf_safe(paragraph), body))

    if "dataset_overview" in sections:
        overview = payload.get("dataset_overview") or {}
        section_title("Dataset overview")
        rows = [
            ["Dataset", overview.get("filename")],
            ["Version", overview.get("version_label")],
            ["Rows in scope", f"{overview.get('filtered_rows')} of {overview.get('total_rows')}"],
            ["Columns", overview.get("columns")],
            [
                "Date range",
                f"{overview.get('date_range', {}).get('min')} to {overview.get('date_range', {}).get('max')}"
                if overview.get("date_range")
                else "No mapped date column",
            ],
        ]
        mapping_roles = overview.get("mapped_roles") or {}
        if mapping_roles:
            rows.append(
                ["Mapped roles", ", ".join(f"{role}: {column}" for role, column in mapping_roles.items())]
            )
        table(rows, header=False)

    if "kpi_cards" in sections and payload.get("kpis"):
        from reportlab.platypus import CondPageBreak

        story.append(CondPageBreak(120 * mm))
        section_title("KPI summary")
        rows = [["KPI", "Value", "Definition"]]
        for kpi in payload["kpis"]:
            rows.append(
                [
                    kpi.get("label"),
                    _pdf_metric(kpi.get("value"), kpi.get("format"), currency),
                    kpi.get("definition"),
                ]
            )
        table(rows, [width * 0.3, width * 0.24, width * 0.46])

    if "revenue_analysis" in sections and payload.get("revenue_analysis"):
        analysis = payload["revenue_analysis"]
        section_title("Revenue analysis")
        rows = [["Measure", "Value"]]
        rows.append(["Total revenue", _pdf_metric(analysis.get("total"), "currency", currency)])
        if analysis.get("growth") is not None:
            rows.append(
                [
                    f"Growth ({analysis.get('comparison') or 'latest period'})",
                    _pdf_metric(analysis.get("growth"), "percent", currency),
                ]
            )
        if analysis.get("orders") is not None:
            rows.append(["Orders", group_indian(analysis.get("orders"))])
        if analysis.get("average_order_value") is not None:
            rows.append(
                ["Average order value", _pdf_metric(analysis.get("average_order_value"), "currency", currency)]
            )
        table(rows, [width * 0.5, width * 0.5])

    chart_ids_by_section: dict[str, list[dict[str, Any]]] = {}
    for item in payload.get("charts") or []:
        chart_ids_by_section.setdefault(item.get("section"), []).append(item)
    for section, title_text in (
        ("product_performance", "Product performance"),
        ("category_performance", "Category performance"),
        ("geographic_performance", "Geographic performance"),
        ("time_trends", "Time trends"),
    ):
        if section not in sections:
            continue
        items = chart_ids_by_section.get(section) or []
        if not items:
            continue
        from reportlab.platypus import CondPageBreak

        if title_text == "Time trends":
            story.append(PageBreak())
        else:
            story.append(CondPageBreak(90 * mm))
        section_title(title_text)
        for item in items:
            drawing = _chart_drawing(item["chart"], width)
            if drawing is not None:
                story.append(KeepTogether([drawing, Spacer(1, 4)]))
            rows = item["chart"].get("rows") or []
            if rows:
                series_name = (item["chart"].get("series") or ["Value"])[0]
                data = [["Label", "Value"]]
                shown = min(20, len(rows))
                for entry in rows[:shown]:
                    data.append(
                        [
                            entry.get("label"),
                            _pdf_metric(
                                entry.get(series_name, entry.get("Value")),
                                item["chart"].get("format", "number"),
                                currency,
                            ),
                        ]
                    )
                table(data, [width * 0.6, width * 0.4])
                if len(rows) > shown:
                    story.append(
                        Paragraph(
                            _pdf_safe(
                                f"Showing {shown} of {len(rows)} periods. The Excel export contains the complete table."
                            ),
                            small,
                        )
                    )

    if "data_quality" in sections and payload.get("data_quality"):
        quality = payload["data_quality"]
        section_title("Data quality")
        story.append(
            Paragraph(
                _pdf_safe(
                    f"Structural quality score {quality.get('structural_quality_score', quality.get('quality_score'))}/100 "
                    f"({quality.get('quality_label')}), "
                    f"{group_indian(quality.get('missing_cells'))} missing cells "
                    f"({quality.get('missing_pct')}%), "
                    f"{group_indian(quality.get('duplicate_rows'))} duplicate rows "
                    f"({quality.get('duplicate_pct')}%). "
                    f"Business anomalies flagged (separate from the structural score): {quality.get('business_anomaly_count', 0)}."
                ),
                body,
            )
        )
        for issue in quality.get("issues") or []:
            story.append(Paragraph("• " + _pdf_safe(issue), small))
        if quality.get("business_anomalies"):
            story.append(Paragraph("Business anomalies requiring review", h3))
            for anomaly in quality.get("business_anomalies") or []:
                story.append(Paragraph("• " + _pdf_safe(anomaly), small))
        if quality.get("problem_columns"):
            rows = [["Column", "Missing", "Missing %"]]
            for column in quality["problem_columns"][:20]:
                rows.append(
                    [
                        column.get("name"),
                        group_indian(column.get("missing_count") or 0),
                        _pdf_metric(column.get("missing_pct"), "percent", currency),
                    ]
                )
            table(rows, [width * 0.6, width * 0.2, width * 0.2])

    if "insights" in sections and payload.get("insights"):
        section_title("Automatic insights")
        for insight in payload["insights"]:
            story.append(Paragraph(_pdf_safe(str(insight.get("title"))), h3))
            story.append(Paragraph(_pdf_safe(str(insight.get("detail"))), body))
            for evidence in insight.get("evidence") or []:
                story.append(Paragraph("• " + _pdf_safe(evidence), small))
            story.append(Spacer(1, 3))

    if "recommendations" in sections and payload.get("recommendations"):
        section_title("Business recommendations")
        for item in payload["recommendations"]:
            block = [
                Paragraph(
                    _pdf_safe(
                        f"[{str(item.get('priority', '')).upper()}] {item.get('title')}"
                    ),
                    h3,
                ),
                Paragraph(_pdf_safe(str(item.get("summary"))), body),
                Paragraph("<b>Action:</b> " + _pdf_safe(str(item.get("action"))), body),
            ]
            for evidence in (item.get("evidence") or [])[:4]:
                block.append(Paragraph("• " + _pdf_safe(evidence), small))
            block.append(Spacer(1, 3))
            story.append(KeepTogether(block))

    if "forecast" in sections:
        forecast = payload.get("forecast")
        if forecast:
            section_title("Forecast results")
            if forecast.get("status") == "ok":
                model = forecast.get("model") or {}
                validation = forecast.get("validation") or {}
                story.append(
                    Paragraph(
                        _pdf_safe(
                            f"{forecast.get('frequency_label')} forecast of "
                            f"{forecast.get('target_label')} over "
                            f"{forecast.get('horizon')} periods using {model.get('label')}. "
                            f"Holdout MAE {validation.get('mae')}, RMSE {validation.get('rmse')}, "
                            f"MAPE {validation.get('mape')}."
                        ),
                        body,
                    )
                )
                rows = [["Period", "Value", "Kind"]]
                for point in (forecast.get("forecast") or [])[:24]:
                    rows.append(
                        [
                            point.get("label"),
                            _pdf_metric(
                                point.get("value"),
                                forecast.get("target_format", "number"),
                                currency,
                            ),
                            "Forecast",
                        ]
                    )
                for point in (forecast.get("history") or [])[:12]:
                    rows.append(
                        [
                            point.get("label"),
                            _pdf_metric(
                                point.get("value"),
                                forecast.get("target_format", "number"),
                                currency,
                            ),
                            "History",
                        ]
                    )
                table(rows, [width * 0.5, width * 0.3, width * 0.2])
            else:
                story.append(
                    Paragraph(
                        _pdf_safe(
                            forecast.get("message")
                            or "There is not enough history for an honest forecast."
                        ),
                        body,
                    )
                )

    if "data_tables" in sections:
        for key, title_text in (
            ("product", "Product table"),
            ("category", "Category table"),
            ("location", "Location table"),
            ("time", "Time table"),
            ("filtered", "Filtered data preview"),
        ):
            table_data = (payload.get("tables") or {}).get(key)
            if not table_data:
                continue
            from reportlab.platypus import CondPageBreak

            story.append(CondPageBreak(110 * mm))
            section_title(title_text)
            columns = [str(column) for column in table_data.get("columns") or []]
            display_columns = [_display_column_name(column) for column in columns]
            rows = [display_columns]
            value_format = "number"
            if len(columns) > 1 and "revenue" in columns[1].lower():
                value_format = "currency"
            elif len(columns) > 1 and "value" in columns[1].lower():
                value_format = "currency"
            for entry in (table_data.get("rows") or [])[:40]:
                formatted = []
                for index in range(len(columns)):
                    raw = entry[index] if index < len(entry) else ""
                    if isinstance(raw, str):
                        try:
                            _number = float(raw.strip())
                            if _number.is_integer():
                                raw = int(_number)
                        except ValueError:
                            pass
                    if key != "filtered" and index == 1:
                        formatted.append(
                            _pdf_metric(raw, value_format, currency)
                            if isinstance(raw, (int, float)) and not isinstance(raw, bool)
                            else raw
                        )
                    elif key != "filtered" and index == 2 and len(columns) == 3:
                        formatted.append(
                            _pdf_metric(raw, "percent", currency)
                            if isinstance(raw, (int, float)) and not isinstance(raw, bool)
                            else raw
                        )
                    else:
                        formatted.append(raw)
                rows.append(formatted)
            table(rows)
            if table_data.get("truncated"):
                story.append(
                    Paragraph(
                        _pdf_safe(
                            f"Showing {table_data.get('shown')} of {table_data.get('total_rows')} rows. "
                            "The Excel export contains the complete table."
                        ),
                        small,
                    )
                )

    if "methodology" in sections:
        methodology = payload.get("methodology") or {}
        section_title("Methodology")
        for line in methodology.get("text") or []:
            story.append(Paragraph("• " + _pdf_safe(line), small))
        story.append(Paragraph("Limitations", h3))
        for line in methodology.get("limitations") or []:
            story.append(Paragraph("• " + _pdf_safe(line), small))

    if payload.get("warnings"):
        section_title("Calculation notes")
        for warning in payload["warnings"]:
            story.append(Paragraph("• " + _pdf_safe(warning), small))

    doc.build(story)
    return buffer.getvalue()


def dataset_xlsx(frame: pd.DataFrame, sheet_name: str = "Data") -> bytes:
    workbook = Workbook()
    ws = workbook.active
    ws.title = sheet_name[:31]
    row = _sheet_title(ws, sheet_name)
    _write_table(
        ws,
        [str(column) for column in frame.columns],
        _frame_rows(frame, limit=200_000),
        start_row=row,
        column_formats=_frame_formats(frame),
    )
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def write_export(path: Path, data: bytes) -> None:
    """Write bytes atomically; used by tests and downloadable responses alike."""

    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)
