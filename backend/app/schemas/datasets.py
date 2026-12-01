"""Request models for the dataset endpoints.

Everything the client can change is validated here: strategies are limited to
known values, names are length-bounded, and unknown fields are rejected so a
typo cannot silently skip an option.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class NumericMissingOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strategy: Literal["none", "mean", "median", "zero", "drop_rows"] = "none"
    columns: list[str] = Field(default_factory=list, max_length=500)


class TextMissingOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strategy: Literal["none", "mode", "custom", "drop_rows"] = "none"
    custom_value: str | None = Field(default=None, max_length=200)
    columns: list[str] = Field(default_factory=list, max_length=500)


class OutlierOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    strategy: Literal["none", "cap", "remove", "flag"] = "none"
    columns: list[str] = Field(default_factory=list, max_length=500)


class RenamePair(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: str = Field(min_length=1, max_length=300)
    target: str = Field(min_length=1, max_length=300)


class CleanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    trim_whitespace: bool = True
    standardize_text: bool = False
    normalize_categories: bool = False
    standardize_dates: bool = True
    convert_types: bool = True
    remove_duplicates: bool = False
    numeric_missing: NumericMissingOptions = Field(default_factory=NumericMissingOptions)
    text_missing: TextMissingOptions = Field(default_factory=TextMissingOptions)
    outliers: OutlierOptions = Field(default_factory=OutlierOptions)
    rename_columns: list[RenamePair] = Field(default_factory=list, max_length=200)
    drop_columns: list[str] = Field(default_factory=list, max_length=500)
