"""Lightweight security primitives for public Cloudflare hosting.

Provides:
- Cloudflare-aware client IP extraction (``CF-Connecting-IP`` / ``X-Forwarded-For``).
- Bounded-memory sliding-window rate limiters for auth endpoints.
- Per-account consecutive-failure cooldown lockout to stop brute-force attacks
  before spending PBKDF2 CPU time.

"""

from __future__ import annotations

import ipaddress
import os
import threading
import time
from collections import OrderedDict, deque
from typing import Deque, Optional

from fastapi import Request


class AuthRateLimitError(Exception):
    """Raised when an auth/account endpoint exceeds its rate or lockout policy."""

    def __init__(self, code: str, message: str, retry_after: int):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retry_after = max(1, int(retry_after))


def _valid_ip(raw: str) -> Optional[str]:
    candidate = raw.strip()
    if not candidate:
        return None
    try:
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return None


def extract_client_ip(request: Optional[Request]) -> str:
    """Resolve the originating client IP behind Cloudflare / nginx proxies."""
    if request is None:
        return "127.0.0.1"
    cf_ip = request.headers.get("cf-connecting-ip")
    if cf_ip:
        parsed = _valid_ip(cf_ip)
        if parsed:
            return parsed
    xff = request.headers.get("x-forwarded-for")
    if xff:
        for part in xff.split(","):
            parsed = _valid_ip(part)
            if parsed:
                return parsed
    xri = request.headers.get("x-real-ip")
    if xri:
        parsed = _valid_ip(xri)
        if parsed:
            return parsed
    if request.client and request.client.host:
        return request.client.host
    return "127.0.0.1"


class _BoundedWindowMap:
    """Thread-safe bounded sliding window counter (prevents memory DoS)."""

    def __init__(self, max_keys: int = 8192):
        self._max_keys = max_keys
        self._entries: OrderedDict[str, Deque[float]] = OrderedDict()

    def check_and_add(self, key: str, limit: int, window_s: float, now: float) -> Optional[int]:
        bucket = self._entries.get(key)
        if bucket is None:
            if len(self._entries) >= self._max_keys:
                self._entries.popitem(last=False)
            bucket = deque()
            self._entries[key] = bucket
        else:
            self._entries.move_to_end(key)

        cutoff = now - window_s
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

        if len(bucket) >= limit:
            retry_after = max(1, int(bucket[0] + window_s - now) + 1)
            return retry_after

        bucket.append(now)
        return None


class SecurityGuard:
    """Per-app rate-limit and brute-force lockout coordinator."""

    def __init__(
        self,
        *,
        login_ip_limit: Optional[int] = None,
        login_ip_window_s: float = 60.0,
        register_ip_limit: Optional[int] = None,
        register_ip_window_s: float = 300.0,
        lockout_failures: Optional[int] = None,
        lockout_duration_s: float = 120.0,
        lockout_window_s: float = 600.0,
    ):
        self._lock = threading.Lock()
        self._ip_windows = _BoundedWindowMap()
        self._mutation_windows = _BoundedWindowMap()
        self._failures: OrderedDict[str, tuple[Deque[float], float]] = OrderedDict()
        self._max_keys = 8192

        self.login_ip_limit = login_ip_limit or int(os.environ.get("AUTH_LOGIN_RPM", "20"))
        self.login_ip_window_s = login_ip_window_s
        self.register_ip_limit = register_ip_limit or int(
            os.environ.get("AUTH_REGISTER_LIMIT", "8")
        )
        self.register_ip_window_s = register_ip_window_s
        self.lockout_failures = lockout_failures or int(
            os.environ.get("AUTH_LOCKOUT_FAILURES", "5")
        )
        self.lockout_duration_s = lockout_duration_s
        self.lockout_window_s = lockout_window_s

    def check_register_rate(self, ip: str) -> None:
        now = time.monotonic()
        with self._lock:
            retry = self._ip_windows.check_and_add(
                f"reg:{ip}", self.register_ip_limit, self.register_ip_window_s, now
            )
            if retry is not None:
                raise AuthRateLimitError(
                    "RATE_LIMITED",
                    f"Too many registrations from this address. Retry in {retry}s.",
                    retry,
                )

    def check_login_allowed(self, ip: str, username: str) -> None:
        now = time.monotonic()
        key = username.strip().lower()
        with self._lock:
            entry = self._failures.get(key)
            if entry is not None:
                attempts, locked_until = entry
                if locked_until > now:
                    retry = max(1, int(locked_until - now) + 1)
                    raise AuthRateLimitError(
                        "ACCOUNT_LOCKED",
                        f"Too many failed login attempts. Try again in {retry}s.",
                        retry,
                    )
            retry = self._ip_windows.check_and_add(
                f"login:{ip}", self.login_ip_limit, self.login_ip_window_s, now
            )
            if retry is not None:
                raise AuthRateLimitError(
                    "RATE_LIMITED",
                    f"Too many login requests from this address. Retry in {retry}s.",
                    retry,
                )

    def record_login_failure(self, username: str) -> None:
        now = time.monotonic()
        key = username.strip().lower()
        with self._lock:
            attempts, locked_until = self._failures.get(key, (deque(), 0.0))
            if key not in self._failures and len(self._failures) >= self._max_keys:
                self._failures.popitem(last=False)
            elif key in self._failures:
                self._failures.move_to_end(key)

            cutoff = now - self.lockout_window_s
            while attempts and attempts[0] <= cutoff:
                attempts.popleft()
            attempts.append(now)
            if len(attempts) >= self.lockout_failures:
                locked_until = now + self.lockout_duration_s
                attempts.clear()
            self._failures[key] = (attempts, locked_until)

    def clear_login_failures(self, username: str) -> None:
        key = username.strip().lower()
        with self._lock:
            self._failures.pop(key, None)

    def check_mutation_rate(self, user_id: str) -> None:
        now = time.monotonic()
        with self._lock:
            retry = self._mutation_windows.check_and_add(f"mut:{user_id}", 10, 300.0, now)
            if retry is not None:
                raise AuthRateLimitError(
                    "RATE_LIMITED",
                    f"Too many security updates. Retry in {retry}s.",
                    retry,
                )
