"""Application settings.

Every value has a safe default so the app runs with no .env file. Dataset
limits are enforced in the parser and persistent store, not only in the
browser. Local persistence uses a SQLite file plus generated folders under
``DATA_DIR``; no cloud service is required.
"""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Data Analytics Hub API"
    app_version: str = "0.6.0"
    stage: int = 6
    environment: str = "development"

    # Comma-separated list of allowed browser origins.
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # --- Dataset limits (Stage 2) -------------------------------------------
    # Largest upload accepted, in megabytes.
    max_upload_mb: int = 15
    # Hard ceiling on parsed rows, to keep profiling and cleaning predictable.
    max_dataset_rows: int = 200_000
    # Previews are paginated; this bounds a single page request.
    max_preview_page_size: int = 100
    # Retained for API compatibility; persisted datasets no longer expire.
    dataset_ttl_minutes: int = 60
    max_stored_datasets: int = 25
    # The persistent dataset library is capped so local storage cannot grow
    # without bound. Old uploads can be deleted from the Datasets page.
    max_saved_datasets: int = 100

    # --- Local persistence (Stage 4.2 preparation) --------------------------
    # Relative paths resolve from the backend working directory. Uploaded
    # files and metadata stay on this machine; no cloud storage is used.
    data_dir: str = "data"

    @property
    def data_path(self) -> Path:
        return Path(self.data_dir).expanduser().resolve()

    @property
    def database_path(self) -> Path:
        return self.data_path / "salesiq.sqlite3"

    @property
    def dataset_storage_path(self) -> Path:
        return self.data_path / "datasets"

    # --- AI assistant (Stage 4.1) -------------------------------------------
    # Optional OpenAI-compatible explanation provider. With no key the
    # assistant runs entirely on deterministic, allowlisted calculations.
    # Only computed facts and aggregates are sent to the provider — never
    # uploaded rows or the original file.
    ai_api_key: str = ""
    ai_base_url: str = "https://api.openai.com/v1"
    ai_model: str = "gpt-4o-mini"
    ai_timeout_seconds: float = 15.0
    # Questions per dataset per minute. Protects shared backend capacity.
    assistant_questions_per_minute: int = 30
    assistant_max_question_length: int = 500
    # How many recent turns are restored and sent as context.
    assistant_history_limit: int = 100

    @property
    def ai_configured(self) -> bool:
        return bool(self.ai_api_key.strip())

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024

    @property
    def session_isolation_enabled(self) -> bool:
        return self.environment.lower() == "production"


@lru_cache
def get_settings() -> Settings:
    return Settings()
