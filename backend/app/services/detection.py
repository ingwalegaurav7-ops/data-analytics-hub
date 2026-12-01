"""Type, date and identifier detection.

Uploaded values are stored exactly as they arrived (as text), so every decision
about a column being numeric, a date or an identifier is made here, from the
values themselves. Nothing is coerced until the user asks for it.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime
from math import ceil

import pandas as pd

# --- Numeric ---------------------------------------------------------------

_NUMERIC_RE = re.compile(r"^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$")
_INTEGER_RE = re.compile(r"^[+-]?\d+$")
_LEADING_ZERO_RE = re.compile(r"^[+-]?0\d+$")

# Column names that hold categorical codes rather than measurements. These are
# never averaged, median-filled or treated as numbers on export.
_IDENTIFIER_TOKENS = {
    "id",
    "ids",
    "code",
    "codes",
    "pin",
    "pincode",
    "zip",
    "zipcode",
    "postal",
    "postcode",
    "phone",
    "mobile",
    "contact",
    "account",
    "acct",
    "invoice",
    "order",
    "orderno",
    "sku",
    "ref",
    "reference",
    "roll",
    "rollno",
    "employee",
    "emp",
}

# Markers treated as missing in uploaded data. "na"/"n/a" are deliberately
# excluded: they are common literal values, and counting them as blank made a
# user's custom fill of "n/a" vanish as soon as the column was read back.
MISSING_TOKENS = {"", "nan", "null", "none", "-", "--"}


def is_blank(value: object) -> bool:
    """True for values we treat as missing. Case-insensitive NA markers count."""
    if value is None:
        return True
    if isinstance(value, float) and pd.isna(value):
        return True
    if isinstance(value, str):
        return value.strip().lower() in MISSING_TOKENS
    return False


def blank_mask(series: pd.Series) -> pd.Series:
    """Vectorised equivalent of ``is_blank`` for a whole column."""
    text = series.astype("string").str.strip().str.lower()
    return series.isna() | text.isin(MISSING_TOKENS)


def non_blank_values(series: pd.Series) -> list[str]:
    # Keep this vectorised: it is called for every column during profiling and
    # analytics and a Python callback per cell dominates large uploads.
    mask = blank_mask(series)
    return series[~mask].astype(str).tolist()


def parse_numeric(values: list[str]) -> tuple[list[float], int]:
    """Return parsed numbers and how many non-blank values were not numeric."""
    if not values:
        return [], 0
    # Vectorise for large columns; profiling runs this over every column and a
    # per-cell Python loop is one of the largest costs on 20k+ row uploads.
    if len(values) >= 500:
        text = pd.Series(values, dtype="string").str.strip()
        parsed = pd.to_numeric(
            text.where(text.str.fullmatch(_NUMERIC_RE.pattern)), errors="coerce"
        )
        invalid = int(parsed.isna().sum())
        return parsed.dropna().tolist(), invalid

    numbers: list[float] = []
    invalid = 0
    for raw in values:
        text = raw.strip()
        if not _NUMERIC_RE.match(text):
            invalid += 1
            continue
        try:
            numbers.append(float(text))
        except ValueError:
            invalid += 1
    return numbers, invalid


def is_identifier_name(name: str) -> bool:
    tokens = [t for t in re.split(r"[^a-z0-9]+", name.lower()) if t]
    return any(token in _IDENTIFIER_TOKENS for token in tokens)


def looks_like_identifier(series: pd.Series, name: str) -> bool:
    """Conservative identifier test used to protect codes from numeric edits."""
    values = non_blank_values(series)
    if not values:
        return False
    if is_identifier_name(name):
        return True
    if any(_LEADING_ZERO_RE.match(v.strip()) for v in values):
        return True
    return False


# --- Booleans --------------------------------------------------------------

_TRUE = {"true", "yes", "y"}
_FALSE = {"false", "no", "n"}


def is_boolean_like(series: pd.Series) -> bool:
    # The cheap distinct check avoids materialising a set for numeric, ID and
    # free-text columns during profiling and table rendering.
    if int(series[~blank_mask(series)].nunique(dropna=True)) > 2:
        return False
    values = {v.strip().lower() for v in non_blank_values(series)}
    if not values:
        return False
    return values <= (_TRUE | _FALSE)


# --- Dates -----------------------------------------------------------------

# A column counts as a date when one format explains at least this share of
# its non-blank values. A few bad cells then become "invalid" (and are reported)
# instead of forcing the whole column to be treated as text.
DATE_MIN_COVERAGE = 0.75

# (strptime format, human label). Ordered so ISO is preferred when several
# formats would match the same values.
DATE_FORMATS: list[tuple[str, str]] = [
    ("%Y-%m-%d", "YYYY-MM-DD"),
    ("%Y/%m/%d", "YYYY/MM/DD"),
    ("%Y-%m-%d %H:%M:%S", "YYYY-MM-DD HH:MM:SS"),
    ("%Y-%m-%dT%H:%M:%S", "ISO 8601 timestamp"),
    ("%d-%m-%Y", "DD-MM-YYYY"),
    ("%d/%m/%Y", "DD/MM/YYYY"),
    ("%m/%d/%Y", "MM/DD/YYYY"),
    ("%d-%b-%Y", "DD-Mon-YYYY"),
    ("%d %b %Y", "DD Mon YYYY"),
    ("%b %d, %Y", "Mon DD, YYYY"),
]


@dataclass
class DateDetection:
    format: str | None = None
    label: str | None = None
    ambiguous: bool = False
    parsed: int = 0
    invalid: int = 0
    invalid_examples: list[str] = field(default_factory=list)
    candidates: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return bool(self.format) and not self.ambiguous and self.parsed > 0


def _matches(text: str, fmt: str) -> bool:
    try:
        datetime.strptime(text, fmt)
        return True
    except ValueError:
        return False


def detect_dates(series: pd.Series, sample_limit: int = 200) -> DateDetection:
    """Find a single unambiguous date format for a column.

    A column only counts as a date when every sampled value matches the same
    format. ``01/02/2024`` therefore stays ambiguous rather than being guessed
    as DD/MM or MM/DD.
    """
    values = non_blank_values(series)
    if not values:
        return DateDetection()
    if len(values) > sample_limit:
        step = max(1, len(values) // sample_limit)
        values = values[::step]

    required = max(1, ceil(len(values) * DATE_MIN_COVERAGE))
    matching: list[tuple[str, str]] = []
    for fmt, label in DATE_FORMATS:
        if sum(1 for value in values if _matches(value.strip(), fmt)) >= required:
            matching.append((fmt, label))

    if len(matching) == 1:
        fmt, label = matching[0]
        parsed = pd.to_datetime(series, format=fmt, errors="coerce")
        total_non_blank = len(non_blank_values(series))
        valid = int(parsed.notna().sum())
        invalid = max(0, total_non_blank - valid)
        examples: list[str] = []
        if invalid:
            mask = series.map(lambda v: not is_blank(v)) & parsed.isna()
            examples = [str(v) for v in series[mask].tolist()[:3]]
        return DateDetection(
            format=fmt,
            label=label,
            parsed=valid,
            invalid=invalid,
            invalid_examples=examples,
            candidates=[label],
        )

    if len(matching) > 1:
        return DateDetection(ambiguous=True, candidates=[label for _, label in matching])

    return DateDetection()


def format_date_value(value: str, fmt: str) -> str | None:
    try:
        return datetime.strptime(value.strip(), fmt).date().isoformat()
    except ValueError:
        return None


# --- Column kinds ----------------------------------------------------------


def detect_kind(series: pd.Series, name: str) -> tuple[str, dict]:
    """Classify a column and return (kind, extra detection detail).

    Kinds are: numeric, date, boolean, text, empty.
    """
    values = non_blank_values(series)
    if not values:
        return "empty", {}

    if is_boolean_like(series):
        return "boolean", {"unique_values": sorted({v.strip().lower() for v in values})}

    numbers, invalid = parse_numeric(values)
    if numbers and invalid == 0:
        return "numeric", {
            "identifier_like": looks_like_identifier(series, name),
            "leading_zero": any(_LEADING_ZERO_RE.match(v.strip()) for v in values),
            "integer_only": all(_INTEGER_RE.match(v.strip()) for v in values),
        }

    dates = detect_dates(series)
    if dates.ok:
        return "date", {
            "format": dates.format,
            "format_label": dates.label,
            "ambiguous": False,
        }
    if dates.ambiguous:
        # Ambiguous dates are reported as text with a warning, never converted.
        return "text", {"date_candidates": dates.candidates, "date_ambiguous": True}

    return "text", {}


KIND_LABELS = {
    "numeric": "Number",
    "date": "Date",
    "boolean": "Boolean",
    "text": "Text",
    "empty": "Empty",
}


def to_numeric_series(series: pd.Series) -> tuple[pd.Series, pd.Series]:
    """Return (numeric values with NaN for missing, mask of unparseable cells)."""
    cleaned = series.map(lambda v: "" if is_blank(v) else str(v).strip())
    numeric = pd.to_numeric(cleaned, errors="coerce")
    invalid = cleaned.ne("") & numeric.isna()
    return numeric, invalid
