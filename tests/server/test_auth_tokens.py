"""Unit tests for ``src.server.auth``: password hashing and HS256 tokens."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json

import pytest

from src.server import auth

TTL_SECONDS = 60 * 60 * 24 * 30


def _b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _decode_segment(segment: str):
    padded = segment + "=" * (-len(segment) % 4)
    return json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))


def _sign(header_b64: str, payload_b64: str, secret: str) -> str:
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    signature = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header_b64}.{payload_b64}.{_b64url(signature)}"


def _mint(payload, *, secret="unit-secret", header=None):
    header = header or {"alg": "HS256", "typ": "JWT"}
    header_b64 = _b64url(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    payload_b64 = _b64url(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    return _sign(header_b64, payload_b64, secret)


# ---------------------------------------------------------------------------
# Password hashing
# ---------------------------------------------------------------------------
def test_hash_password_is_deterministic_for_same_salt_and_64_hex_chars():
    salt = auth.new_salt()
    first = auth.hash_password("pikachu123", salt)
    second = auth.hash_password("pikachu123", salt)

    assert first == second
    assert len(first) == 64
    int(first, 16)
    assert first != "pikachu123"
    expected = hashlib.pbkdf2_hmac("sha256", b"pikachu123", salt.encode("utf-8"), 100_000).hex()
    assert first == expected


def test_new_salt_is_32_random_hex_chars():
    salts = {auth.new_salt() for _ in range(20)}
    assert len(salts) == 20
    for salt in salts:
        assert len(salt) == 32
        int(salt, 16)


def test_different_salts_produce_different_hashes_for_the_same_password():
    first = auth.hash_password("pikachu123", auth.new_salt())
    second = auth.hash_password("pikachu123", auth.new_salt())
    assert first != second


def test_hash_password_supports_unicode_passwords():
    salt = auth.new_salt()
    digest = auth.hash_password("pikachu-\u00e9\u4e2d\u6587-\U0001f600", salt)
    assert auth.verify_password("pikachu-\u00e9\u4e2d\u6587-\U0001f600", salt, digest)
    assert not auth.verify_password("pikachu-\u00e9\u4e2d\u6587", salt, digest)


def test_verify_password_is_exact_and_rejects_tampered_or_malformed_hashes():
    salt = auth.new_salt()
    digest = auth.hash_password("pikachu123", salt)

    assert auth.verify_password("pikachu123", salt, digest) is True
    for wrong in ("", "pikachu123 ", "PIKACHU123", "pikachu124"):
        assert auth.verify_password(wrong, salt, digest) is False
    # Wrong salt, uppercase hex, truncated hash and empty stored hash all fail.
    assert auth.verify_password("pikachu123", auth.new_salt(), digest) is False
    assert auth.verify_password("pikachu123", salt, digest.upper()) is False
    assert auth.verify_password("pikachu123", salt, digest[:-2]) is False
    assert auth.verify_password("pikachu123", salt, "") is False
    assert auth.verify_password("pikachu123", "", digest) is False


# ---------------------------------------------------------------------------
# Secrets
# ---------------------------------------------------------------------------
def test_get_secret_prefers_env_and_falls_back_to_dev_secret(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    assert auth.get_secret() == auth._DEV_SECRET

    monkeypatch.setenv("JWT_SECRET", "production-secret")
    assert auth.get_secret() == "production-secret"


# ---------------------------------------------------------------------------
# Token shape / round-trip
# ---------------------------------------------------------------------------
def test_create_and_decode_token_round_trip_with_expected_claims(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_800_000_000.75)

    token = auth.create_token("user-123", secret="s3cret")

    parts = token.split(".")
    assert len(parts) == 3 and all(parts)
    assert "=" not in token  # unpadded base64url
    header = _decode_segment(parts[0])
    payload = _decode_segment(parts[1])
    assert header == {"alg": "HS256", "typ": "JWT"}
    assert payload == {"sub": "user-123", "iat": 1_800_000_000, "exp": 1_800_000_000 + TTL_SECONDS}

    # bytes signature is urlsafe base64url of HMAC-SHA256 over header.payload
    expected_sig = hmac.new(b"s3cret", f"{parts[0]}.{parts[1]}".encode("ascii"), hashlib.sha256).digest()
    assert parts[2] == _b64url(expected_sig)
    assert auth.decode_token(token, secret="s3cret") == "user-123"


def test_default_secret_comes_from_environment(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "env-secret")
    token = auth.create_token("env-user")
    assert auth.decode_token(token) == "env-user"
    assert auth.decode_token(token, secret="env-secret") == "env-user"
    assert auth.decode_token(token, secret="other-secret") is None


def test_explicit_secret_argument_overrides_environment(monkeypatch):
    monkeypatch.setenv("JWT_SECRET", "env-secret")
    token = auth.create_token("explicit-user", secret="explicit-secret")

    assert auth.decode_token(token, secret="explicit-secret") == "explicit-user"
    # Env secret did not sign this token.
    assert auth.decode_token(token) is None
    assert auth.decode_token(token, secret="env-secret") is None


# ---------------------------------------------------------------------------
# Expiry
# ---------------------------------------------------------------------------
def test_token_is_valid_up_to_expiry_instant_and_rejected_one_second_after(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_000_000.0)
    token = auth.create_token("ash", secret="key")

    monkeypatch.setattr(auth.time, "time", lambda: 1_000_000.0 + TTL_SECONDS)
    assert auth.decode_token(token, secret="key") == "ash"  # exp == now still accepted

    monkeypatch.setattr(auth.time, "time", lambda: 1_000_000.0 + TTL_SECONDS + 1)
    assert auth.decode_token(token, secret="key") is None


def test_expired_token_is_rejected_even_with_valid_signature(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    expired = _mint({"sub": "ash", "iat": 1, "exp": 1_500_000_000 - 1}, secret="key")
    assert auth.decode_token(expired, secret="key") is None

    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    still_valid = _mint({"sub": "ash", "iat": 1, "exp": 1_500_000_000 + 60}, secret="key")
    assert auth.decode_token(still_valid, secret="key") == "ash"


def test_token_without_exp_claim_is_treated_as_expired(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    token = _mint({"sub": "ash", "iat": 1_500_000_000}, secret="key")
    assert auth.decode_token(token, secret="key") is None


# ---------------------------------------------------------------------------
# Tampering / malformed tokens
# ---------------------------------------------------------------------------
def test_payload_tampering_invalidates_signature(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    good = auth.create_token("ash", secret="key")
    header_b64, _, signature = good.split(".")

    forged_payload = _b64url(
        json.dumps({"sub": "admin", "iat": 1_500_000_000, "exp": 1_500_000_000 + TTL_SECONDS}).encode("utf-8")
    )
    forged = f"{header_b64}.{forged_payload}.{signature}"

    assert auth.decode_token(good, secret="key") == "ash"
    assert auth.decode_token(forged, secret="key") is None


def test_signature_tampering_and_wrong_secret_are_rejected(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    token = auth.create_token("ash", secret="key")
    header_b64, payload_b64, signature = token.split(".")

    flipped = ("A" if signature[0] != "A" else "B") + signature[1:]
    assert auth.decode_token(f"{header_b64}.{payload_b64}.{flipped}", secret="key") is None
    assert auth.decode_token(token, secret="key-but-longer") is None
    assert auth.decode_token(token, secret="Key") is None
    # An empty signature segment is not a valid MAC.
    assert auth.decode_token(f"{header_b64}.{payload_b64}.", secret="key") is None


@pytest.mark.parametrize(
    "token",
    [
        "",
        "not-a-token",
        "onlyone.segment",
        "a.b",
        "a.b.c.d",
        "..",
        "...",
    ],
)
def test_structurally_malformed_tokens_return_none(token):
    assert auth.decode_token(token, secret="key") is None
    assert auth.decode_token(token) is None


@pytest.mark.parametrize(
    "payload",
    [
        {"sub": 123, "exp": 2_000_000_000},
        {"sub": None, "exp": 2_000_000_000},
        {"exp": 2_000_000_000},
        {"sub": ["ash"], "exp": 2_000_000_000},
        {"sub": {"id": "ash"}, "exp": 2_000_000_000},
        {"sub": "ash", "exp": 2_000_000_000, "extra": True, "admin": False},
    ],
)
def test_non_string_subjects_are_rejected_and_extra_claims_ignored(monkeypatch, payload):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    token = _mint(payload, secret="key")
    expected = "ash" if isinstance(payload.get("sub"), str) else None
    assert auth.decode_token(token, secret="key") == expected


@pytest.mark.parametrize(
    "raw_payload",
    [
        b"not json at all",
        b"[1, 2, 3]",
        b'"just a string"',
        b"null",
        b"\xff\xfe\xfd",  # invalid UTF-8
    ],
)
def test_signed_but_invalid_payloads_return_none(monkeypatch, raw_payload):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    header_b64 = _b64url(b'{"alg":"HS256","typ":"JWT"}')
    payload_b64 = _b64url(raw_payload)
    token = _sign(header_b64, payload_b64, "key")
    assert auth.decode_token(token, secret="key") is None


def test_tokens_signed_with_dev_secret_are_rejected_when_prod_secret_configured(monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    dev_token = auth.create_token("ash")
    monkeypatch.setenv("JWT_SECRET", "prod-only")
    assert auth.decode_token(dev_token) is None
    assert auth.decode_token(dev_token, secret=auth._DEV_SECRET) == "ash"


def test_empty_subject_is_returned_as_string_but_never_confused_with_rejection(monkeypatch):
    monkeypatch.setattr(auth.time, "time", lambda: 1_500_000_000)
    token = _mint({"sub": "", "exp": 2_000_000_000}, secret="key")
    # Empty string is still a string subject; callers must not treat it as unknown.
    assert auth.decode_token(token, secret="key") == ""
