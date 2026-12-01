"""Middleware for Data Analytics Hub."""

from __future__ import annotations

import uuid

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.config import get_settings
from app.core.session import (
    SESSION_COOKIE,
    reset_current_session,
    set_current_session,
)


class SessionMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next) -> Response:
        session_id = request.cookies.get(SESSION_COOKIE)
        issued = False
        if not session_id:
            session_id = uuid.uuid4().hex
            issued = True

        token = set_current_session(session_id)
        try:
            response = await call_next(request)
        finally:
            reset_current_session(token)

        if issued:
            settings = get_settings()
            secure = settings.environment.lower() == "production"
            response.set_cookie(
                SESSION_COOKIE,
                session_id,
                httponly=True,
                samesite="lax",
                secure=secure,
                max_age=60 * 60 * 24 * 30,
                path="/",
            )
        return response