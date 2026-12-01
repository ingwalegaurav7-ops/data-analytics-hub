"""Downloadable exports: cleaned CSV, cleaned XLSX and a cleaning summary."""

from __future__ import annotations

import io
from datetime import datetime

import pandas as pd
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from app.services.cleaning import exported_frame, summary_markdown
from app.services.parsing import safe_stem


def download_name(record, extension: str) -> str:
    stem = safe_stem(record.filename)
    return f"{stem}-cleaned.{extension}"


def summary_name(record) -> str:
    return f"{safe_stem(record.filename)}-cleaning-summary.md"


def csv_bytes(record) -> bytes:
    frame = exported_frame(record)
    return frame.to_csv(index=False).encode("utf-8-sig")


def xlsx_bytes(record) -> bytes:
    frame = exported_frame(record)
    buffer = io.BytesIO()
    with pd.ExcelWriter(buffer, engine="openpyxl") as writer:
        frame.to_excel(writer, index=False, sheet_name="Cleaned data")
        sheet = writer.sheets["Cleaned data"]
        header_fill = PatternFill("solid", fgColor="DDF5E9")
        for index, column in enumerate(frame.columns, start=1):
            cell = sheet.cell(row=1, column=index)
            cell.font = Font(bold=True, color="164D50")
            cell.fill = header_fill
            cell.alignment = Alignment(vertical="center")
            width = max(
                12,
                min(
                    48,
                    max(
                        len(str(column)),
                        *(len(str(v)) for v in frame[column].head(200) if v is not None),
                        0,
                    )
                    + 2,
                ),
            )
            sheet.column_dimensions[get_column_letter(index)].width = width
        sheet.freeze_panes = "A2"
    return buffer.getvalue()


def summary_bytes(record) -> bytes:
    text = summary_markdown(record)
    text += f"\nGenerated {datetime.now().isoformat(timespec='seconds')}\n"
    return text.encode("utf-8")
