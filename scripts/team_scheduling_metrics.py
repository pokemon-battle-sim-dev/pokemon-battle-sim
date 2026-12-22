#!/usr/bin/env python3
"""Print Agent-team scheduling metrics after a review/merge batch.

It reads:
  - GitHub PRs (via `gh pr list`, merged state by default)
  - AgentTeams team.json (task lifecycle / cancellation / QA failure stats)
  - optional scheduling ledger JSONL (pr, headSha, lane, queuedAt, startedAt,
    labelRemovedAt) when present

Example:
  python scripts/team_scheduling_metrics.py --repo owner/repo \
      --team-file ../.agent-teams/team/team.json --since 2026-12-21T00:00:00Z
"""
from __future__ import annotations

import argparse
import json
import statistics
import subprocess
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

REQUIRED_CHECKS = {
    "Backend (Python 3.12 + pytest)",
    "Frontend (Node 20 + build)",
    "Build backend image",
    "Build frontend image",
    "CD verify (compose & runtime smoke test)",
}


def parse_ts(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(timex(value))
    except ValueError:
        return None


def timex(value: str) -> str:
    return value.strip().replace("Z", "+00:00")


def minutes_between(start: datetime | None, end: datetime | None) -> float | None:
    if not start or not end:
        return None
    return (end - start).total_seconds() / 60.0


def summarize(values: list[float]) -> dict:
    if not values:
        return {"n": 0, "median": None, "mean": None, "max": None, "min": None}
    return {
        "n": len(values),
        "median": round(statistics.median(values), 2),
        "mean": round(statistics.mean(values), 2),
        "max": round(max(values), 2),
        "min": round(min(values), 2),
    }


def task_stats(team: dict) -> dict:
    tasks = team.get("tasks", []) if isinstance(team, dict) else team
    by_status = Counter(str(t.get("status", "")) for t in tasks)
    by_kind = Counter(str(t.get("kind", "work")) for t in tasks)
    total = len(tasks)
    cancelled = by_status.get("cancelled", 0)
    failed = by_status.get("failed", 0)
    verification = [t for t in tasks if t.get("kind") == "verification"]
    verification_failed = sum(1 for t in verification if t.get("status") == "failed")
    verification_done = sum(1 for t in tasks if t.get("kind") == "verification" and t.get("status") == "completed")
    verification_judged = verification_done + verification_failed
    return {
        "total": total,
        "by_status": dict(by_status),
        "by_kind": dict(by_kind),
        "cancelled_rate": round(cancelled / total, 4) if total else 0.0,
        "failed": failed,
        "verification_total": len(verification),
        "verification_failed": verification_failed,
        "verification_first_pass_yield": (
            round(verification_done / verification_judged, 4) if verification_judged else None
        ),
    }


def duplicate_pr_groups(prs: list[dict]) -> list[list[int]]:
    by_branch: dict[str, list[dict]] = defaultdict(list)
    for p in prs:
        branch = p.get("headRefName")
        if branch:
            by_branch[branch].append(p)
    groups = []
    for branch, rows in sorted(by_branch.items()):
        if len(rows) > 1:
            groups.append(sorted(int(r["number"]) for r in rows))
    return groups


def pr_lifecycle(prs: list[dict]) -> dict:
    merged = [p for p in prs if p.get("state") == "MERGED"]
    # When --state merged is used every row is merged; be tolerant of all states.
    if not merged:
        merged = [p for p in prs if p.get("mergedAt")]
    lifetimes = []
    for p in merged:
        m = minutes_between(parse_ts(p.get("createdAt")), parse_ts(p.get("mergedAt")))
        if m is not None:
            lifetimes.append(m)
    return {"merged_count": len(merged), "lifetime_minutes": summarize(lifetimes)}


def stats_by_key(rows: list[dict], key: str) -> dict:
    grouped: dict[str, list[float]] = defaultdict(list)
    for row in rows:
        if row.get(key) is not None:
            grouped[str(row.get("pr", row.get("number", "")))].append(float(row[key]))
    return {k: summarize(v) for k, v in sorted(grouped.items())}


def ledger_stats(rows: list[dict]) -> dict:
    """Aggregate a scheduling ledger created by the captain at QA dispatch."""
    qa_wait = []
    qa_dwell = []
    label_to_merge = []
    for r in rows:
        queued = parse_ts(r.get("queuedAt"))
        started = parse_ts(r.get("startedAt"))
        removed = parse_ts(r.get("labelRemovedAt"))
        merged = parse_ts(r.get("mergedAt"))
        if queued and started:
            qa_wait.append(minutes_between(queued, started))
        if started and removed:
            qa_dwell.append(minutes_between(started, removed))
        if removed and merged:
            label_to_merge.append(minutes_between(removed, merged))
    return {
        "qa_queue_wait_minutes": summarize([x for x in qa_wait if x is not None]),
        "qa_dwell_minutes": summarize([x for x in qa_dwell if x is not None]),
        "label_removed_to_merge_minutes": summarize([x for x in label_to_merge if x is not None]),
    }


def gh_json(*args: str):
    out = subprocess.run(
        ["gh", *args], text=True, encoding="utf-8", errors="replace", capture_output=True, check=True
    )
    return json.loads(out.stdout or "[]")


def fetch_prs(repo: str, limit: int, state: str) -> list[dict]:
    fields = "number,title,state,createdAt,mergedAt,headRefName,headRefOid,labels,url"
    return gh_json("pr", "list", "--repo", repo, "--state", state, "--limit", str(limit), "--json", fields)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="owner/name, or . to infer with gh")
    parser.add_argument("--team-file", default=None)
    parser.add_argument("--ledger", default=None, help="optional scheduling ledger JSONL")
    parser.add_argument("--since", default=None, help="ISO timestamp; only PRs merged after are counted")
    parser.add_argument("--limit", type=int, default=100)
    parser.add_argument("--json", action="store_true", help="output JSON instead of Markdown")
    args = parser.parse_args(argv)

    repo = args.repo
    if repo == ".":
        repo = gh_json("repo", "view", "--json", "nameWithOwner")["nameWithOwner"]
    state = "merged" if args.since else "all"
    prs = fetch_prs(repo, args.limit, state)
    since = parse_ts(args.since)
    if since:
        prs = [p for p in prs if (parse_ts(p.get("mergedAt")) or datetime.min.replace(tzinfo=timezone.utc)) >= since]

    team = {}
    if args.team_file:
        team = json.loads(Path(args.team_file).read_text(encoding="utf-8"))
    else:
        candidates = sorted(Path(".").glob(".agent-teams/*/team.json"))
        if candidates:
            team = json.loads(candidates[0].read_text(encoding="utf-8"))

    ledger_rows = []
    if args.ledger and Path(args.ledger).exists():
        ledger_rows = [json.loads(line) for line in Path(args.ledger).read_text(encoding="utf-8").splitlines() if line.strip()]

    report = {
        "repo": repo,
        "since": args.since,
        "pr_lifecycle": pr_lifecycle(prs),
        "duplicate_pr_groups": duplicate_pr_groups(prs),
        "open_prs": [p["number"] for p in prs if p.get("state") == "OPEN"],
        "tasks": task_stats(team) if team else None,
        "ledger": ledger_stats(ledger_rows) if ledger_rows else None,
    }

    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0

    life = report["pr_lifecycle"]["lifetime_minutes"]
    print(f"# Agent team scheduling metrics - {repo}")
    if args.since:
        print(f"Window: since {args.since}")
    print(f"\n- Merged PRs: {report['pr_lifecycle']['merged_count']}")
    if life["n"]:
        print(f"- PR lifetime (min): median {life['median']}, mean {life['mean']}, max {life['max']}, n={life['n']}")
    print(f"- Duplicate PR groups (same headRefName): {report['duplicate_pr_groups'] or 'none'}")
    print(f"- Open PRs: {report['open_prs'] or 'none'}")
    if report["tasks"]:
        t = report["tasks"]
        print(
            f"- Tasks: total {t['total']}, status {t['by_status']}, "
            f"cancelled rate {t['cancelled_rate']:.1%}, failed {t['failed']}, "
            f"verification first-pass yield {t['verification_first_pass_yield']}"
        )
    if report["ledger"]:
        for name, s in report["ledger"].items():
            if s["n"]:
                print(f"- {name}: median {s['median']}, mean {s['mean']}, max {s['max']}, n={s['n']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
