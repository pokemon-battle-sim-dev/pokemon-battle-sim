from scripts.team_scheduling_metrics import (
    duplicate_pr_groups,
    ledger_stats,
    minutes_between,
    parse_ts,
    pr_lifecycle,
    summarize,
    task_stats,
)


def test_parse_ts_and_minutes():
    start = parse_ts("2026-12-21T00:00:00Z")
    end = parse_ts("2026-12-21T01:30:00Z")
    assert minutes_between(start, end) == 90.0
    assert parse_ts(None) is None


def test_summarize_empty_and_values():
    assert summarize([])["n"] == 0
    result = summarize([2.0, 4.0, 6.0])
    assert result["median"] == 4.0 and result["max"] == 6.0


def test_pr_lifecycle_and_duplicates():
    prs = [
        {"number": 1, "state": "MERGED", "headRefName": "feat/a", "createdAt": "2026-12-21T00:00:00Z", "mergedAt": "2026-12-21T00:10:00Z"},
        {"number": 2, "state": "MERGED", "headRefName": "feat/a", "createdAt": "2026-12-21T00:00:00Z", "mergedAt": "2026-12-21T00:30:00Z"},
        {"number": 3, "state": "OPEN", "headRefName": "feat/b", "createdAt": "2026-12-21T00:00:00Z", "mergedAt": None},
    ]
    life = pr_lifecycle(prs)
    assert life["merged_count"] == 2
    assert life["lifetime_minutes"]["median"] == 20.0
    assert duplicate_pr_groups(prs) == [[1, 2]]


def test_task_stats_counts_cancellation_and_verification():
    team = {
        "tasks": [
            {"id": "t1", "status": "completed", "kind": "work"},
            {"id": "t2", "status": "cancelled", "kind": "verification"},
            {"id": "t3", "status": "failed", "kind": "verification"},
            {"id": "t4", "status": "completed", "kind": "verification"},
        ]
    }
    stats = task_stats(team)
    assert stats["total"] == 4
    assert stats["cancelled_rate"] == 0.25
    assert stats["failed"] == 1
    assert stats["verification_first_pass_yield"] == 0.5


def test_ledger_stats_computes_wait_dwell_and_merge():
    rows = [
        {
            "pr": 1,
            "queuedAt": "2026-12-21T00:00:00Z",
            "startedAt": "2026-12-21T00:05:00Z",
            "labelRemovedAt": "2026-12-21T00:15:00Z",
            "mergedAt": "2026-12-21T00:16:00Z",
        }
    ]
    stats = ledger_stats(rows)
    assert stats["qa_queue_wait_minutes"]["median"] == 5.0
    assert stats["qa_dwell_minutes"]["median"] == 10.0
    assert stats["label_removed_to_merge_minutes"]["median"] == 1.0
