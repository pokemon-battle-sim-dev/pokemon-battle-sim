"""Direct ASGI-level tests for ``src.server.observability``.

``test_observability.py`` drives the middleware through the real app; these
tests call it with tiny fake ASGI apps to pin the contract that is hard to see
over HTTP: non-HTTP pass-through, per-request context isolation, downstream
header precedence, exception logging/re-raise, and metrics semantics.
"""

from __future__ import annotations

import asyncio
import logging
import re
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest

from src.server.observability import (
    REQUEST_ID_HEADER,
    RequestIdLogFilter,
    RequestMetrics,
    RequestObservabilityMiddleware,
    get_request_id,
    new_request_id,
    normalize_request_id,
)

ACCESS_LOGGER = "pokemon.server.access"
_HEX16 = re.compile(r"^[0-9a-f]{16}$")


def _http_scope(*, method="GET", path="/api/v1/health", headers=None):
    raw_headers = [
        (key.lower().encode("latin-1"), value.encode("latin-1"))
        for key, value in (headers or {}).items()
    ]
    return {"type": "http", "method": method, "path": path, "headers": raw_headers}


def _ok_app(observed, *, body=b"ok", status=200, extra_headers=None):
    """Fake app that records the in-request id and sends a normal response."""

    async def app(scope, receive, send):
        observed.append(
            {
                "scope": scope,
                "request_id": get_request_id(),
                "headers": dict(scope.get("headers") or []),
            }
        )
        headers = list(extra_headers or [])
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})

    return app


def _call(middleware, scope):
    """Run one ASGI call and collect every message the app sent."""
    sent = []

    async def send(message):
        sent.append(message)

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    asyncio.run(middleware(scope, receive, send))
    return sent


def _response_header(sent, name):
    wanted = name.lower().encode("latin-1")
    values = []
    for key, value in sent[0]["headers"]:
        if key.lower() == wanted:
            values.append(value.decode("latin-1"))
    return values


def _access_records(caplog):
    return [r for r in caplog.records if r.name == ACCESS_LOGGER]


# ---------------------------------------------------------------------------
# normalize / new ids
# ---------------------------------------------------------------------------
def test_generated_request_ids_are_16_lowercase_hex_and_unique():
    ids = {new_request_id() for _ in range(1000)}
    assert len(ids) > 990  # collision-resistant, not sequential
    for request_id in ids:
        assert _HEX16.match(request_id)
    assert "0" * 16 not in ids


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("abc", "abc"),
        ("  abc  ", "abc"),
        ("\tabc\n", "abc"),
        ("A-Z_0.9:ok", "A-Z_0.9:ok"),
        ("a" * 64, "a" * 64),
        ("  " + "b" * 64 + " ", "b" * 64),
    ],
)
def test_normalize_accepts_safe_tokens_after_trimming(raw, expected):
    assert normalize_request_id(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        None,
        "",
        "   ",
        "a" * 65,
        "has space",
        "line\nbreak",
        "cr\rlf",
        "semi;colon",
        "slash/path",
        "quote\"evil",
        "unicode-\u00e9",
        "<script>",
        "a\tb",
    ],
)
def test_normalize_replaces_missing_unsafe_or_oversized_ids(raw):
    result = normalize_request_id(raw)
    assert result != raw or raw is None
    assert _HEX16.match(result)


# ---------------------------------------------------------------------------
# Header echo / generation
# ---------------------------------------------------------------------------
def test_missing_header_generates_echoed_id_and_logs_completion(caplog):
    metrics = RequestMetrics()
    observed = []
    middleware = RequestObservabilityMiddleware(_ok_app(observed), metrics=metrics)

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = _call(middleware, _http_scope(method="POST", path="/api/v1/battle"))

    ids = _response_header(sent, REQUEST_ID_HEADER)
    assert len(ids) == 1 and _HEX16.match(ids[0])
    assert observed[0]["request_id"] == ids[0]
    # The id is only visible inside the request; it is reset afterwards.
    assert get_request_id() == "-"

    records = _access_records(caplog)
    assert len(records) == 1
    record = records[0]
    assert record.levelno == logging.INFO
    assert record.request_id == ids[0]
    assert record.method == "POST"
    assert record.path == "/api/v1/battle"
    assert record.status == 200
    assert isinstance(record.duration_ms, float) and record.duration_ms >= 0.0
    message = record.getMessage()
    assert message.startswith("request completed ")
    assert f"method=POST path=/api/v1/battle status=200 duration_ms={record.duration_ms:.2f} request_id={ids[0]}" in message
    # Body message passes through unchanged.
    assert sent[1] == {"type": "http.response.body", "body": b"ok"}


def test_incoming_header_is_echoed_case_insensitively_and_trimmed(caplog):
    metrics = RequestMetrics()
    observed = []
    middleware = RequestObservabilityMiddleware(_ok_app(observed), metrics=metrics)

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = _call(middleware, _http_scope(headers={"x-REQUEST-id": "  req-42:abc  "}))

    assert _response_header(sent, REQUEST_ID_HEADER) == ["req-42:abc"]
    assert _access_records(caplog)[0].request_id == "req-42:abc"


def test_unsafe_incoming_header_is_replaced_not_echoed(caplog):
    metrics = RequestMetrics()
    observed = []
    middleware = RequestObservabilityMiddleware(_ok_app(observed), metrics=metrics)
    hostile = "x" * 65

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = _call(middleware, _http_scope(headers={REQUEST_ID_HEADER: hostile}))

    echoed = _response_header(sent, REQUEST_ID_HEADER)
    assert len(echoed) == 1
    assert echoed[0] != hostile and _HEX16.match(echoed[0])


def test_downstream_request_id_header_wins_and_is_not_duplicated(caplog):
    metrics = RequestMetrics()
    observed = []
    app = _ok_app(
        observed,
        extra_headers=[(b"X-Request-Id", b"downstream-id"), (b"content-type", b"application/json")],
    )
    middleware = RequestObservabilityMiddleware(app, metrics=metrics)

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = _call(middleware, _http_scope(headers={REQUEST_ID_HEADER: "incoming-id"}))

    # Exactly one request-id header, the downstream's own value.
    assert _response_header(sent, REQUEST_ID_HEADER) == ["downstream-id"]
    # Other downstream headers are retained in order.
    assert [k.lower() for k, _ in sent[0]["headers"]] == [b"x-request-id", b"content-type"]
    # The access log still records the id assigned to the request.
    assert _access_records(caplog)[0].request_id == "incoming-id"


def test_app_response_start_messages_are_not_mutated_in_place(caplog):
    metrics = RequestMetrics()
    original_headers = [(b"content-type", b"text/plain")]
    observed = []

    async def app(scope, receive, send):
        start = {"type": "http.response.start", "status": 204, "headers": original_headers}
        await send(start)
        # Adding the request id must copy, not mutate the app's own header list.
        assert original_headers == [(b"content-type", b"text/plain")]
        await send({"type": "http.response.body", "body": b""})

    middleware = RequestObservabilityMiddleware(app, metrics=metrics)
    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = _call(middleware, _http_scope())

    assert sent[0]["status"] == 204
    assert [k.lower() for k, _ in sent[0]["headers"]] == [b"content-type", b"x-request-id"]
    assert _access_records(caplog)[0].status == 204


def test_response_start_without_status_or_headers_defaults_to_500(caplog):
    metrics = RequestMetrics()

    async def app(scope, receive, send):
        await send({"type": "http.response.start"})
        await send({"type": "http.response.body", "body": b""})

    middleware = RequestObservabilityMiddleware(app, metrics=metrics)
    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = _call(middleware, _http_scope())

    assert sent[0].get("status") is None  # app's message otherwise untouched
    assert len(_response_header(sent, REQUEST_ID_HEADER)) == 1
    assert _access_records(caplog)[0].status == 500


# ---------------------------------------------------------------------------
# Non-HTTP scopes and metrics
# ---------------------------------------------------------------------------
def test_non_http_scope_is_passed_through_without_metrics_or_logging(caplog):
    metrics = RequestMetrics()
    seen = []

    async def app(scope, receive, send):
        seen.append((scope, get_request_id()))
        await send({"type": "lifespan.startup.complete"})

    middleware = RequestObservabilityMiddleware(app, metrics=metrics)
    scope = {"type": "lifespan"}

    async def scenario():
        sent = []

        async def send(message):
            sent.append(message)

        async def receive():
            return {"type": "lifespan.startup"}

        await middleware(scope, receive, send)
        return sent

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        sent = asyncio.run(scenario())

    assert seen == [(scope, "-")]
    assert sent == [{"type": "lifespan.startup.complete"}]
    assert metrics.request_count == 0
    assert _access_records(caplog) == []


def test_metrics_count_every_http_request_including_errors(caplog):
    metrics = RequestMetrics()
    observed = []
    ok_middleware = RequestObservabilityMiddleware(_ok_app(observed), metrics=metrics)

    async def boom(scope, receive, send):
        raise RuntimeError("kaboom")

    failing = RequestObservabilityMiddleware(boom, metrics=metrics)

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        _call(ok_middleware, _http_scope())
        _call(ok_middleware, _http_scope())
        with pytest.raises(RuntimeError, match="kaboom"):
            _call(failing, _http_scope())
        _call(ok_middleware, _http_scope())

    assert metrics.request_count == 4
    assert [r.status for r in _access_records(caplog)] == [200, 200, 500, 200]


# ---------------------------------------------------------------------------
# Exceptions / context reset
# ---------------------------------------------------------------------------
def test_app_exception_is_logged_with_context_and_re_raised(caplog):
    metrics = RequestMetrics()
    observed = []

    async def boom(scope, receive, send):
        observed.append(get_request_id())
        raise RuntimeError("kaboom")

    middleware = RequestObservabilityMiddleware(boom, metrics=metrics)

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        with pytest.raises(RuntimeError, match="kaboom"):
            _call(middleware, _http_scope(method="PATCH", path="/api/v1/accounts/me", headers={REQUEST_ID_HEADER: "err-1"}))

    assert observed == ["err-1"]
    assert get_request_id() == "-"

    records = _access_records(caplog)
    assert len(records) == 1
    record = records[0]
    assert record.levelno == logging.ERROR
    assert record.request_id == "err-1"
    assert (record.method, record.path, record.status) == ("PATCH", "/api/v1/accounts/me", 500)
    assert isinstance(record.duration_ms, float) and record.duration_ms >= 0.0
    assert record.exc_info is not None and record.exc_info[0] is RuntimeError
    message = record.getMessage()
    assert message.startswith("request failed ")
    assert "status=500" in message and "request_id=err-1" in message


def test_outer_request_id_is_restored_after_inner_request(caplog):
    metrics = RequestMetrics()
    observed = []
    middleware = RequestObservabilityMiddleware(_ok_app(observed), metrics=metrics)

    outer_token = None

    async def scenario():
        nonlocal outer_token
        from src.server.observability import _request_id_var

        outer_token = _request_id_var.set("outer-scope")
        try:
            assert get_request_id() == "outer-scope"
            sent = []

            async def send(message):
                sent.append(message)

            async def receive():
                return {"type": "http.request"}

            await middleware(_http_scope(headers={REQUEST_ID_HEADER: "inner-id"}), receive, send)
            # Resetting to the token restores the surrounding context, not "-".
            assert get_request_id() == "outer-scope"
        finally:
            _request_id_var.reset(outer_token)

    with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
        asyncio.run(scenario())

    assert observed[0]["request_id"] == "inner-id"
    assert get_request_id() == "-"


def test_concurrent_requests_keep_their_own_request_id(caplog):
    metrics = RequestMetrics()
    observed = {}
    both_started = None

    async def scenario():
        nonlocal both_started
        both_started = asyncio.Event()
        entered = 0

        async def app(scope, receive, send):
            nonlocal entered
            request_id = get_request_id()
            entered += 1
            if entered == 2:
                both_started.set()
            # Wait until both requests are in flight; each must still see its own id.
            await both_started.wait()
            await asyncio.sleep(0)
            observed[request_id] = get_request_id()
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b""})

        middleware = RequestObservabilityMiddleware(app, metrics=metrics)

        async def one(request_id):
            sent = []

            async def send(message):
                sent.append(message)

            async def receive():
                return {"type": "http.request"}

            # Simulate each request running in its own task/context.
            await asyncio.create_task(
                middleware(_http_scope(headers={REQUEST_ID_HEADER: request_id}), receive, send)
            )
            return _response_header(sent, REQUEST_ID_HEADER)[0]

        with caplog.at_level(logging.INFO, logger=ACCESS_LOGGER):
            results = await asyncio.gather(one("alpha"), one("beta"))

        assert results == ["alpha", "beta"]
        assert observed == {"alpha": "alpha", "beta": "beta"}
        assert metrics.request_count == 2
        assert get_request_id() == "-"

    asyncio.run(scenario())


# ---------------------------------------------------------------------------
# Log filter and metric primitives
# ---------------------------------------------------------------------------
def test_log_filter_attaches_current_request_id_and_keeps_record():
    from src.server.observability import _request_id_var

    token = _request_id_var.set("filter-id")
    try:
        record = logging.LogRecord("pokemon.test", logging.INFO, __file__, 1, "hello", (), None)
        assert RequestIdLogFilter().filter(record) is True
        assert record.request_id == "filter-id"
    finally:
        _request_id_var.reset(token)

    outside = logging.LogRecord("pokemon.test", logging.INFO, __file__, 1, "hello", (), None)
    assert RequestIdLogFilter().filter(outside) is True
    assert outside.request_id == "-"


def test_metrics_start_at_zero_and_increment_sequentially():
    metrics = RequestMetrics()
    assert metrics.request_count == 0
    assert [metrics.increment() for _ in range(5)] == [1, 2, 3, 4, 5]
    assert metrics.request_count == 5


def test_metrics_are_thread_safe_and_do_not_lose_updates():
    metrics = RequestMetrics()
    workers, per_worker = 8, 200

    def work(_):
        return [metrics.increment() for _ in range(per_worker)]

    with ThreadPoolExecutor(max_workers=workers) as pool:
        batches = list(pool.map(work, range(workers)))

    returned = [value for batch in batches for value in batch]
    assert len(returned) == workers * per_worker
    # Every increment got a distinct ticket and the counter matches the total.
    assert sorted(returned) == list(range(1, workers * per_worker + 1))
    assert metrics.request_count == workers * per_worker


def test_metrics_instances_are_independent():
    first, second = RequestMetrics(), RequestMetrics()
    first.increment()
    first.increment()
    second.increment()
    assert (first.request_count, second.request_count) == (2, 1)


def test_metrics_counter_is_shared_across_threads_created_directly():
    metrics = RequestMetrics()
    barrier = threading.Barrier(4)

    def work():
        barrier.wait(timeout=5)
        for _ in range(25):
            metrics.increment()

    threads = [threading.Thread(target=work) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=10)

    assert metrics.request_count == 100
