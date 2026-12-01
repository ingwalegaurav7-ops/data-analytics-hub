"""Optional AI explanation provider for the Stage 4.1 assistant.

The calculations always happen in Python/pandas. This module is only ever given
a compact JSON payload of already-calculated facts, aggregates and dataset
metadata — never uploaded rows, never the original file, and never a request to
execute code.

With no ``AI_API_KEY`` configured the assistant stays in deterministic mode and
this module is not called. Any provider failure is reported to the caller so the
deterministic answer can still be returned unchanged.
"""

from __future__ import annotations

import json
import logging
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from app.core.config import Settings, get_settings

logger = logging.getLogger(__name__)

MAX_EXPLANATION_CHARS = 700
MAX_FACT_CHARS = 4_000

SYSTEM_PROMPT = (
    "You are the explanation layer of a business data assistant. You are given "
    "facts that were already calculated by a deterministic Python engine from "
    "the user's uploaded dataset. Explain those facts in at most two short, "
    "plain-English sentences for a non-technical business user. Rules: never do "
    "arithmetic, never invent numbers, columns, causes or business claims, never "
    "change or recalculate a value, and never answer questions the facts do not "
    "cover. Refer to amounts exactly as they appear in the facts. Do not use "
    "markdown headings or bullet lists."
)


class AIUnavailable(Exception):
    """Raised when a configured provider cannot produce an explanation."""


def provider_status(settings: Settings | None = None) -> dict[str, Any]:
    settings = settings or get_settings()
    configured = settings.ai_configured
    return {
        "mode": "ai" if configured else "deterministic",
        "ai_configured": configured,
        "provider": "OpenAI-compatible" if configured else "none",
        "model": settings.ai_model if configured else None,
        "note": (
            "Calculations are always deterministic; the AI only explains the computed facts."
            if configured
            else "No AI key is configured. Answers use the deterministic calculation engine only."
        ),
    }


def _endpoint(base_url: str) -> str:
    parsed = urllib.parse.urlparse(base_url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise AIUnavailable("The configured AI base URL is not a valid http(s) endpoint.")
    return f"{base_url.rstrip('/')}/chat/completions"


def explain(
    question: str,
    facts: dict[str, Any],
    settings: Settings | None = None,
) -> str:
    """Return a short explanation of already-computed facts.

    The payload is deliberately compact and aggregated. Nothing is retried, so
    a slow provider never blocks a deterministic answer for long.
    """

    settings = settings or get_settings()
    if not settings.ai_configured:
        raise AIUnavailable("No AI provider is configured.")

    payload = json.dumps(facts, ensure_ascii=False, default=str)
    if len(payload) > MAX_FACT_CHARS:
        payload = payload[:MAX_FACT_CHARS]

    body = json.dumps(
        {
            "model": settings.ai_model,
            "temperature": 0.2,
            "max_tokens": 180,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {
                    "role": "user",
                    "content": (
                        f"Question: {question.strip()[:500]}\n"
                        f"Calculated facts (JSON): {payload}\n"
                        "Explain these facts without recalculating anything."
                    ),
                },
            ],
        }
    ).encode("utf-8")

    request = urllib.request.Request(
        _endpoint(settings.ai_base_url),
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "Authorization": f"Bearer {settings.ai_api_key.strip()}",
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=settings.ai_timeout_seconds) as response:
            raw = response.read(256_000)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        logger.info("AI explanation provider unavailable: %s", exc)
        raise AIUnavailable("The AI explanation provider could not be reached.") from exc
    except Exception as exc:  # pragma: no cover - defensive
        logger.exception("Unexpected AI provider failure")
        raise AIUnavailable("The AI explanation provider failed.") from exc

    try:
        parsed = json.loads(raw.decode("utf-8"))
        content = parsed["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise AIUnavailable("The AI provider returned an unexpected response.") from exc

    if not isinstance(content, str) or not content.strip():
        raise AIUnavailable("The AI provider returned an empty explanation.")
    return content.strip()[:MAX_EXPLANATION_CHARS]
