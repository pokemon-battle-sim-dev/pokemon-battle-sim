#!/usr/bin/env python3
"""Remove clean linked worktrees whose branch PR is merged/closed.

Squash merges hide ancestry, so `git branch --merged` is not a safe signal.
This helper asks GitHub for the latest PR of each linked worktree's branch and
only removes a clean worktree when that PR is MERGED or CLOSED. It never touches
the main worktree, `main`, `archive/*`, dirty worktrees, open-PR worktrees, or
(by default) detached QA worktrees.

Usage:
    python scripts/cleanup_worktrees.py --repo . --dry-run
    python scripts/cleanup_worktrees.py --repo . --include-detached
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

PROTECTED_BRANCHES = {"main"}


def parse_repo_slug(url: str) -> str:
    """Return owner/repo from an https or ssh GitHub remote URL."""
    cleaned = url.strip().rstrip("/")
    if cleaned.endswith(".git"):
        cleaned = cleaned[:-4]
    if "github.com:" in cleaned:
        cleaned = cleaned.split("github.com:", 1)[1]
    elif "github.com/" in cleaned:
        cleaned = cleaned.split("github.com/", 1)[1]
    parts = [part for part in cleaned.split("/") if part]
    if len(parts) < 2:
        raise ValueError(f"cannot parse GitHub repo from remote URL: {url!r}")
    return f"{parts[-2]}/{parts[-1]}"


def parse_worktrees(porcelain: str) -> list[dict]:
    """Parse `git worktree list --porcelain` into one dict per worktree."""
    entries: list[dict] = []
    current: dict = {}
    for raw_line in porcelain.splitlines():
        line = raw_line.strip()
        if not line:
            if current:
                entries.append(current)
                current = {}
            continue
        if line.startswith("worktree "):
            current["path"] = line[len("worktree ") :]
        elif line.startswith("HEAD "):
            current["head"] = line[len("HEAD ") :]
        elif line.startswith("branch "):
            ref = line[len("branch ") :]
            current["branch"] = ref[len("refs/heads/") :] if ref.startswith("refs/heads/") else ref
        elif line == "detached":
            current["detached"] = True
        elif line == "bare":
            current["bare"] = True
    if current:
        if "branch" not in current:
            current["branch"] = None
        entries.append(current)
    for entry in entries:
        entry.setdefault("branch", None)
    return entries


def latest_pr(prs: list[dict]) -> dict | None:
    """GitHub returns PRs newest first; pick the highest number to be explicit."""
    if not prs:
        return None
    return max(prs, key=lambda p: int(p.get("number", 0)))


def can_remove_for_pr(pr: dict | None, include_no_pr: bool = False) -> bool:
    if pr is None:
        return include_no_pr
    return str(pr.get("state", "")).upper() in {"MERGED", "CLOSED"}


def run(cmd: list[str], cwd: str | None = None, check: bool = True) -> subprocess.CompletedProcess:
    result = subprocess.run(
        cmd, cwd=cwd, text=True, encoding="utf-8", errors="replace", capture_output=True
    )
    if check and result.returncode != 0:
        raise RuntimeError(
            f"command failed ({result.returncode}): {' '.join(cmd)}\n"
            f"{result.stdout}\n{result.stderr}"
        )
    return result


def worktree_branch_state(repo_slug: str, branch: str) -> dict | None:
    result = run(
        [
            "gh", "pr", "list", "--repo", repo_slug, "--head", branch, "--state", "all",
            "--limit", "50", "--json", "number,state,mergedAt,closedAt",
        ],
        check=False,
    )
    if result.returncode != 0:
        raise RuntimeError(f"gh pr list failed for {branch}: {result.stderr.strip()}")
    return latest_pr(json.loads(result.stdout or "[]"))


def remove_worktree(repo: Path, entry: dict) -> tuple[bool, str]:
    path = entry["path"]
    result = run(["git", "-C", str(repo), "worktree", "remove", path], check=False)
    if result.returncode != 0:
        return False, (result.stderr or result.stdout).strip()
    return True, ""


def cleanup(
    repo: Path,
    remote: str = "origin",
    dry_run: bool = False,
    include_detached: bool = False,
    include_no_pr: bool = False,
) -> dict:
    repo = repo.resolve()
    slug = parse_repo_slug(run(["git", "-C", str(repo), "remote", "get-url", remote]).stdout)
    porcelain = run(["git", "-C", str(repo), "worktree", "list", "--porcelain"]).stdout
    entries = parse_worktrees(porcelain)
    report: dict = {"removed": [], "kept": [], "failed": []}

    if not dry_run:
        run(["git", "-C", str(repo), "fetch", remote, "--prune"], check=False)

    for entry in entries:
        path = Path(entry["path"]).resolve()
        if path == repo or entry.get("bare"):
            report["kept"].append((str(path), "main/bare worktree"))
            continue
        if not path.exists():
            report["kept"].append((str(path), "directory missing"))
            continue
        status = run(["git", "-C", str(path), "status", "--porcelain"], check=False)
        if status.returncode != 0:
            report["failed"].append((str(path), status.stderr.strip() or "git status failed"))
            continue
        if status.stdout.strip():
            report["kept"].append((str(path), "dirty working tree"))
            continue

        branch = entry.get("branch")
        if not branch:
            reason = "detached worktree"
            if not include_detached:
                report["kept"].append((str(path), reason))
                continue
        elif branch in PROTECTED_BRANCHES or branch.startswith("archive/"):
            report["kept"].append((str(path), f"protected branch {branch}"))
            continue
        else:
            pr = worktree_branch_state(slug, branch)
            if not can_remove_for_pr(pr, include_no_pr):
                reason = "no PR" if pr is None else f"PR #{(pr or {}).get('number')} is {(pr or {}).get('state')}"
                report["kept"].append((str(path), f"{branch}: {reason}"))
                continue

        action = f"remove worktree {path}" + (f" + branch {branch}" if branch else "")
        if dry_run:
            print(f"[dry-run] would {action}")
            report["removed"].append((str(path), branch or "detached"))
            continue
        ok, err = remove_worktree(repo, entry)
        if not ok:
            print(f"FAILED {action}: {err}")
            report["failed"].append((str(path), err))
            continue
        if branch:
            branch_del = run(["git", "-C", str(repo), "branch", "-D", branch], check=False)
            if branch_del.returncode != 0:
                print(f"WARN branch delete failed for {branch}: {branch_del.stderr.strip()}")
        print(f"removed {path}" + (f" + branch {branch}" if branch else ""))
        report["removed"].append((str(path), branch or "detached"))

    if not dry_run:
        run(["git", "-C", str(repo), "worktree", "prune"], check=False)
        run(["git", "-C", str(repo), "remote", "prune", remote], check=False)

    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=".", help="Git repository working tree (shared checkout)")
    parser.add_argument("--remote", default="origin")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--include-detached", action="store_true", help="Also remove clean detached worktrees (e.g. finished verify-* dirs). Only run when no QA is active.")
    parser.add_argument("--include-no-pr", action="store_true", help="Remove clean branches whose latest PR is not found.")
    args = parser.parse_args(argv)

    repo = Path(args.repo)
    if not (repo / ".git").exists() and not (repo / ".git").is_file():
        print(f"Not a git worktree: {repo}", file=sys.stderr)
        return 2
    try:
        report = cleanup(repo, args.remote, args.dry_run, args.include_detached, args.include_no_pr)
    except RuntimeError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print("\nKept:")
    for path, why in report["kept"]:
        print(f"  KEEP {path} — {why}")
    print(f"\nSummary: removed={len(report['removed'])} kept={len(report['kept'])} failed={len(report['failed'])}")
    if report["failed"]:
        for path, err in report["failed"]:
            print(f"  FAILED {path}: {err}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
