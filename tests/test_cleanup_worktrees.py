from scripts.cleanup_worktrees import can_remove_for_pr, latest_pr, parse_repo_slug, parse_worktrees


PORCELAIN = """worktree D:/repo
HEAD aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
branch refs/heads/main

worktree D:/repo-wt-feat
HEAD bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
branch refs/heads/feat/demo

worktree D:/repo-verify-1
HEAD cccccccccccccccccccccccccccccccccccccccc
detached
"""


def test_parse_worktrees_handles_branch_and_detached():
    entries = parse_worktrees(PORCELAIN)
    assert [e["path"] for e in entries] == ["D:/repo", "D:/repo-wt-feat", "D:/repo-verify-1"]
    assert entries[0]["branch"] == "main"
    assert entries[1]["branch"] == "feat/demo"
    assert entries[2]["branch"] is None
    assert entries[2]["detached"] is True


def test_latest_pr_picks_highest_number():
    prs = [{"number": 12, "state": "CLOSED"}, {"number": 14, "state": "MERGED"}]
    assert latest_pr(prs)["number"] == 14
    assert latest_pr([]) is None


def test_can_remove_for_pr_only_for_terminal_pr_states():
    assert can_remove_for_pr({"number": 1, "state": "MERGED"}) is True
    assert can_remove_for_pr({"number": 1, "state": "CLOSED"}) is True
    assert can_remove_for_pr({"number": 1, "state": "OPEN"}) is False
    assert can_remove_for_pr(None) is False
    assert can_remove_for_pr(None, include_no_pr=True) is True


def test_parse_repo_slug_https_and_ssh():
    assert parse_repo_slug("https://github.com/owner/repo.git") == "owner/repo"
    assert parse_repo_slug("git@github.com:owner/repo.git") == "owner/repo"
