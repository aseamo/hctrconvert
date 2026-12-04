"""
HctrConvert — HTTP Middleware
──────────────────────────────
Adds validated request correlation IDs, latency timing, sliding-window rate
limiting on conversion uploads, and hardened HTTP security headers.

NOTE ON SCALING:
- The built-in rate limiter uses an in-memory per-process sliding window.
  Multi-worker / multi-instance deployments should enforce rate limits in a
  shared store (e.g., Redis) or at the reverse proxy / API gateway layer.
"""
from __future__ import annotations

import math
import re
import time
import uuid
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.core.config import get_settings

REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]{1,64}$")

CONTENT_SECURITY_POLICY = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdnjs.cloudflare.com; "
    "font-src 'self' https://fonts.gstatic.com https://cdnjs.cloudflare.com; "
    "img-src 'self' data: blob:; "
    "connect-src 'self' http://localhost:8001 http://127.0.0.1:8001; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'none'"
)

_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limiter() -> None:
    """Clear tracked request timestamps (used by automated tests)."""
    _rate_buckets.clear()


def _sanitize_request_id(raw: str | None) -> str:
    if raw and REQUEST_ID_RE.fullmatch(raw):
        return raw
    return uuid.uuid4().hex[:12]


def _get_client_ip(request: Request, trust_proxy_headers: bool) -> str:
    if trust_proxy_headers:
        forwarded_for = request.headers.get("X-Forwarded-For", "")
        if forwarded_for:
            first_hop = forwarded_for.split(",")[0].strip()
            if first_hop:
                return first_hop
    return request.client.host if request.client else "unknown"


def _check_rate_limit(client_ip: str, max_requests: int, window_seconds: int) -> int | None:
    """Record request timestamp and return Retry-After seconds if limit exceeded."""
    if max_requests <= 0 or window_seconds <= 0:
        return None

    now = time.monotonic()
    cutoff = now - window_seconds
    bucket = _rate_buckets[client_ip]

    while bucket and bucket[0] <= cutoff:
        bucket.popleft()

    if len(bucket) >= max_requests:
        retry_after = max(1, math.ceil(window_seconds - (now - bucket[0])))
        return retry_after

    bucket.append(now)
    return None


def _attach_security_headers(
    response: Response,
    request: Request,
    request_id: str,
    elapsed_ms: float,
    trust_proxy_headers: bool,
) -> Response:
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=(), payment=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    response.headers["Content-Security-Policy"] = CONTENT_SECURITY_POLICY

    is_https = request.url.scheme == "https" or (
        trust_proxy_headers and request.headers.get("X-Forwarded-Proto", "").lower() == "https"
    )
    if is_https:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"

    return response


class ObservabilityAndSecurityMiddleware(BaseHTTPMiddleware):
    """Attach safe request ID, enforce /convert rate limits, and set security headers."""

    async def dispatch(self, request: Request, call_next) -> Response:
        settings = get_settings()
        request_id = _sanitize_request_id(request.headers.get("X-Request-ID"))
        request.state.request_id = request_id
        start = time.perf_counter()

        if request.method == "POST" and request.url.path == "/convert":
            client_ip = _get_client_ip(request, settings.TRUST_PROXY_HEADERS)
            retry_after = _check_rate_limit(
                client_ip,
                settings.RATE_LIMIT_REQUESTS,
                settings.RATE_LIMIT_WINDOW_SECONDS,
            )
            if retry_after is not None:
                response = JSONResponse(
                    status_code=429,
                    content={
                        "detail": "Too many conversion requests. Please wait and try again.",
                        "error_code": "RateLimitExceededError",
                        "request_id": request_id,
                    },
                    headers={"Retry-After": str(retry_after)},
                )
                elapsed_ms = (time.perf_counter() - start) * 1000
                return _attach_security_headers(
                    response, request, request_id, elapsed_ms, settings.TRUST_PROXY_HEADERS
                )

        response = await call_next(request)
        elapsed_ms = (time.perf_counter() - start) * 1000
        return _attach_security_headers(
            response, request, request_id, elapsed_ms, settings.TRUST_PROXY_HEADERS
        )
