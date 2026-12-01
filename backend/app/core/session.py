"""Request-scoped session helpers.

A lightweight session cookie gives each browser a stable id. In production
deployments this id scopes datasets, reports and dashboards so visitors cannot
read or delete each other's data. In local development the isolation is
disabled so the developer's existing library stays visible.
"""

from __future__ import annotations

import contextvars
from typing import Optional

SESSION_COOKIE = "dah_session"

_current_session_id: contextvars.ContextVar[Optional[str]] = contextvars.ContextVar(
    "dah_session_id", default=None
)


def set_current_session(session_id: str) -> contextvars.Token:
    return _current_session_id.set(session_id)


def reset_current_session(token: contextvars.Token) -> None:
    _current_session_id.reset(token)


def get_current_session_id() -> Optional[str]:
    return _current_session_id.get()


def current_session_or_anonymous() -> str:
    value = _current_session_id.get()
    if value and value.strip():
        return value.strip()
    return "anonymous"