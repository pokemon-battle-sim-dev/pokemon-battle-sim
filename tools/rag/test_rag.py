#!/usr/bin/env python3
"""Offline tests for tools/rag/rag.py using a local mock API server."""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
import rag  # noqa: E402


RAG_SCRIPT = Path(__file__).resolve().parent / "rag.py"
TOKEN_RE = re.compile(r"[a-z0-9]+")


def _tokens(text: str) -> list[str]:
    return TOKEN_RE.findall(text.lower())


def _mock_embedding(text: str) -> list[float]:
    vector = [0.0] * rag.EMBED_DIM
    for token in _tokens(text):
        digest = hashlib.sha256(token.encode("utf-8")).digest()
        position = int.from_bytes(digest[:4], "big") % rag.EMBED_DIM
        vector[position] += 1.0
    if not any(vector):
        vector[0] = 1.0
    return vector


class _MockState:
    def __init__(self, expected_key: str) -> None:
        self.expected_key = expected_key
        self.requests: list[dict[str, Any]] = []


class _MockHandler(BaseHTTPRequestHandler):
    server: "_MockServer"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:  # noqa: N802
        state = self.server.state
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length).decode("utf-8"))
        state.requests.append(
            {
                "path": self.path,
                "authorization": self.headers.get("Authorization"),
                "body": body,
            }
        )
        if self.headers.get("Authorization") != f"Bearer {state.expected_key}":
            self._send_json(
                401,
                {
                    "detail": "Your session has expired or the token is invalid. "
                    "Please sign in again."
                },
            )
            return

        if self.path == "/v1/embeddings":
            if body.get("model") != rag.EMBED_MODEL:
                self._send_json(400, {"detail": "unexpected embedding model"})
                return
            inputs = body.get("input")
            if not isinstance(inputs, list):
                inputs = [inputs]
            data = [
                {
                    "object": "embedding",
                    "index": index,
                    "embedding": _mock_embedding(str(text)),
                }
                for index, text in enumerate(inputs)
            ]
            self._send_json(
                200,
                {"object": "list", "data": data, "model": body["model"]},
            )
            return

        if self.path == "/v1/rerank":
            if body.get("model") != rag.RERANK_MODEL:
                self._send_json(400, {"detail": "unexpected rerank model"})
                return
            query_tokens = set(_tokens(body["query"]))
            scored = []
            for index, document in enumerate(body["documents"]):
                document_tokens = set(_tokens(document))
                overlap = len(query_tokens & document_tokens)
                scored.append(
                    {
                        "index": index,
                        "relevance_score": overlap / max(1, len(query_tokens)),
                    }
                )
            scored.sort(key=lambda item: (-item["relevance_score"], item["index"]))
            self._send_json(
                200,
                {
                    "model": body["model"],
                    "results": scored[: int(body.get("top_n", len(scored)))],
                },
            )
            return

        self._send_json(404, {"detail": f"no mock route for {self.path}"})


class _MockServer(ThreadingHTTPServer):
    state: _MockState


class RagToolTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.workdir = Path(self.temp_dir.name)
        self.docs = self.workdir / "docs"
        self.docs.mkdir()
        (self.docs / "alpha.md").write_text(
            "# Alpha\nWater is the core topic here. Hydropower uses flowing water.\n",
            encoding="utf-8",
        )
        (self.docs / "beta.md").write_text(
            "# Beta\nFire covers battle mechanics and blazing attacks.\n",
            encoding="utf-8",
        )
        (self.docs / "gamma.md").write_text(
            "# Gamma\nGrass describes healing, roots, and leaves.\n",
            encoding="utf-8",
        )
        self.state = _MockState("test-key")
        self.server = _MockServer(("127.0.0.1", 0), _MockHandler)
        self.server.state = self.state
        self.thread = threading.Thread(
            target=self.server.serve_forever, daemon=True
        )
        self.thread.start()
        self.base_url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.store = self.workdir / "store" / "index.json"

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        self.temp_dir.cleanup()

    def _env(self, **overrides: str) -> dict[str, str]:
        env = os.environ.copy()
        for name in list(env):
            if name.startswith("DKU_") or name.lower() in {
                "http_proxy",
                "https_proxy",
                "all_proxy",
            }:
                env.pop(name, None)
        env.update(
            {
                "DKU_API_Key": "test-key",
                "DKU_RAG_BASE_URL": self.base_url,
                "DKU_RAG_STORE": str(self.store),
                "PYTHONUTF8": "1",
            }
        )
        env.update(overrides)
        return env

    def _run(
        self, *args: str, env: dict[str, str] | None = None
    ) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, str(RAG_SCRIPT), *args],
            cwd=self.workdir,
            env=env if env is not None else self._env(),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
        )

    def test_index_list_query_roundtrip(self) -> None:
        env = self._env(DKU_RERANK_URL=f"{self.base_url}/v1/rerank")
        indexed = self._run("index", "docs", env=env)
        self.assertEqual(indexed.returncode, 0, indexed.stderr)
        self.assertIn("embed_model: Qwen3-Embedding-8B", indexed.stdout)
        self.assertIn("dim: 4096", indexed.stdout)

        stored = json.loads(self.store.read_text(encoding="utf-8"))
        self.assertEqual(stored["embed_model"], "Qwen3-Embedding-8B")
        self.assertEqual(stored["rerank_model"], "Qwen3-Reranker-8B")
        self.assertEqual(stored["dim"], 4096)
        self.assertEqual(stored["chunk_count"], len(stored["chunks"]))
        self.assertGreater(stored["chunk_count"], 0)
        self.assertEqual(len(stored["chunks"][0]["vector"]), 4096)
        self.assertNotIn("test-key", self.store.read_text(encoding="utf-8"))

        listed = self._run("list", env=env)
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn("embed_model: Qwen3-Embedding-8B", listed.stdout)
        self.assertIn("dim: 4096", listed.stdout)
        self.assertIn(f"chunks: {stored['chunk_count']}", listed.stdout)

        queried = self._run(
            "query", "water hydropower", "-k", "2", "--json", env=env
        )
        self.assertEqual(queried.returncode, 0, queried.stderr)
        response = json.loads(queried.stdout)
        self.assertTrue(response["reranked"])
        self.assertEqual(response["embed_model"], "Qwen3-Embedding-8B")
        self.assertEqual(response["rerank_model"], "Qwen3-Reranker-8B")
        self.assertEqual(len(response["results"]), 2)
        self.assertEqual(response["results"][0]["path"], "docs/alpha.md")
        self.assertIsNotNone(response["results"][0]["rerank_score"])
        self.assertEqual(stored["chunk_count"], len(response["results"]) + 1)

        embed_requests = [
            item for item in self.state.requests if item["path"] == "/v1/embeddings"
        ]
        rerank_requests = [
            item for item in self.state.requests if item["path"] == "/v1/rerank"
        ]
        self.assertGreaterEqual(len(embed_requests), 2)
        self.assertTrue(
            all(item["authorization"] == "Bearer test-key" for item in embed_requests)
        )
        self.assertTrue(all(item["body"]["model"] == rag.EMBED_MODEL for item in embed_requests))
        self.assertEqual(len(rerank_requests), 1)
        self.assertEqual(rerank_requests[0]["body"]["model"], "Qwen3-Reranker-8B")
        self.assertEqual(rerank_requests[0]["body"]["top_n"], 2)
        self.assertGreaterEqual(len(rerank_requests[0]["body"]["documents"]), 2)
        self.assertLessEqual(len(rerank_requests[0]["body"]["documents"]), 3)

    def test_query_without_endpoint_env_uses_gateway_v1_defaults(self) -> None:
        # PR #78 switched the default endpoints to the OpenAI-compatible gateway:
        # embeddings at /v1/embeddings and rerank at /v1/rerank on the same base URL.
        indexed = self._run("index", "docs")
        self.assertEqual(indexed.returncode, 0, indexed.stderr)
        queried = self._run("query", "water", "-k", "1", "--json")
        self.assertEqual(queried.returncode, 0, queried.stderr)
        response = json.loads(queried.stdout)
        self.assertTrue(response["reranked"])
        self.assertEqual(response["rerank_model"], rag.RERANK_MODEL)
        self.assertEqual(response["results"][0]["path"], "docs/alpha.md")
        self.assertIsNotNone(response["results"][0]["rerank_score"])
        self.assertTrue(
            all(item["path"] == "/v1/embeddings" for item in self.state.requests if item["body"].get("input") is not None)
        )
        self.assertTrue(any(item["path"] == "/v1/rerank" for item in self.state.requests))

    def test_query_no_rerank_flag_skips_configured_reranker(self) -> None:
        env = self._env(DKU_RERANK_URL=f"{self.base_url}/v1/rerank")
        self.assertEqual(self._run("index", "docs", env=env).returncode, 0)
        queried = self._run(
            "query", "water", "-k", "1", "--no-rerank", "--json", env=env
        )
        self.assertEqual(queried.returncode, 0, queried.stderr)
        response = json.loads(queried.stdout)
        self.assertFalse(response["reranked"])
        self.assertFalse(any(item["path"] == "/v1/rerank" for item in self.state.requests))

    def test_invalid_key_fails_loudly_without_leaking_secret(self) -> None:
        secret = "super-secret-invalid-key"
        failed = self._run("index", "docs", env=self._env(DKU_API_Key=secret))
        self.assertNotEqual(failed.returncode, 0)
        self.assertIn("HTTP 401", failed.stderr)
        self.assertIn("DKU_API_Key", failed.stderr)
        self.assertNotIn(secret, failed.stderr)
        self.assertNotIn(secret, failed.stdout)
        self.assertFalse(self.store.exists())

    def test_list_without_index_reports_zero_chunks(self) -> None:
        listed = self._run("list")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertIn("embed_model: Qwen3-Embedding-8B", listed.stdout)
        self.assertIn("dim: 4096", listed.stdout)
        self.assertIn("index: not found", listed.stdout)
        self.assertIn("chunks: 0", listed.stdout)

    def test_chunking_is_bounded_and_keeps_line_ranges(self) -> None:
        lines = [f"line {number}: " + ("x" * 30) for number in range(1, 21)]
        text = "\n".join(lines)
        chunks = rag.chunk_text(text, max_chars=100, overlap_chars=60)
        self.assertGreater(len(chunks), 3)
        self.assertTrue(all(len(chunk["text"]) <= 100 for chunk in chunks))
        self.assertEqual(chunks[0]["start_line"], 1)
        self.assertEqual(chunks[-1]["end_line"], 20)
        self.assertLessEqual(chunks[0]["end_line"], chunks[1]["end_line"])
        self.assertTrue(
            any(
                second["start_line"] <= first["end_line"]
                for first, second in zip(chunks, chunks[1:])
            )
        )
        for first, second in zip(chunks, chunks[1:]):
            self.assertGreaterEqual(second["start_line"], first["start_line"])
            self.assertLessEqual(second["start_line"], first["end_line"])

    def test_chunking_splits_a_single_long_line(self) -> None:
        long_line = "alpha beta gamma " * 100
        chunks = rag.chunk_text("prefix\n" + long_line, max_chars=120, overlap_chars=20)
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(chunk["text"]) <= 120 for chunk in chunks))
        self.assertTrue(all(chunk["end_line"] == 2 for chunk in chunks[1:]))

    def test_chunking_ignores_whitespace_only_input(self) -> None:
        self.assertEqual(rag.chunk_text(" \n\t\n"), [])


def _unit_vector(axis: int) -> list[float]:
    vector = [0.0] * rag.EMBED_DIM
    vector[axis] = 1.0
    return vector


def _config(**overrides: Any) -> Any:
    values: dict[str, Any] = {
        "base_url": "http://127.0.0.1:9",
        "embed_url": "http://127.0.0.1:9/v1/embeddings",
        "rerank_url": "http://127.0.0.1:9/v1/rerank",
        "api_key": "test-key",
        "timeout": 0.5,
        "batch_size": 8,
    }
    values.update(overrides)
    return rag.ClientConfig(**values)


class _FakeResponse:
    def __init__(self, body: bytes) -> None:
        self.body = body

    def __enter__(self) -> "_FakeResponse":
        return self

    def __exit__(self, *exc_info: Any) -> None:
        return None

    def read(self) -> bytes:
        return self.body


class _FakeOpener:
    def __init__(self, outcomes: list[Any]) -> None:
        self.outcomes = outcomes
        self.requests: list[Any] = []
        self.timeouts: list[float] = []

    def open(self, request: Any, timeout: float) -> Any:
        self.requests.append(request)
        self.timeouts.append(timeout)
        outcome = self.outcomes.pop(0)
        if isinstance(outcome, BaseException):
            raise outcome
        if callable(outcome):
            return outcome()
        return _FakeResponse(outcome)


def _http_error(code: int, body: bytes = b'{"detail": "nope"}') -> Any:
    import io
    import urllib.error

    return urllib.error.HTTPError(
        "http://127.0.0.1:9/v1/embeddings", code, "err", None, io.BytesIO(body)
    )


class RagUnitTests(unittest.TestCase):
    """Pure-function and mocked-transport tests (no network, no subprocess)."""

    def setUp(self) -> None:
        import tempfile

        self.temp_dir = tempfile.TemporaryDirectory()
        self.workdir = Path(self.temp_dir.name)
        self.store = self.workdir / "store" / "index.json"

    def tearDown(self) -> None:
        self.temp_dir.cleanup()

    # -- config -----------------------------------------------------------
    def test_make_config_defaults_and_cli_overrides(self) -> None:
        import argparse
        from unittest import mock

        args = argparse.Namespace(base_url=None, rerank_url=None, timeout=30.0, batch_size=4)
        with mock.patch.dict(os.environ, {"DKU_API_Key": "  secret  "}, clear=True):
            config = rag.make_config(args)
        self.assertEqual(config.base_url, rag.DEFAULT_BASE_URL)
        self.assertEqual(config.embed_url, f"{rag.DEFAULT_BASE_URL}/v1/embeddings")
        self.assertEqual(config.rerank_url, f"{rag.DEFAULT_BASE_URL}/v1/rerank")
        self.assertEqual(config.api_key, "secret")
        self.assertEqual((config.timeout, config.batch_size), (30.0, 4))

        args = argparse.Namespace(
            base_url="https://example.test/api///", rerank_url="https://rr.test/r", timeout=5, batch_size=2
        )
        env = {"DKU_API_Key": "k", "DKU_EMBED_URL": "https://embed.test/e", "DKU_RAG_BASE_URL": "https://ignored.test"}
        with mock.patch.dict(os.environ, env, clear=True):
            config = rag.make_config(args)
        self.assertEqual(config.base_url, "https://example.test/api")
        self.assertEqual(config.embed_url, "https://embed.test/e")
        self.assertEqual(config.rerank_url, "https://rr.test/r")

    def test_make_config_rejects_non_positive_timeout_or_batch_size(self) -> None:
        import argparse

        for timeout, batch in ((0, 4), (-1, 4), (30, 0), (30, -2)):
            args = argparse.Namespace(base_url="", rerank_url="", timeout=timeout, batch_size=batch)
            with self.assertRaises(rag.RagError):
                rag.make_config(args)

    def test_require_api_key_rejects_missing_or_blank_key(self) -> None:
        for key in (None, ""):
            with self.assertRaises(rag.RagError) as ctx:
                rag._require_api_key(_config(api_key=key))
            self.assertIn("DKU_API_Key", str(ctx.exception))
        self.assertEqual(rag._require_api_key(_config(api_key="abc")), "abc")

    # -- transport --------------------------------------------------------
    def test_request_json_rejects_non_http_urls(self) -> None:
        for url in ("file:///etc/passwd", "ftp://host/x", "not a url", "http://"):
            with self.assertRaises(rag.RagError) as ctx:
                rag._request_json(url, {}, "key", timeout=1)
            self.assertIn("Invalid API URL", str(ctx.exception))

    def test_request_json_retries_retryable_status_with_backoff_then_succeeds(self) -> None:
        from unittest import mock

        opener = _FakeOpener([
            _http_error(429, b'{"detail": "slow down"}'),
            _http_error(503, b'{"detail": "unavailable"}'),
            b'{"ok": true}',
        ])
        with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
            rag.time, "sleep"
        ) as sleep:
            result = rag._request_json("http://127.0.0.1:9/x", {"a": 1}, "secret-key", timeout=2.5)
        self.assertEqual(result, {"ok": True})
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [2.0, 4.0])
        self.assertEqual(len(opener.requests), 3)
        self.assertEqual(opener.timeouts, [2.5, 2.5, 2.5])
        request = opener.requests[0]
        self.assertEqual(request.get_header("Authorization"), "Bearer secret-key")
        self.assertEqual(json.loads(request.data.decode("utf-8")), {"a": 1})

    def test_request_json_gives_up_after_max_retryable_attempts(self) -> None:
        from unittest import mock

        opener = _FakeOpener([_http_error(500), _http_error(500), _http_error(502, b'plain text')])
        with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
            rag.time, "sleep"
        ) as sleep:
            with self.assertRaises(rag.RagError) as ctx:
                rag._request_json("http://127.0.0.1:9/x", {}, "key", timeout=1)
        self.assertIn("HTTP 502", str(ctx.exception))
        self.assertEqual(len(opener.requests), rag.MAX_RETRIES)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [2.0, 4.0])

    def test_request_json_does_not_retry_non_retryable_client_errors(self) -> None:
        from unittest import mock

        for code in (400, 404):
            opener = _FakeOpener([_http_error(code)])
            with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
                rag.time, "sleep"
            ) as sleep:
                with self.assertRaises(rag.RagError) as ctx:
                    rag._request_json("http://127.0.0.1:9/x", {}, "top-secret", timeout=1)
            self.assertIn(f"HTTP {code}", str(ctx.exception))
            self.assertNotIn("top-secret", str(ctx.exception))
            self.assertEqual(len(opener.requests), 1)
            sleep.assert_not_called()

    def test_request_json_auth_errors_never_leak_the_key_or_retry(self) -> None:
        from unittest import mock

        for code in (401, 403):
            secret = "very-secret-api-key"
            opener = _FakeOpener([_http_error(code, b'{"detail": "token expired"}')])
            with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
                rag.time, "sleep"
            ) as sleep:
                with self.assertRaises(rag.RagError) as ctx:
                    rag._request_json("http://127.0.0.1:9/x", {}, secret, timeout=1)
            message = str(ctx.exception)
            self.assertIn(f"HTTP {code}", message)
            self.assertIn("token expired", message)
            self.assertIn("DKU_API_Key", message)
            self.assertNotIn(secret, message)
            self.assertEqual(len(opener.requests), 1)
            sleep.assert_not_called()

    def test_request_json_network_timeout_retries_then_reports_connection_failure(self) -> None:
        import urllib.error
        from unittest import mock

        opener = _FakeOpener([
            urllib.error.URLError("refused"),
            TimeoutError("timed out"),
            urllib.error.URLError("still down"),
        ])
        with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
            rag.time, "sleep"
        ) as sleep:
            with self.assertRaises(rag.RagError) as ctx:
                rag._request_json("http://127.0.0.1:9/x", {}, "key", timeout=1, max_attempts=3)
        self.assertIn("after 3 attempts", str(ctx.exception))
        self.assertIn("still down", str(ctx.exception))
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [2.0, 4.0])

    def test_request_json_recovers_after_one_timeout(self) -> None:
        from unittest import mock

        opener = _FakeOpener([TimeoutError("slow"), b'[1, 2]'])
        with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
            rag.time, "sleep"
        ) as sleep:
            self.assertEqual(rag._request_json("http://127.0.0.1:9/x", {}, "key", timeout=1), [1, 2])
        sleep.assert_called_once_with(2.0)

    def test_request_json_rejects_non_json_and_invalid_utf8_responses(self) -> None:
        from unittest import mock

        for body in (b"<html>not json</html>", b"\xff\xfe"):
            opener = _FakeOpener([body])
            with mock.patch.object(rag, "_build_opener", return_value=opener), mock.patch.object(
                rag.time, "sleep"
            ) as sleep:
                with self.assertRaises(rag.RagError) as ctx:
                    rag._request_json("http://127.0.0.1:9/x", {}, "key", timeout=1)
            self.assertIn("non-JSON response", str(ctx.exception))
            sleep.assert_not_called()

    def test_error_detail_extracts_common_fields_and_truncates(self) -> None:
        import io
        import urllib.error

        def detail_for(raw: bytes) -> str:
            exc = urllib.error.HTTPError("http://x", 400, "bad", None, io.BytesIO(raw))
            return rag._error_detail(exc)

        self.assertEqual(detail_for(b'{"detail": "bad thing"}'), "bad thing")
        self.assertEqual(detail_for(b'{"message": "other"}'), "other")
        self.assertEqual(detail_for(b'{"error": "oops"}'), "oops")
        self.assertEqual(detail_for(b'{"detail": {"message": "nested"}}'), "nested")
        self.assertEqual(detail_for(b"plain   text\nlines"), "plain text lines")
        self.assertEqual(len(detail_for(b'{"detail": "' + b"x" * 500 + b'"}')), 300)

    # -- embeddings parsing ----------------------------------------------
    def test_parse_embeddings_normalizes_and_reorders_by_index(self) -> None:
        import numpy as np

        payload = {
            "data": [
                {"index": 1, "embedding": [3.0, 4.0] + [0.0] * (rag.EMBED_DIM - 2)},
                {"index": 0, "embedding": _unit_vector(0)},
            ]
        }
        matrix = rag._parse_embeddings(payload, 2)
        self.assertEqual(matrix.shape, (2, rag.EMBED_DIM))
        self.assertEqual(matrix.dtype, np.float32)
        # Row 0 is the second item in the payload (index 0) and stays first.
        self.assertEqual(matrix[0, 0], 1.0)
        self.assertAlmostEqual(float(matrix[1, 0]), 0.6, places=6)
        self.assertAlmostEqual(float(matrix[1, 1]), 0.8, places=6)

    def test_parse_embeddings_accepts_legacy_and_bare_shapes(self) -> None:
        legacy = {"embeddings": [_unit_vector(1)]}
        self.assertEqual(rag._parse_embeddings(legacy, 1)[0, 1], 1.0)
        bare_list = [_unit_vector(2)]
        self.assertEqual(rag._parse_embeddings(bare_list, 1)[0, 2], 1.0)
        positional = {"data": [{"embedding": _unit_vector(3)}]}
        self.assertEqual(rag._parse_embeddings(positional, 1)[0, 3], 1.0)
        raw_items = {"data": [_unit_vector(4)]}
        self.assertEqual(rag._parse_embeddings(raw_items, 1)[0, 4], 1.0)

    def test_parse_embeddings_rejects_malformed_envelopes(self) -> None:
        cases = [
            (None, 1),
            ({}, 1),
            ({"data": "not-a-list"}, 1),
            ({"data": [_unit_vector(0)]}, 2),
            ({"data": [_unit_vector(0), _unit_vector(1)]}, 1),
        ]
        for payload, count in cases:
            with self.assertRaises(rag.RagError):
                rag._parse_embeddings(payload, count)

    def test_parse_embeddings_rejects_invalid_items(self) -> None:
        cases = {
            "invalid item index": {"data": [{"index": True, "embedding": _unit_vector(0)}]},
            "without an embedding": {"data": [{"index": 0}]},
            "non-numeric": {"data": [{"index": 0, "embedding": ["x"] * rag.EMBED_DIM}]},
            "dimension mismatch": {"data": [{"index": 0, "embedding": [1.0, 2.0]}]},
            "non-finite": {"data": [{"index": 0, "embedding": [float("nan")] + [0.0] * (rag.EMBED_DIM - 1)}]},
        }
        for expected, payload in cases.items():
            with self.subTest(expected=expected):
                with self.assertRaises(rag.RagError) as ctx:
                    rag._parse_embeddings(payload, 1)
                self.assertIn(expected, str(ctx.exception))
        with self.assertRaises(rag.RagError) as ctx:
            rag._parse_embeddings({"data": [{"index": 0, "embedding": [1.0, 2.0]}]}, 1)
        self.assertIn(f"expected {rag.EMBED_DIM}, got 2", str(ctx.exception))
        with self.assertRaises(rag.RagError) as ctx:
            rag._parse_embeddings({"data": [{"index": "0", "embedding": _unit_vector(0)}]}, 1)
        self.assertIn("invalid item index", str(ctx.exception))
        duplicate = {"data": [{"index": 0, "embedding": _unit_vector(0)}, {"index": 0, "embedding": _unit_vector(1)}]}
        with self.assertRaises(rag.RagError) as ctx:
            rag._parse_embeddings(duplicate, 2)
        self.assertIn("duplicate or missing", str(ctx.exception))

    def test_normalize_rows_rejects_bad_shapes_non_finite_and_zero_vectors(self) -> None:
        import numpy as np

        with self.assertRaisesRegex(rag.RagError, "unexpected shape"):
            rag._normalize_rows(np.zeros((2, 2, 2)))
        with self.assertRaisesRegex(rag.RagError, "non-finite"):
            rag._normalize_rows([[float("inf"), 1.0]])
        with self.assertRaisesRegex(rag.RagError, "zero-length"):
            rag._normalize_rows([[0.0, 0.0]])
        normalized = rag._normalize_rows([3.0, 4.0])
        self.assertEqual(normalized.shape, (1, 2))
        self.assertAlmostEqual(float(normalized[0, 0]), 0.6, places=6)

    # -- embed_texts ------------------------------------------------------
    def test_embed_texts_rejects_empty_input_without_network(self) -> None:
        from unittest import mock

        with mock.patch.object(rag, "_request_json") as request:
            with self.assertRaisesRegex(rag.RagError, "empty list"):
                rag.embed_texts([], _config())
            request.assert_not_called()

    def test_embed_texts_batches_requests_and_reports_progress(self) -> None:
        from unittest import mock

        calls: list[tuple[list[str], int]] = []

        def fake_request(url: str, payload: dict[str, Any], key: str, *, timeout: float) -> Any:
            calls.append((list(payload["input"]), len(payload["input"])))
            return {
                "data": [
                    {"index": index, "embedding": _unit_vector(ord(text[0]) % rag.EMBED_DIM)}
                    for index, text in enumerate(payload["input"])
                ]
            }

        progress: list[tuple[int, int]] = []
        with mock.patch.object(rag, "_request_json", side_effect=fake_request) as request:
            matrix = rag.embed_texts(
                ["a0", "b1", "c2", "d3", "e4"],
                _config(batch_size=2),
                progress=lambda done, total: progress.append((done, total)),
            )

        self.assertEqual(matrix.shape, (5, rag.EMBED_DIM))
        self.assertEqual(
            calls,
            [(["a0", "b1"], 2), (["c2", "d3"], 2), (["e4"], 1)],
        )
        self.assertEqual(progress, [(2, 5), (4, 5), (5, 5)])
        self.assertEqual(request.call_count, 3)
        for call in request.call_args_list:
            self.assertEqual(call.args[0], "http://127.0.0.1:9/v1/embeddings")
            self.assertEqual(call.args[1]["model"], rag.EMBED_MODEL)
            self.assertEqual(call.args[2], "test-key")
            self.assertEqual(call.kwargs["timeout"], 0.5)

    def test_embed_texts_requires_api_key_before_any_request(self) -> None:
        from unittest import mock

        with mock.patch.object(rag, "_request_json") as request:
            with self.assertRaisesRegex(rag.RagError, "DKU_API_Key"):
                rag.embed_texts(["hello"], _config(api_key=None))
            request.assert_not_called()

    # -- index files ------------------------------------------------------
    def test_load_index_reports_missing_unreadable_and_invalid_files(self) -> None:
        with self.assertRaisesRegex(rag.RagError, "Index not found"):
            rag.load_index(self.store)
        self.store.parent.mkdir(parents=True, exist_ok=True)
        self.store.write_text("{not json", encoding="utf-8")
        with self.assertRaisesRegex(rag.RagError, "Could not read index"):
            rag.load_index(self.store)
        for payload, message in (
            ("[]", "not a JSON object"),
            ("{}", "missing its 'chunks' array"),
            ('{"chunks": {}}', "missing its 'chunks' array"),
        ):
            self.store.write_text(payload, encoding="utf-8")
            with self.assertRaisesRegex(rag.RagError, message):
                rag.load_index(self.store)

    def test_load_index_rejects_each_invalid_chunk_shape(self) -> None:
        self.store.parent.mkdir(parents=True, exist_ok=True)
        bad_chunks: list[Any] = [
            "not-a-dict",
            {"text": "hello"},
            {"path": 1, "text": "hello"},
            {"path": "a.md"},
            {"path": "a.md", "text": 3},
            {"path": "a.md", "text": "   \n"},
        ]
        for position, chunk in enumerate(bad_chunks):
            with self.subTest(position=position):
                self.store.write_text(json.dumps({"chunks": [chunk]}), encoding="utf-8")
                with self.assertRaisesRegex(rag.RagError, f"invalid chunk at position 0"):
                    rag.load_index(self.store)
        valid = {"chunks": [{"path": "a.md", "text": "hello", "extra": 1}]}
        self.store.write_text(json.dumps(valid), encoding="utf-8")
        self.assertEqual(rag.load_index(self.store), valid)

    def test_discover_files_filters_dedupes_and_sorts(self) -> None:
        docs = self.workdir / "docs"
        (docs / "src").mkdir(parents=True)
        (docs / "node_modules" / "pkg").mkdir(parents=True)
        (docs / ".git").mkdir(parents=True)
        files = {
            "src/view.ts": "export const x = 1;\n",
            "a.md": "# A\n",
            "b.txt": "text\n",
            "Dockerfile": "FROM scratch\n",
            "logo.png": "binary",
            "app.min.js": "minified",
            "bundle.js.map": "{}",
            "package-lock.json": "{}",
            "node_modules/pkg/index.js": "ignored",
            ".git/config": "ignored",
        }
        for relative, content in files.items():
            (docs / relative).write_text(content, encoding="utf-8")

        found = rag.discover_files([str(docs), str(docs / "a.md")], root=self.workdir)
        relative_found = [path.relative_to(docs).as_posix() for path in found]
        self.assertEqual(relative_found, sorted(relative_found))
        self.assertEqual(
            set(relative_found),
            {"src/view.ts", "a.md", "b.txt", "Dockerfile"},
        )

        skipped_store = rag.discover_files(
            [str(docs)], root=self.workdir, skip_files=[docs / "a.md"]
        )
        self.assertNotIn(docs / "a.md", skipped_store)

    def test_discover_files_raises_for_missing_path(self) -> None:
        with self.assertRaisesRegex(rag.RagError, "Path not found"):
            rag.discover_files([str(self.workdir / "nope")], root=self.workdir)

    def test_read_text_file_skips_large_and_binary_and_strips_bom(self) -> None:
        import contextlib
        import io

        small = self.workdir / "small.md"
        small.write_bytes(b"\xef\xbb\xbfhello world\n")
        self.assertEqual(rag._read_text_file(small), "hello world\n")

        binary = self.workdir / "binary.dat"
        binary.write_bytes(b"abc\x00def")
        self.assertIsNone(rag._read_text_file(binary))

        invalid = self.workdir / "latin.txt"
        invalid.write_bytes(b"caf\xe9")
        self.assertEqual(rag._read_text_file(invalid), "caf\ufffd")

        large = self.workdir / "large.txt"
        large.write_bytes(b"a" * (rag.MAX_FILE_BYTES + 1))
        stderr = io.StringIO()
        with contextlib.redirect_stderr(stderr):
            self.assertIsNone(rag._read_text_file(large))
        self.assertIn("skipping file larger than", stderr.getvalue())

        self.assertIsNone(rag._read_text_file(self.workdir / "missing.txt"))

    def test_atomic_write_json_failure_cleans_temp_and_keeps_existing_file(self) -> None:
        self.store.parent.mkdir(parents=True, exist_ok=True)
        self.store.write_text('{"old": true}', encoding="utf-8")
        with self.assertRaises(TypeError):
            rag._atomic_write_json(self.store, {"bad": object()})
        self.assertEqual(self.store.read_text(encoding="utf-8"), '{"old": true}')
        self.assertEqual([p.name for p in self.store.parent.iterdir()], ["index.json"])

        rag._atomic_write_json(self.store, {"ok": "caf\u00e9"})
        self.assertEqual(json.loads(self.store.read_text(encoding="utf-8")), {"ok": "caf\u00e9"})
        self.assertEqual([p.name for p in self.store.parent.iterdir()], ["index.json"])

    # -- build_index ------------------------------------------------------
    def test_build_index_validates_options_and_input_before_embedding(self) -> None:
        from unittest import mock

        docs = self.workdir / "docs"
        docs.mkdir()
        (docs / "note.md").write_text("hello", encoding="utf-8")
        with mock.patch.object(rag, "embed_texts") as embed:
            with self.assertRaisesRegex(rag.RagError, "--max-chars must be positive"):
                rag.build_index([str(docs)], _config(), self.store, max_chars=0, overlap_chars=0)
            for overlap in (-1, 10, 11):
                with self.assertRaisesRegex(rag.RagError, "--overlap-chars"):
                    rag.build_index([str(docs)], _config(), self.store, max_chars=10, overlap_chars=overlap)
            with self.assertRaisesRegex(rag.RagError, "DKU_API_Key"):
                rag.build_index([str(docs)], _config(api_key=None), self.store)
            empty = self.workdir / "empty"
            empty.mkdir()
            with self.assertRaisesRegex(rag.RagError, "No indexable text content"):
                rag.build_index([str(empty)], _config(), self.store)
            embed.assert_not_called()
        self.assertFalse(self.store.exists())

    def test_build_index_writes_normalized_vectors_fingerprint_and_metadata(self) -> None:
        import numpy as np
        from unittest import mock

        docs = self.workdir / "docs"
        docs.mkdir()
        (docs / "alpha.md").write_text("Alpha line one.\nAlpha line two.\n", encoding="utf-8")
        (docs / "beta.md").write_text("Beta content.\n", encoding="utf-8")

        def fake_embed(texts: list[str], config: Any, *, progress: Any = None) -> Any:
            if progress:
                progress(len(texts), len(texts))
            matrix = np.zeros((len(texts), rag.EMBED_DIM), dtype=np.float32)
            for index in range(len(texts)):
                matrix[index, index % rag.EMBED_DIM] = 1.0
            return matrix

        with mock.patch.object(rag, "embed_texts", side_effect=fake_embed):
            data = rag.build_index([str(docs)], _config(), self.store)

        self.assertEqual(data["schema_version"], rag.INDEX_SCHEMA_VERSION)
        self.assertEqual(data["embed_model"], rag.EMBED_MODEL)
        self.assertEqual(data["rerank_model"], rag.RERANK_MODEL)
        self.assertEqual(data["dim"], rag.EMBED_DIM)
        self.assertEqual(data["chunk_count"], 2)
        self.assertEqual(data["file_count"], 2)
        self.assertEqual(data["sources"], [str(docs)])
        stored = json.loads(self.store.read_text(encoding="utf-8"))
        self.assertEqual(stored["chunk_count"], len(stored["chunks"]))
        self.assertEqual([chunk["id"] for chunk in stored["chunks"]], [0, 1])
        self.assertTrue(all(len(chunk["vector"]) == rag.EMBED_DIM for chunk in stored["chunks"]))
        self.assertIn("alpha.md", stored["chunks"][0]["path"] + stored["chunks"][1]["path"])

        digest = hashlib.sha256()
        for record in stored["chunks"]:
            digest.update(record["path"].encode("utf-8"))
            digest.update(b":")
            digest.update(record["text"].encode("utf-8"))
            digest.update(b"\n")
        self.assertEqual(stored["content_sha256"], digest.hexdigest())
        self.assertNotIn("test-key", self.store.read_text(encoding="utf-8"))

    def test_build_index_rejects_embedding_matrix_with_wrong_shape(self) -> None:
        import numpy as np
        from unittest import mock

        docs = self.workdir / "docs"
        docs.mkdir()
        (docs / "note.md").write_text("hello", encoding="utf-8")
        with mock.patch.object(rag, "embed_texts", return_value=np.zeros((1, 3), dtype=np.float32)):
            with self.assertRaisesRegex(rag.RagError, "Embedding dimension mismatch"):
                rag.build_index([str(docs)], _config(), self.store)
        self.assertFalse(self.store.exists())

    # -- rerank -----------------------------------------------------------
    def _candidates(self) -> list[dict[str, Any]]:
        return [
            {"chunk": {"path": "a.md", "text": "alpha"}, "dense_score": 0.9},
            {"chunk": {"path": "b.md", "text": "beta"}, "dense_score": 0.7},
            {"chunk": {"path": "c.md", "text": "gamma"}, "dense_score": 0.5},
        ]

    def test_rerank_requires_url_and_key(self) -> None:
        from unittest import mock

        with mock.patch.object(rag, "_request_json") as request:
            with self.assertRaisesRegex(rag.RagError, "not configured"):
                rag.rerank_candidates("q", self._candidates(), 2, _config(rerank_url=None))
            with self.assertRaisesRegex(rag.RagError, "DKU_API_Key"):
                rag.rerank_candidates("q", self._candidates(), 2, _config(api_key=None))
            request.assert_not_called()

    def test_rerank_sorts_by_score_keeps_max_duplicate_and_limits_top_k(self) -> None:
        from unittest import mock

        response = {
            "results": [
                {"index": 2, "relevance_score": 0.95},
                {"index": 0, "relevance_score": 0.2},
                {"index": 0, "relevance_score": 0.1},  # duplicate keeps the higher score
                {"index": 1, "score": 0.8},  # legacy "score" field, default positional index
            ]
        }
        candidates = self._candidates()
        with mock.patch.object(rag, "_request_json", return_value=response) as request:
            ranked = rag.rerank_candidates("query", candidates, 2, _config())

        self.assertEqual([c["chunk"]["path"] for c in ranked], ["c.md", "b.md"])
        self.assertEqual(ranked[0]["score"], 0.95)
        self.assertEqual(ranked[0]["rerank_score"], 0.95)
        # All candidates are annotated, even those cut off by top_k.
        self.assertEqual(candidates[0]["rerank_score"], 0.2)
        payload = request.call_args.args[1]
        self.assertEqual(payload["model"], rag.RERANK_MODEL)
        self.assertEqual(payload["query"], "query")
        self.assertEqual(payload["documents"], ["alpha", "beta", "gamma"])
        self.assertEqual(payload["top_n"], 2)

    def test_rerank_breaks_equal_scores_by_dense_score(self) -> None:
        from unittest import mock

        response = {"results": [{"index": 0, "score": 0.5}, {"index": 2, "score": 0.5}, {"index": 1, "score": 0.5}]}
        with mock.patch.object(rag, "_request_json", return_value=response):
            ranked = rag.rerank_candidates("q", self._candidates(), 5, _config())
        self.assertEqual([c["chunk"]["path"] for c in ranked], ["a.md", "b.md", "c.md"])
        # top_n is clamped to the candidate count.
        self.assertEqual(ranked and len(ranked), 3)

    def test_rerank_rejects_malformed_responses(self) -> None:
        from unittest import mock

        bad_payloads = [
            None,
            {},
            {"results": []},
            {"results": "nope"},
            {"results": ["not-an-object"]},
            {"results": [{"index": True, "score": 1}]},
            {"results": [{"index": "x", "score": 1}]},
            {"results": [{"index": 0, "score": "high"}]},
            {"results": [{"index": 0}]},
            {"results": [{"index": 3, "score": 1}]},
            {"results": [{"index": -1, "score": 1}]},
            {"results": [{"index": 0, "score": float("nan")}]},
            {"results": [{"index": 0, "score": float("inf")}]},
        ]
        for payload in bad_payloads:
            with self.subTest(payload=payload):
                with mock.patch.object(rag, "_request_json", return_value=payload):
                    with self.assertRaises(rag.RagError):
                        rag.rerank_candidates("q", self._candidates(), 2, _config())

    # -- query_index ------------------------------------------------------
    def _write_index(self, chunks: list[dict[str, Any]], **overrides: Any) -> None:
        data: dict[str, Any] = {
            "embed_model": rag.EMBED_MODEL,
            "dim": rag.EMBED_DIM,
            "chunks": chunks,
        }
        data.update(overrides)
        self.store.parent.mkdir(parents=True, exist_ok=True)
        self.store.write_text(json.dumps(data), encoding="utf-8")

    def _chunks(self) -> list[dict[str, Any]]:
        return [
            {"path": "a.md", "start_line": 1, "end_line": 2, "text": "alpha", "vector": _unit_vector(0)},
            {"path": "b.md", "start_line": 3, "end_line": 4, "text": "beta", "vector": _unit_vector(1)},
            {"path": "c.md", "start_line": 5, "end_line": 6, "text": "gamma", "vector": _unit_vector(2)},
        ]

    def test_query_validates_arguments_before_loading_index(self) -> None:
        from unittest import mock

        with mock.patch.object(rag, "embed_texts") as embed:
            for kwargs, message in (
                ({"query": "   "}, "Query text must not be empty"),
                ({"query": "q", "top_k": 0}, "--top-k must be at least 1"),
                ({"query": "q", "candidates_count": 0}, "--candidates must be at least 1"),
            ):
                query = kwargs.pop("query")
                with self.assertRaisesRegex(rag.RagError, message):
                    rag.query_index(query, _config(), self.store, **kwargs)
            embed.assert_not_called()

    def test_query_rejects_incompatible_index_models_dimensions_and_vectors(self) -> None:
        chunks = self._chunks()
        cases = [
            (chunks, {"embed_model": "other-model"}, "Rebuild the index"),
            (chunks, {"dim": 3}, "Rebuild the index"),
            ([], {}, "zero chunks"),
            ([{"path": "a.md", "text": "alpha"}], {}, "invalid vector"),
            ([{"path": "a.md", "text": "alpha", "vector": ["x"] * rag.EMBED_DIM}], {}, "invalid vector"),
            ([{"path": "a.md", "text": "alpha", "vector": [1.0, 2.0]}], {}, "shape mismatch"),
            ([{"path": "a.md", "text": "alpha", "vector": [0.0] * rag.EMBED_DIM}], {}, "zero-length vector"),
        ]
        for case_chunks, overrides, message in cases:
            with self.subTest(message=message, overrides=overrides):
                self._write_index(case_chunks, **overrides)
                with self.assertRaisesRegex(rag.RagError, message):
                    rag.query_index("q", _config(), self.store, use_rerank=False)

    def test_query_dense_fallback_orders_by_cosine_and_marks_no_rerank(self) -> None:
        import io
        import contextlib
        import numpy as np
        from unittest import mock

        chunks = self._chunks()
        chunks[2]["vector"] = [0.5, 0.5, 0.5, 0.5] + [0.0] * (rag.EMBED_DIM - 4)
        self._write_index(chunks)
        query_vector = np.zeros((1, rag.EMBED_DIM), dtype=np.float32)
        query_vector[0, 0] = 1.0
        query_vector[0, 2] = 0.25

        stderr = io.StringIO()
        with mock.patch.object(rag, "embed_texts", return_value=query_vector) as embed, mock.patch.object(
            rag, "_request_json"
        ) as request, contextlib.redirect_stderr(stderr):
            result = rag.query_index(
                "alpha", _config(rerank_url=None), self.store, top_k=2, candidates_count=3
            )

        self.assertFalse(result["reranked"])
        self.assertIsNone(result["rerank_model"])
        self.assertEqual(result["query"], "alpha")
        self.assertEqual((result["embed_model"], result["store"]), (rag.EMBED_MODEL, str(self.store)))
        self.assertEqual([item["path"] for item in result["results"]], ["a.md", "c.md"])
        for item in result["results"]:
            self.assertIsNone(item["rerank_score"])
            self.assertEqual(item["score"], item["dense_score"])
            self.assertEqual(set(item), {"path", "start_line", "end_line", "score", "dense_score", "rerank_score", "text"})
        self.assertIn("DKU_RERANK_URL is not configured", stderr.getvalue())
        embed.assert_called_once()
        self.assertEqual(embed.call_args.args[0], ["alpha"])
        request.assert_not_called()

    def test_query_no_rerank_flag_is_silent_and_does_not_call_reranker(self) -> None:
        import io
        import contextlib
        import numpy as np
        from unittest import mock

        self._write_index(self._chunks())
        query_vector = np.zeros((1, rag.EMBED_DIM), dtype=np.float32)
        query_vector[0, 1] = 1.0
        stderr = io.StringIO()
        with mock.patch.object(rag, "embed_texts", return_value=query_vector), mock.patch.object(
            rag, "_request_json"
        ) as request, contextlib.redirect_stderr(stderr):
            result = rag.query_index("beta", _config(), self.store, top_k=1, use_rerank=False)
        self.assertEqual([item["path"] for item in result["results"]], ["b.md"])
        self.assertFalse(result["reranked"])
        self.assertEqual(stderr.getvalue(), "")
        request.assert_not_called()

    def test_query_clamps_candidate_count_and_top_k_to_chunk_count(self) -> None:
        import numpy as np
        from unittest import mock

        self._write_index(self._chunks())
        query_vector = np.zeros((1, rag.EMBED_DIM), dtype=np.float32)
        query_vector[0, 0] = 1.0
        with mock.patch.object(rag, "embed_texts", return_value=query_vector):
            result = rag.query_index(
                "alpha", _config(), self.store, top_k=99, candidates_count=1, use_rerank=False
            )
        # candidates_count is raised to top_k, then both clamp to 3 chunks.
        self.assertEqual(len(result["results"]), 3)
        self.assertEqual([item["path"] for item in result["results"]], ["a.md", "b.md", "c.md"])

    def test_query_uses_reranker_scores_when_configured(self) -> None:
        import numpy as np
        from unittest import mock

        self._write_index(self._chunks())
        query_vector = np.zeros((1, rag.EMBED_DIM), dtype=np.float32)
        query_vector[0, 0] = 1.0
        rerank_response = {
            "results": [
                {"index": 2, "relevance_score": 0.99},
                {"index": 0, "relevance_score": 0.5},
            ]
        }
        with mock.patch.object(rag, "embed_texts", return_value=query_vector), mock.patch.object(
            rag, "_request_json", return_value=rerank_response
        ) as request:
            result = rag.query_index("alpha", _config(), self.store, top_k=2)

        self.assertTrue(result["reranked"])
        self.assertEqual(result["rerank_model"], rag.RERANK_MODEL)
        self.assertEqual([item["path"] for item in result["results"]], ["c.md", "a.md"])
        self.assertEqual([item["score"] for item in result["results"]], [0.99, 0.5])
        self.assertEqual([item["rerank_score"] for item in result["results"]], [0.99, 0.5])
        self.assertEqual(
            [item["dense_score"] for item in result["results"]], [0.0, 1.0]
        )
        payload = request.call_args.args[1]
        self.assertEqual(payload["top_n"], 2)
        self.assertEqual(payload["query"], "alpha")
        self.assertEqual(len(payload["documents"]), 3)


if __name__ == "__main__":
    unittest.main(verbosity=2)
