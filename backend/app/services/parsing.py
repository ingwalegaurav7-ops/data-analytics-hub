"""Safe parsing of uploaded CSV, XLSX and XLS files.

Parsing never writes to disk and never trusts the filename: the extension is
checked against an allowlist, the bytes are capped by the caller, and the data
is read into a DataFrame of strings so no value is silently altered.
"""

from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime

import pandas as pd

from app.core.config import get_settings

ALLOWED_EXTENSIONS: dict[str, str] = {
    ".csv": "CSV",
    ".xlsx": "XLSX",
    ".xls": "XLS",
}


class ParseError(Exception):
    """A parse failure with a message that is safe to show to the user."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


def file_extension(filename: str) -> str:
    match = re.search(r"(\.[A-Za-z0-9]+)$", filename.strip())
    return match.group(1).lower() if match else ""


def detect_file_type(filename: str) -> str:
    extension = file_extension(filename)
    if extension not in ALLOWED_EXTENSIONS:
        allowed = ", ".join(sorted(ALLOWED_EXTENSIONS))
        raise ParseError(f"Unsupported file type. Please upload a {allowed} file.")
    return ALLOWED_EXTENSIONS[extension]


def safe_stem(filename: str) -> str:
    """A conservative stem for generated download names (no path parts)."""
    base = filename.replace("\\", "/").split("/")[-1]
    stem = base[: -len(file_extension(base))] if file_extension(base) else base
    stem = re.sub(r"[^A-Za-z0-9._-]+", "-", stem).strip("-._")
    return stem or "dataset"


def parse_dataset(filename: str, data: bytes) -> tuple[pd.DataFrame, str]:
    """Parse bytes into a string DataFrame and return (frame, file_type)."""
    settings = get_settings()
    file_type = detect_file_type(filename)

    if not data:
        raise ParseError("That file is empty. Choose a file that contains data.")

    if file_type == "CSV":
        frame = _read_csv(data)
    else:
        frame = _read_excel(data, file_type)

    frame = _normalise_columns(frame)

    if frame.shape[1] == 0:
        raise ParseError("No columns were found in this file.")
    if frame.shape[0] == 0:
        raise ParseError("This file has a header row but no data rows.")
    if frame.shape[0] > settings.max_dataset_rows:
        raise ParseError(
            f"This file has {frame.shape[0]:,} rows, which is over the "
            f"{settings.max_dataset_rows:,} row limit for a single upload."
        )

    frame = frame.reset_index(drop=True)
    return frame, file_type


def _decode_csv(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise ParseError("This file could not be read as text. Is it really a CSV file?")


def _sniff_delimiter(text: str) -> str:
    sample = text[:8192]
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
    except csv.Error:
        return ","


def _read_csv(data: bytes) -> pd.DataFrame:
    text = _decode_csv(data)
    if not text.strip():
        raise ParseError("That file is empty. Choose a file that contains data.")

    delimiter = _sniff_delimiter(text)
    try:
        frame = pd.read_csv(
            io.StringIO(text),
            sep=delimiter,
            dtype=str,
            keep_default_na=False,
            na_filter=False,
            skip_blank_lines=True,
        )
    except (pd.errors.ParserError, pd.errors.EmptyDataError, UnicodeError) as exc:
        raise ParseError(
            "This CSV could not be parsed. Check that every row has the same "
            "number of columns and that the file is not corrupt."
        ) from exc

    return frame


def _excel_cell_to_text(value: object) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    if isinstance(value, (datetime, date, pd.Timestamp)):
        if isinstance(value, datetime) and value.time() != datetime.min.time():
            return value.strftime("%Y-%m-%d %H:%M:%S")
        return value.strftime("%Y-%m-%d")
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    return str(value)


def _read_excel(data: bytes, file_type: str) -> pd.DataFrame:
    engine = "openpyxl" if file_type == "XLSX" else "xlrd"
    try:
        raw = pd.read_excel(
            io.BytesIO(data),
            sheet_name=0,
            header=0,
            dtype=object,
            engine=engine,
        )
    except Exception as exc:  # openpyxl/xlrd raise several different types
        raise ParseError(
            "This Excel file could not be read. It may be corrupt, password "
            "protected, or saved in an unsupported format."
        ) from exc

    if raw.shape[1] == 0 or raw.shape[0] == 0:
        raise ParseError("This spreadsheet has no data rows.")

    frame = raw.astype(object).map(_excel_cell_to_text)
    return frame


def _normalise_columns(frame: pd.DataFrame) -> pd.DataFrame:
    """Give every column a non-empty, unique, human-readable name."""
    names: list[str] = []
    seen: dict[str, int] = {}
    for index, raw in enumerate(frame.columns):
        name = str(raw).strip()
        if not name or name.lower().startswith("unnamed:"):
            name = f"Column {index + 1}"
        if name in seen:
            seen[name] += 1
            name = f"{name} ({seen[name]})"
        else:
            seen[name] = 1
        names.append(name)
    frame.columns = names
    return frame
