import secrets
import time
from urllib.parse import urlparse

from fastapi import HTTPException, Request

from .config import get_settings

_attempts: dict[str, list[float]] = {}
MAX_ATTEMPTS = 5
WINDOW = 300  # seconds


def check_password(candidate: str) -> bool:
    expected = get_settings().admin_password
    return secrets.compare_digest(candidate.encode(), expected.encode())


def throttle_check(ip: str) -> None:
    now = time.monotonic()
    recent = [t for t in _attempts.get(ip, []) if now - t < WINDOW]
    _attempts[ip] = recent
    if len(recent) >= MAX_ATTEMPTS:
        raise HTTPException(429, "Too many attempts. Try again in a few minutes.")


def throttle_fail(ip: str) -> None:
    _attempts.setdefault(ip, []).append(time.monotonic())


def throttle_clear(ip: str) -> None:
    _attempts.pop(ip, None)


def reset_throttle() -> None:
    _attempts.clear()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def require_admin(request: Request) -> None:
    if not request.session.get("admin"):
        raise HTTPException(401, "Please sign in.")
    # Cookies are SameSite=Lax; also refuse cross-site writes that carry an Origin header.
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        origin = request.headers.get("origin")
        if origin and urlparse(origin).netloc != request.headers.get("host", ""):
            raise HTTPException(403, "Cross-site request refused.")
