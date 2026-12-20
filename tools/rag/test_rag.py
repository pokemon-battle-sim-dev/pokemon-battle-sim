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

        if self.path == "/api/embeddings":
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
            item for item in self.state.requests if item["path"] == "/api/embeddings"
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

    def test_query_without_rerank_url_warns_and_uses_dense(self) -> None:
        indexed = self._run("index", "docs")
        self.assertEqual(indexed.returncode, 0, indexed.stderr)
        queried = self._run("query", "water", "-k", "1", "--json")
        self.assertEqual(queried.returncode, 0, queried.stderr)
        self.assertIn("DKU_RERANK_URL", queried.stderr)
        response = json.loads(queried.stdout)
        self.assertFalse(response["reranked"])
        self.assertIsNone(response["rerank_model"])
        self.assertEqual(response["results"][0]["path"], "docs/alpha.md")
        self.assertIsNone(response["results"][0]["rerank_score"])
        self.assertFalse(any(item["path"] == "/v1/rerank" for item in self.state.requests))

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


if __name__ == "__main__":
    unittest.main(verbosity=2)
