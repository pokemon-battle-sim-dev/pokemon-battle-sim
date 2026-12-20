"""Authentication primitives for the account system.

Passwords are hashed with PBKDF2-HMAC-SHA256 (stdlib ``hashlib``) using a
per-user random salt, so no native crypto dependency is required. Access tokens
are HS256 JWTs signed with a server secret; the secret is read from the
``JWT_SECRET`` environment variable and falls back to a fixed development
secret so local development works out of the box. The token carries ``sub``
(user id), ``iat`` and ``exp`` claims.

The JWT encode/decode is implemented with the stdlib (``hmac`` + ``base64``)
rather than a third-party library, so the backend keeps its minimal dependency
set. It produces and verifies standard HS256 JWTs.

"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Optional

_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
_PBKDF2_ITERATIONS = 100_000
_DEV_SECRET = "pokemon-battle-sim-dev-secret-change-in-production"


def new_salt() -> str:
    """Return a fresh random hex salt for password hashing."""
    return secrets.token_hex(16)


def hash_password(password: str, salt: str) -> str:
    """Hash ``password`` with PBKDF2-HMAC-SHA256 and the given ``salt``."""
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt.encode("utf-8"), _PBKDF2_ITERATIONS
    )
    return digest.hex()


def verify_password(password: str, salt: str, expected_hash: str) -> bool:
    """Return True when ``password`` hashes to ``expected_hash`` under ``salt``."""
    actual = hash_password(password, salt)
    return hmac.compare_digest(actual, expected_hash)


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


def create_token(user_id: str, secret: Optional[str] = None) -> str:
    """Mint an HS256 JWT for ``user_id`` valid for ``_TOKEN_TTL_SECONDS``."""
    secret = secret or get_secret()
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {"sub": user_id, "iat": int(time.time()), "exp": int(time.time()) + _TOKEN_TTL_SECONDS}
    header_b64 = _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{header_b64}.{payload_b64}"
    signature = _b64url(
        hmac.new(secret.encode("utf-8"), signing_input.encode("utf-8"), hashlib.sha256).digest()
    )
    return f"{signing_input}.{signature}"


def decode_token(token: str, secret: Optional[str] = None) -> Optional[str]:
    """Verify an HS256 JWT and return its ``sub`` (user id), or ``None``.

    Returns ``None`` for malformed tokens, signature mismatches, expired tokens,
    or payloads whose ``sub`` is not a string.
    """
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
    return sub if isinstance(sub, str) else None
