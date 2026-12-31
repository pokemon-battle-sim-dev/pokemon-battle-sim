"""Authentication primitives for the account system.

Passwords are hashed with PBKDF2-HMAC-SHA256 (stdlib ``hashlib``) using a
per-user random salt and 100,000 iterations (plus constant-work verification
and max-128-char length limit to prevent PBKDF2 CPU exhaustion).

Access tokens are HS256 JWTs signed with ``JWT_SECRET``. Claims carry ``sub``
(user id), ``iat``, ``exp``, and optional ``tv`` (monotonic ``token_version``
when > 1 so password changes and ``logout-all`` immediately revoke prior JWTs).

"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional, Tuple

_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
_LEGACY_PBKDF2_ITERATIONS = 100_000
_PBKDF2_ITERATIONS = 100_000
MAX_PASSWORD_LENGTH = 128
_DEV_SECRET = "pokemon-battle-sim-dev-secret-change-in-production"
_DUMMY_SALT = "00112233445566778899aabbccddeeff"


def new_salt() -> str:
    """Return a fresh random hex salt for password hashing."""
    return secrets.token_hex(16)


def hash_password(password: str, salt: str, iterations: int = _PBKDF2_ITERATIONS) -> str:
    """Hash ``password`` with PBKDF2-HMAC-SHA256 and return a 64-char hex digest."""
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations
    )
    return digest.hex()


def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    """Return True when ``password`` matches ``expected_hash`` under ``salt``."""
    if len(password) > MAX_PASSWORD_LENGTH:
        return False
    actual = hash_password(password, salt, _PBKDF2_ITERATIONS)
    if hmac.compare_digest(actual, expected_hash):
        return True
    legacy = hash_password(password, salt, _LEGACY_PBKDF2_ITERATIONS)
    return hmac.compare_digest(legacy, expected_hash)


def is_legacy_hash(password: str, salt: str, expected_hash: str) -> bool:
    """Return True when ``expected_hash`` matched legacy 100k iterations only."""
    actual = hash_password(password, salt, _PBKDF2_ITERATIONS)
    return not hmac.compare_digest(actual, expected_hash)


def dummy_verify(password: str) -> None:
    """Run constant-work PBKDF2 on unknown-account logins to mask user existence."""
    hash_password(password[:MAX_PASSWORD_LENGTH], _DUMMY_SALT, _PBKDF2_ITERATIONS)


def get_secret() -> str:
    """Return the JWT signing secret (env ``JWT_SECRET`` or the dev fallback)."""
    return os.environ.get("JWT_SECRET", _DEV_SECRET)


# ---------------------------------------------------------------------------
# HS256 JWT (stdlib implementation)
# ---------------------------------------------------------------------------
def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def create_token(
    user_id: str, secret: Optional[str] = None, token_version: Optional[int] = None
) -> str:
    """Mint an HS256 JWT for ``user_id`` valid for ``_TOKEN_TTL_SECONDS``."""
    secret = secret or get_secret()
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload: dict = {"sub": user_id, "iat": now, "exp": now + _TOKEN_TTL_SECONDS}
    if token_version is not None and int(token_version) > 1:
        payload["tv"] = int(token_version)
    header_b64 = _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}"
    signature = _b64url(
        hmac.new(secret.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).digest()
    )
    return f"{signing_input}.{signature}"


def decode_token_claims(
    token: str, secret: Optional[str] = None
) -> Optional[Tuple[str, int]]:
    """Verify an HS256 JWT and return ``(user_id, token_version)`` or ``None``."""
    secret = secret or get_secret()
    try:
        header_b64, payload_b64, signature = token.split(".")
    except ValueError:
        return None
    signing_input = f"{header_b64}.{payload_b64}"
    expected = _b64url(
        hmac.new(secret.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(signature, expected):
        return None
    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except (ValueError, json.JSONDecodeError, UnicodeDecodeError):
        return None
    if not isinstance(payload, dict):
        return None
    if int(payload.get("exp", 0)) < int(time.time()):
        return None
    sub = payload.get("sub")
    if not isinstance(sub, str):
        return None
    tv = payload.get("tv", 1)
    if not isinstance(tv, int) or tv < 1:
        return None
    return (sub, tv)


def decode_token(token: str, secret: Optional[str] = None) -> Optional[str]:
    """Verify an HS256 JWT and return its ``sub`` (user id), or ``None``."""
    claims = decode_token_claims(token, secret=secret)
    return claims[0] if claims is not None else None
