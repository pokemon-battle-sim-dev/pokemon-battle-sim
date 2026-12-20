#!/usr/bin/env python3
"""Local semantic-search index for this repository using DKU-hosted models.

Dependencies: Python standard library + numpy (no requests / SDK).
The index is a single JSON file (default: tools/rag/store/index.json).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

import numpy as np


TOOL_DIR = Path(__file__).resolve().parent
DEFAULT_STORE = TOOL_DIR / "store" / "index.json"
DEFAULT_BASE_URL = "https://aichat.dukekunshan.edu.cn:3443"

EMBED_MODEL = "Qwen3-Embedding-8B"
RERANK_MODEL = "Qwen3-Reranker-8B"
EMBED_DIM = 4096
INDEX_SCHEMA_VERSION = 1

API_KEY_ENV = "DKU_API_Key"
API_KEY_REG_PATH = r"Environment"

DEFAULT_MAX_CHARS = 3000
DEFAULT_OVERLAP_CHARS = 300
DEFAULT_BATCH_SIZE = 8
DEFAULT_TIMEOUT = 120.0
MAX_FILE_BYTES = 1_500_000
MAX_RETRIES = 3
RETRY_BASE_DELAY = 2.0
RETRYABLE_STATUS = {408, 429, 500, 502, 503, 504}

TEXT_EXTENSIONS = {
    ".py",
    ".pyi",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".json",
    ".md",
    ".txt",
    ".yml",
    ".yaml",
    ".toml",
    ".css",
    ".scss",
    ".html",
    ".vue",
    ".svelte",
    ".sql",
    ".sh",
    ".ps1",
    ".bat",
    ".ini",
    ".cfg",
    ".xml",
    ".rst",
}
EXTRA_FILENAMES = {"Dockerfile", "Makefile", "Procfile"}
SKIP_DIRS = {
    ".git",
    ".agent-teams",
    ".workbuddy",
    ".tools",
    ".idea",
    ".vscode",
    ".next",
    ".turbo",
    ".venv",
    "venv",
    "env",
    "node_modules",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    "dist",
    "build",
    "coverage",
}
SKIP_FILENAMES = {
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "poetry.lock",
    "uv.lock",
}


class RagError(RuntimeError):
    """An actionable error that should be shown without a traceback."""


@dataclass(frozen=True)
class ClientConfig:
    base_url: str
    embed_url: str
    rerank_url: str | None
    api_key: str | None
    timeout: float
    batch_size: int


def _env_number(name: str, default: Any, cast: Callable[[str], Any]) -> Any:
    raw = os.environ.get(name)
    if not raw:
        return default
    try:
        return cast(raw)
    except ValueError:
        return default


def load_api_key(env_name: str = API_KEY_ENV) -> str | None:
    """Read DKU_API_Key from the environment, then HKCU\\Environment on Windows."""
    value = os.environ.get(env_name)
    if value and value.strip():
        return value.strip()

    if os.name == "nt":
        try:
            import winreg

            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, API_KEY_REG_PATH) as key:
                value, _ = winreg.QueryValueEx(key, env_name)
        except (FileNotFoundError, OSError):
            return None
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def make_config(args: argparse.Namespace) -> ClientConfig:
    base_url = (
        args.base_url
        or os.environ.get("DKU_RAG_BASE_URL")
        or DEFAULT_BASE_URL
    ).rstrip("/")
    embed_url = os.environ.get("DKU_EMBED_URL") or f"{base_url}/v1/embeddings"
    rerank_url = (
        args.rerank_url
        or os.environ.get("DKU_RERANK_URL")
        or f"{base_url}/v1/rerank"
    ).strip() or None
    timeout = float(args.timeout)
    batch_size = int(args.batch_size)
    if timeout <= 0:
        raise RagError("--timeout must be greater than zero.")
    if batch_size < 1:
        raise RagError("--batch-size must be at least 1.")
    return ClientConfig(
        base_url=base_url,
        embed_url=embed_url,
        rerank_url=rerank_url,
        api_key=load_api_key(),
        timeout=timeout,
        batch_size=batch_size,
    )


def _require_api_key(config: ClientConfig) -> str:
    if not config.api_key:
        raise RagError(
            "DKU_API_Key is not set. Set the environment variable DKU_API_Key, "
            "or add HKCU\\Environment\\DKU_API_Key on Windows."
        )
    return config.api_key


def _build_opener() -> urllib.request.OpenerDirector:
    """Prefer a direct connection to the campus endpoint.

    Python on Windows picks up the registry system proxy, which can block the
    internal DKU host. Explicit environment/config proxies still take priority.
    """
    configured_proxy = os.environ.get("DKU_RAG_PROXY")
    if configured_proxy:
        return urllib.request.build_opener(
            urllib.request.ProxyHandler(
                {"http": configured_proxy, "https": configured_proxy}
            )
        )
    proxy_env_names = (
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
    )
    if any(os.environ.get(name) for name in proxy_env_names):
        return urllib.request.build_opener()
    return urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _error_detail(exc: urllib.error.HTTPError) -> str:
    try:
        raw = exc.read(4096).decode("utf-8", errors="replace")
    except Exception:
        return ""
    detail: Any = raw
    try:
        payload = json.loads(raw)
        if isinstance(payload, dict):
            detail = (
                payload.get("detail")
                or payload.get("message")
                or payload.get("error")
                or raw
            )
            if isinstance(detail, dict):
                detail = detail.get("message") or json.dumps(
                    detail, ensure_ascii=False
                )
    except (TypeError, ValueError):
        pass
    text = " ".join(str(detail).split())
    return text[:300]


def _request_json(
    url: str,
    payload: dict[str, Any],
    api_key: str,
    *,
    timeout: float,
    max_attempts: int = MAX_RETRIES,
) -> Any:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise RagError(f"Invalid API URL: {url!r}")

    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "pokemon-battle-sim-rag/1.0",
    }

    for attempt in range(1, max_attempts + 1):
        request = urllib.request.Request(
            url, data=body, headers=headers, method="POST"
        )
        try:
            with _build_opener().open(request, timeout=timeout) as response:
                raw = response.read()
            try:
                return json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                raise RagError(
                    f"The API at {url} returned a non-JSON response."
                ) from None
        except urllib.error.HTTPError as exc:
            detail = _error_detail(exc)
            if exc.code in RETRYABLE_STATUS and attempt < max_attempts:
                time.sleep(RETRY_BASE_DELAY * (2 ** (attempt - 1)))
                continue
            if exc.code in (401, 403):
                raise RagError(
                    f"DKU API rejected the credential at {url} (HTTP {exc.code}). "
                    f"Check that DKU_API_Key is valid and not expired. {detail}"
                ) from None
            raise RagError(
                f"Request to {url} failed with HTTP {exc.code}: {detail}"
            ) from None
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            if attempt < max_attempts:
                time.sleep(RETRY_BASE_DELAY * (2 ** (attempt - 1)))
                continue
            reason = getattr(exc, "reason", exc)
            raise RagError(
                f"Could not connect to {url} after {max_attempts} attempts: {reason}"
            ) from None

    raise RagError(f"Request to {url} failed after {max_attempts} attempts.")


def _normalize_rows(matrix: Any) -> np.ndarray:
    array = np.asarray(matrix, dtype=np.float32)
    if array.ndim == 1:
        array = array.reshape(1, -1)
    if array.ndim != 2:
        raise RagError("Embedding matrix has an unexpected shape.")
    if not np.all(np.isfinite(array)):
        raise RagError("Embedding API returned a non-finite value.")
    norms = np.linalg.norm(array, axis=1, keepdims=True)
    if np.any(norms < 1e-12):
        raise RagError("Embedding API returned a zero-length vector.")
    return array / norms


def _parse_embeddings(payload: Any, expected_count: int) -> np.ndarray:
    if isinstance(payload, list):
        raw_items = payload
    elif isinstance(payload, dict):
        raw_items = payload.get("data")
        if raw_items is None:
            raw_items = payload.get("embeddings")
    else:
        raw_items = None

    if not isinstance(raw_items, list):
        raise RagError(
            "Embedding API response is missing a 'data' array of embeddings."
        )
    if len(raw_items) != expected_count:
        raise RagError(
            f"Embedding API returned {len(raw_items)} vectors for "
            f"{expected_count} inputs."
        )

    items: list[tuple[int, Any]] = []
    for position, item in enumerate(raw_items):
        if isinstance(item, dict):
            index = item.get("index", position)
            embedding = item.get("embedding")
        else:
            index = position
            embedding = item
        if isinstance(index, bool) or not isinstance(index, int):
            raise RagError("Embedding API returned an invalid item index.")
        if embedding is None:
            raise RagError("Embedding API returned an item without an embedding.")
        items.append((index, embedding))

    items.sort(key=lambda pair: pair[0])
    if [index for index, _ in items] != list(range(expected_count)):
        raise RagError("Embedding API returned duplicate or missing item indices.")

    vectors: list[np.ndarray] = []
    for _, embedding in items:
        try:
            vector = np.asarray(embedding, dtype=np.float32)
        except (TypeError, ValueError):
            raise RagError("Embedding API returned a non-numeric vector.") from None
        if vector.shape != (EMBED_DIM,):
            actual = vector.shape[0] if vector.ndim == 1 else vector.shape
            raise RagError(
                f"Embedding dimension mismatch: expected {EMBED_DIM}, got {actual}."
            )
        if not np.all(np.isfinite(vector)):
            raise RagError("Embedding API returned a non-finite vector value.")
        vectors.append(vector)
    return _normalize_rows(np.stack(vectors).astype(np.float32))


def embed_texts(
    texts: Sequence[str],
    config: ClientConfig,
    *,
    progress: Callable[[int, int], None] | None = None,
) -> np.ndarray:
    if not texts:
        raise RagError("Cannot embed an empty list of texts.")
    api_key = _require_api_key(config)
    batches: list[np.ndarray] = []
    total = len(texts)
    for start in range(0, total, config.batch_size):
        batch = list(texts[start : start + config.batch_size])
        payload = {"model": EMBED_MODEL, "input": batch}
        response = _request_json(
            config.embed_url, payload, api_key, timeout=config.timeout
        )
        batches.append(_parse_embeddings(response, len(batch)))
        if progress:
            progress(min(start + len(batch), total), total)
    return np.vstack(batches).astype(np.float32)


def chunk_text(
    text: str,
    max_chars: int = DEFAULT_MAX_CHARS,
    overlap_chars: int = DEFAULT_OVERLAP_CHARS,
) -> list[dict[str, Any]]:
    """Split text into line-aware chunks with a bounded character budget."""
    if max_chars < 1:
        raise ValueError("max_chars must be positive")
    if overlap_chars < 0 or overlap_chars >= max_chars:
        raise ValueError("overlap_chars must satisfy 0 <= overlap_chars < max_chars")

    normalized = text.replace("\r\n", "\n").replace("\r", "\n")
    pieces: list[tuple[int, str]] = []
    for line_number, line in enumerate(normalized.split("\n"), start=1):
        if not line.strip():
            continue
        if len(line) <= max_chars:
            pieces.append((line_number, line))
            continue
        step = max(1, max_chars - overlap_chars)
        for position in range(0, len(line), step):
            piece = line[position : position + max_chars]
            if piece.strip():
                pieces.append((line_number, piece))
            if position + max_chars >= len(line):
                break

    chunks: list[dict[str, Any]] = []
    cursor = 0
    total = len(pieces)
    while cursor < total:
        start = cursor
        size = 0
        end = cursor
        while end < total:
            piece_length = len(pieces[end][1])
            candidate_size = (
                piece_length if end == start else size + 1 + piece_length
            )
            if end > start and candidate_size > max_chars:
                break
            size = candidate_size
            end += 1

        selected = pieces[start:end]
        chunks.append(
            {
                "start_line": selected[0][0],
                "end_line": selected[-1][0],
                "text": "\n".join(piece[1] for piece in selected),
            }
        )
        if end >= total:
            break

        overlap_start = end
        overlap_size = 0
        while overlap_start > start + 1:
            piece_length = len(pieces[overlap_start - 1][1])
            if overlap_size + piece_length + 1 > overlap_chars:
                break
            overlap_start -= 1
            overlap_size += piece_length + 1
        cursor = overlap_start if overlap_start < end else end

    return chunks


def _is_indexable(filename: str) -> bool:
    lower = filename.lower()
    if lower in SKIP_FILENAMES:
        return False
    if lower.endswith((".min.js", ".min.css", ".map")):
        return False
    if filename in EXTRA_FILENAMES:
        return True
    return Path(lower).suffix in TEXT_EXTENSIONS


def _display_path(path: Path, root: Path) -> str:
    resolved = path.resolve()
    try:
        return resolved.relative_to(root).as_posix()
    except ValueError:
        return resolved.as_posix()


def discover_files(
    paths: Sequence[str],
    *,
    root: Path,
    skip_files: Iterable[Path] = (),
) -> list[Path]:
    skip_resolved = {path.resolve() for path in skip_files}
    seen: set[Path] = set()
    found: list[Path] = []

    def add(candidate: Path) -> None:
        resolved = candidate.resolve()
        if resolved in skip_resolved or resolved in seen:
            return
        seen.add(resolved)
        found.append(candidate)

    for raw_path in paths:
        source = Path(raw_path).expanduser()
        if not source.exists():
            raise RagError(f"Path not found: {raw_path}")
        if source.is_file():
            add(source)
            continue
        if not source.is_dir():
            print(f"warning: skipping non-regular path: {raw_path}", file=sys.stderr)
            continue
        for dirpath, dirnames, filenames in os.walk(source):
            dirnames[:] = sorted(
                name for name in dirnames if name not in SKIP_DIRS
            )
            for filename in sorted(filenames):
                if not _is_indexable(filename):
                    continue
                candidate = Path(dirpath) / filename
                resolved = candidate.resolve()
                if resolved in skip_resolved:
                    continue
                add(candidate)
    return found


def _read_text_file(path: Path) -> str | None:
    try:
        size = path.stat().st_size
    except OSError:
        return None
    if size > MAX_FILE_BYTES:
        print(
            f"warning: skipping file larger than {MAX_FILE_BYTES} bytes: {path}",
            file=sys.stderr,
        )
        return None
    try:
        raw = path.read_bytes()
    except OSError as exc:
        print(f"warning: skipping unreadable file {path}: {exc}", file=sys.stderr)
        return None
    if b"\x00" in raw[:4096]:
        return None
    return raw.decode("utf-8-sig", errors="replace")


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp_path = path.with_name(f"{path.name}.tmp-{os.getpid()}")
    try:
        with temp_path.open("w", encoding="utf-8", newline="\n") as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
            handle.write("\n")
        os.replace(temp_path, path)
    finally:
        try:
            if temp_path.exists():
                temp_path.unlink()
        except OSError:
            pass


def load_index(store_path: Path) -> dict[str, Any]:
    if not store_path.exists():
        raise RagError(
            f"Index not found at {store_path}. Run 'index <paths>' first."
        )
    try:
        with store_path.open("r", encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError) as exc:
        raise RagError(f"Could not read index at {store_path}: {exc}") from None
    if not isinstance(data, dict):
        raise RagError(f"Index at {store_path} is not a JSON object.")
    chunks = data.get("chunks")
    if not isinstance(chunks, list):
        raise RagError(f"Index at {store_path} is missing its 'chunks' array.")
    for position, chunk in enumerate(chunks):
        if (
            not isinstance(chunk, dict)
            or not isinstance(chunk.get("path"), str)
            or not isinstance(chunk.get("text"), str)
            or not chunk["text"].strip()
        ):
            raise RagError(
                f"Index at {store_path} has an invalid chunk at position {position}."
            )
    return data


def build_index(
    paths: Sequence[str],
    config: ClientConfig,
    store_path: Path,
    *,
    max_chars: int = DEFAULT_MAX_CHARS,
    overlap_chars: int = DEFAULT_OVERLAP_CHARS,
) -> dict[str, Any]:
    if max_chars < 1:
        raise RagError("--max-chars must be positive.")
    if overlap_chars < 0 or overlap_chars >= max_chars:
        raise RagError("--overlap-chars must satisfy 0 <= overlap < max-chars.")
    _require_api_key(config)

    root = Path.cwd().resolve()
    files = discover_files(paths, root=root, skip_files=[store_path])
    records: list[dict[str, Any]] = []
    indexed_files = 0
    for file_path in files:
        text = _read_text_file(file_path)
        if text is None:
            continue
        chunks = chunk_text(text, max_chars=max_chars, overlap_chars=overlap_chars)
        if not chunks:
            continue
        indexed_files += 1
        display = _display_path(file_path, root)
        for chunk in chunks:
            records.append(
                {
                    "id": len(records),
                    "path": display,
                    "start_line": chunk["start_line"],
                    "end_line": chunk["end_line"],
                    "text": chunk["text"],
                }
            )

    if not records:
        raise RagError("No indexable text content was found in the given paths.")

    total = len(records)

    def report_progress(done: int, count: int) -> None:
        print(f"[rag] embedded {done}/{count} chunks", file=sys.stderr)

    vectors = embed_texts(
        [record["text"] for record in records], config, progress=report_progress
    )
    if vectors.shape != (total, EMBED_DIM):
        raise RagError(
            f"Embedding dimension mismatch: expected {(total, EMBED_DIM)}, "
            f"got {vectors.shape}."
        )

    for record, vector in zip(records, vectors):
        record["vector"] = [round(float(value), 6) for value in vector]

    fingerprint = hashlib.sha256()
    for record in records:
        fingerprint.update(record["path"].encode("utf-8"))
        fingerprint.update(b":")
        fingerprint.update(record["text"].encode("utf-8"))
        fingerprint.update(b"\n")

    data: dict[str, Any] = {
        "schema_version": INDEX_SCHEMA_VERSION,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "embed_model": EMBED_MODEL,
        "rerank_model": RERANK_MODEL,
        "dim": EMBED_DIM,
        "base_url": config.base_url,
        "sources": list(paths),
        "file_count": indexed_files,
        "chunk_count": total,
        "chunk_options": {
            "max_chars": max_chars,
            "overlap_chars": overlap_chars,
        },
        "vectors": "L2-normalized float32 values rounded to 6 decimals",
        "content_sha256": fingerprint.hexdigest(),
        "chunks": records,
    }
    _atomic_write_json(store_path, data)
    return data


def rerank_candidates(
    query: str,
    candidates: list[dict[str, Any]],
    top_k: int,
    config: ClientConfig,
) -> list[dict[str, Any]]:
    if not config.rerank_url:
        raise RagError("Rerank URL is not configured.")
    api_key = _require_api_key(config)
    payload = {
        "model": RERANK_MODEL,
        "query": query,
        "documents": [candidate["chunk"]["text"] for candidate in candidates],
        "top_n": min(top_k, len(candidates)),
    }
    response = _request_json(
        config.rerank_url, payload, api_key, timeout=config.timeout
    )
    raw_results = response.get("results") if isinstance(response, dict) else None
    if not isinstance(raw_results, list) or not raw_results:
        raise RagError(
            "Rerank API response is missing a non-empty 'results' array."
        )

    scores_by_index: dict[int, float] = {}
    for position, item in enumerate(raw_results):
        if not isinstance(item, dict):
            raise RagError("Rerank API returned a non-object result.")
        raw_index = item.get("index", position)
        raw_score = item.get("relevance_score", item.get("score"))
        if isinstance(raw_index, bool):
            raise RagError("Rerank API returned an invalid document index.")
        try:
            index = int(raw_index)
            score = float(raw_score)
        except (TypeError, ValueError):
            raise RagError(
                "Rerank API returned an invalid index or relevance_score."
            ) from None
        if index < 0 or index >= len(candidates):
            raise RagError(f"Rerank API returned out-of-range index {index}.")
        if not math.isfinite(score):
            raise RagError("Rerank API returned a non-finite relevance_score.")
        scores_by_index[index] = max(score, scores_by_index.get(index, -math.inf))

    ranked: list[dict[str, Any]] = []
    for index, score in scores_by_index.items():
        candidate = candidates[index]
        candidate["rerank_score"] = score
        candidate["score"] = score
        ranked.append(candidate)
    ranked.sort(key=lambda item: (-item["score"], -item["dense_score"]))
    return ranked[: min(top_k, len(candidates))]


def query_index(
    query: str,
    config: ClientConfig,
    store_path: Path,
    *,
    top_k: int = 8,
    candidates_count: int = 24,
    use_rerank: bool = True,
) -> dict[str, Any]:
    if not query.strip():
        raise RagError("Query text must not be empty.")
    if top_k < 1:
        raise RagError("--top-k must be at least 1.")
    if candidates_count < 1:
        raise RagError("--candidates must be at least 1.")
    data = load_index(store_path)
    if data.get("embed_model") != EMBED_MODEL:
        raise RagError(
            f"Index was built with {data.get('embed_model')!r}, expected "
            f"{EMBED_MODEL!r}. Rebuild the index."
        )
    if data.get("dim") != EMBED_DIM:
        raise RagError(
            f"Index dimension is {data.get('dim')!r}, expected {EMBED_DIM}. "
            "Rebuild the index."
        )
    chunks = data["chunks"]
    if not chunks:
        raise RagError(f"Index at {store_path} contains zero chunks. Rebuild it.")

    try:
        matrix = np.asarray([chunk["vector"] for chunk in chunks], dtype=np.float32)
    except (KeyError, TypeError, ValueError):
        raise RagError("Index contains an invalid vector. Rebuild the index.") from None
    if matrix.shape != (len(chunks), EMBED_DIM):
        raise RagError(
            f"Index vector shape mismatch: expected {(len(chunks), EMBED_DIM)}, "
            f"got {matrix.shape}. Rebuild the index."
        )
    matrix = _normalize_rows(matrix)

    query_vector = embed_texts([query], config)
    dense_scores = matrix @ query_vector[0]
    candidate_count = min(max(candidates_count, top_k), len(chunks))
    ranked_indices = np.argsort(-dense_scores, kind="stable")[:candidate_count]
    candidates = [
        {"chunk": chunks[int(index)], "dense_score": float(dense_scores[int(index)])}
        for index in ranked_indices
    ]

    reranked = False
    if use_rerank and config.rerank_url:
        final = rerank_candidates(query, candidates, top_k, config)
        reranked = True
    else:
        if use_rerank and not config.rerank_url:
            print(
                "warning: DKU_RERANK_URL is not configured; skipping "
                f"{RERANK_MODEL} rerank and returning dense retrieval results.",
                file=sys.stderr,
            )
        final = candidates[: min(top_k, len(candidates))]
        for candidate in final:
            candidate["score"] = candidate["dense_score"]
            candidate["rerank_score"] = None

    results: list[dict[str, Any]] = []
    for candidate in final:
        chunk = candidate["chunk"]
        results.append(
            {
                "path": chunk["path"],
                "start_line": chunk.get("start_line"),
                "end_line": chunk.get("end_line"),
                "score": candidate["score"],
                "dense_score": candidate["dense_score"],
                "rerank_score": candidate.get("rerank_score"),
                "text": chunk["text"],
            }
        )
    return {
        "query": query,
        "embed_model": EMBED_MODEL,
        "rerank_model": RERANK_MODEL if reranked else None,
        "reranked": reranked,
        "store": str(store_path),
        "results": results,
    }


def cmd_index(args: argparse.Namespace, config: ClientConfig, store_path: Path) -> int:
    data = build_index(
        args.paths,
        config,
        store_path,
        max_chars=args.max_chars,
        overlap_chars=args.overlap_chars,
    )
    print(f"store: {store_path}")
    print(f"embed_model: {data['embed_model']}")
    print(f"dim: {data['dim']}")
    print(f"files: {data['file_count']}")
    print(f"chunks: {data['chunk_count']}")
    return 0


def cmd_list(store_path: Path) -> int:
    print(f"store: {store_path}")
    if not store_path.exists():
        print("index: not found")
        print(f"embed_model: {EMBED_MODEL}")
        print(f"rerank_model: {RERANK_MODEL}")
        print(f"dim: {EMBED_DIM}")
        print("chunks: 0")
        print("files: 0")
        return 0
    data = load_index(store_path)
    chunks = data["chunks"]
    non_empty = sum(1 for chunk in chunks if chunk["text"].strip())
    files = {
        chunk["path"] for chunk in chunks if chunk["text"].strip()
    }
    print("index: found")
    print(f"embed_model: {data.get('embed_model')}")
    print(f"rerank_model: {data.get('rerank_model')}")
    print(f"dim: {data.get('dim')}")
    print(f"chunks: {non_empty}")
    print(f"files: {len(files)}")
    print(f"created_at: {data.get('created_at')}")
    print(f"sources: {', '.join(str(item) for item in data.get('sources', []))}")
    return 0


def cmd_query(args: argparse.Namespace, config: ClientConfig, store_path: Path) -> int:
    response = query_index(
        args.query_text,
        config,
        store_path,
        top_k=args.top_k,
        candidates_count=args.candidates,
        use_rerank=not args.no_rerank,
    )
    if args.json:
        print(json.dumps(response, ensure_ascii=False, indent=2))
        return 0

    print(f"query: {response['query']}")
    mode = (
        f"reranked with {response['rerank_model']}"
        if response["reranked"]
        else "dense only (rerank skipped)"
    )
    print(f"mode: {mode}")
    for position, result in enumerate(response["results"], start=1):
        line = (
            f"[{position}] {result['path']}:{result['start_line']}-"
            f"{result['end_line']} dense={result['dense_score']:.6f}"
        )
        if result["rerank_score"] is not None:
            line += f" rerank={result['rerank_score']:.6f}"
        print(line)
        preview = " ".join(result["text"].split())
        if len(preview) > 300:
            preview = preview[:300] + "..."
        print(f"    {preview}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rag.py",
        description=(
            "Semantic search over repository text chunks using DKU-hosted "
            f"{EMBED_MODEL} and optional {RERANK_MODEL} reranking."
        ),
    )
    parser.add_argument(
        "--store",
        default=os.environ.get("DKU_RAG_STORE") or str(DEFAULT_STORE),
        help="Path to index.json (default: tools/rag/store/index.json).",
    )
    parser.add_argument(
        "--base-url",
        default=None,
        help="DKU API base URL (default: DKU_RAG_BASE_URL or the DKU aichat host).",
    )
    parser.add_argument(
        "--rerank-url",
        default=None,
        help=(
            "Full rerank endpoint URL (default: DKU_RERANK_URL). "
            "Defaults to the OpenAI-compatible gateway /v1/rerank."
        ),
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=_env_number("DKU_RAG_TIMEOUT", DEFAULT_TIMEOUT, float),
        help="Per-request timeout in seconds (default: 120).",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=_env_number("DKU_RAG_BATCH_SIZE", DEFAULT_BATCH_SIZE, int),
        help="Embedding batch size (default: 8).",
    )

    subparsers = parser.add_subparsers(dest="command", required=True)

    index_parser = subparsers.add_parser(
        "index", help="Build a fresh index from files or directories."
    )
    index_parser.add_argument("paths", nargs="+", help="Files and/or directories.")
    index_parser.add_argument(
        "--max-chars",
        type=int,
        default=_env_number("DKU_RAG_MAX_CHARS", DEFAULT_MAX_CHARS, int),
        help=f"Maximum characters per chunk (default: {DEFAULT_MAX_CHARS}).",
    )
    index_parser.add_argument(
        "--overlap-chars",
        type=int,
        default=_env_number("DKU_RAG_OVERLAP_CHARS", DEFAULT_OVERLAP_CHARS, int),
        help=f"Character overlap between chunks (default: {DEFAULT_OVERLAP_CHARS}).",
    )

    subparsers.add_parser("list", help="Print the stored index metadata and counts.")

    query_parser = subparsers.add_parser(
        "query", aliases=["search"], help="Search the index semantically."
    )
    query_parser.add_argument("query_text", help="Natural-language query.")
    query_parser.add_argument(
        "-k", "--top-k", type=int, default=8, help="Number of results (default: 8)."
    )
    query_parser.add_argument(
        "--candidates",
        type=int,
        default=24,
        help="Dense-retrieval candidates passed to the reranker (default: 24).",
    )
    query_parser.add_argument(
        "--no-rerank", action="store_true", help="Skip the reranker even if configured."
    )
    query_parser.add_argument(
        "--json", action="store_true", help="Emit machine-readable JSON."
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except (AttributeError, ValueError):
            pass
    parser = build_parser()
    args = parser.parse_args(argv)
    store_path = Path(args.store).expanduser().resolve()
    try:
        if args.command == "list":
            return cmd_list(store_path)
        config = make_config(args)
        if args.command == "index":
            return cmd_index(args, config, store_path)
        if args.command in ("query", "search"):
            return cmd_query(args, config, store_path)
        parser.error(f"Unknown command: {args.command}")
    except RagError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("error: interrupted", file=sys.stderr)
        return 130
    return 0


if __name__ == "__main__":
    sys.exit(main())
