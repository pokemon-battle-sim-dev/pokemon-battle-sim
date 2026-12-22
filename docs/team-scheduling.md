# Team scheduling and QA lanes

Operational rules for AgentTeams delivery. They come from the 2026-12-22
scheduling audit (`team-scheduling-efficiency-audit-2026-12-22.md`): the bottleneck
was not CI but one serial visual-QA queue, eager QA task chains, stacked PRs and
post-merge reference cleanup done only by hand.

## P0 — QA lanes and gates

- **Two QA lanes.** Primary lane: `gameplay-tester`. Overflow lane: an idle
  `product-designer` or `perf-engineer` (both have QA history). Captain names the
  lane owner and a FIFO sequence in every QA task. Only one QA task exists per
  PR/head SHA; never assign the same PR to both lanes.
- **QA eligibility gate.** Create/claim a QA task only when the PR is:
  `mergeStateStatus=CLEAN`, all 8 checks SUCCESS, the recorded SHA is the current
  head (re-check via `gh pr view <N> --json headRefOid,mergeStateStatus`), base
  `main`, and ready for review (not draft). A QA task must contain the exact head
  SHA.
- **No pre-created QA queues.** Do not create QA tasks for future PRs. When a PR
  is ready and eligible, create one QA task then. A fix forces a new head: the old
  QA is stale — keep `needs-visual-qa` ON and create/reassign a fresh QA for the
  new SHA only. Do not cancel and recreate downstream chains.
- **Main-only PRs.** Every PR targets `main`. Never stack PRs on a feature
  branch. Wait for the upstream PR to merge, sync `main`, then branch and open a
  new PR from `origin/main`.

## auto-pr dedupe

`.github/workflows/auto-pr.yml` checks existing PRs for the branch before creating
one. If a PR with the same branch and same head SHA is already MERGED or CLOSED,
it does not create a duplicate; for a merged branch it tries to delete the stale
remote ref (best effort). A newer commit may open a new PR.

## auto-merge triggers

`.github/workflows/auto-merge.yml` triggers on:

- `workflow_run: completed` for **Docker build & CD verify** only (the last of the
  two CI workflows). The Python script then waits up to 5 minutes for any still
  pending/queued required checks of the same SHA, polling every 10 seconds, so a
  CI workflow finishing after Docker does not cause a missed merge.
- `pull_request: [labeled, unlabeled]` so adding/removing `needs-visual-qa`
  re-evaluates immediately.
- `workflow_dispatch` with optional `pr_number` and `dry_run`.

Required checks remain: Backend pytest, Frontend build, Build backend image,
Build frontend image, CD verify. Opt-out labels: `no-automerge`, `hold`, `wip`,
`needs-visual-qa`. Merge is squash with `--delete-branch --match-head-commit`.

## Cleanup — Definition of Done

After a PR merges (or a batch closes), run from the shared checkout:

```powershell
python scripts/cleanup_worktrees.py --repo . --dry-run
python scripts/cleanup_worktrees.py --repo . --include-detached
```

The script asks GitHub for the latest PR of each linked branch. It removes a
worktree only when it is clean AND its branch's latest PR is MERGED/CLOSED, then
deletes the branch. It protects `main`, `archive/*`, dirty worktrees, open-PR
worktrees and detached QA worktrees unless `--include-detached` is passed (only
when no QA is active). It finishes with `git worktree prune` and
`git remote prune origin`. Squash merges hide ancestry, so never use
`git branch --merged` as the signal.

Keep linked worktrees ≤ open PRs + 1. A detached `verify-*` directory is your
responsibility to remove when its QA finishes.

## Metrics

```powershell
python scripts/team_scheduling_metrics.py --repo owner/repo \
  --team-file ..\.agent-teams\<team>\team.json --since 2026-12-21T00:00:00Z
```

Prints merged PR lifetime (median/mean/max), duplicate PR groups, open PRs,
task status/cancellation rate/QA first-pass yield, and optional ledger timings.
`--json` emits machine-readable JSON.

Also maintain a lightweight JSONL ledger in the workspace root, one line per QA
dispatch. The only required source fields are those below; add `mergedAt` after
merge:

```json
{"pr":136,"headSha":"32cb33d","lane":"gameplay-tester","queuedAt":"2026-12-22T08:00:00Z","startedAt":"2026-12-22T08:05:00Z","labelRemovedAt":"2026-12-22T08:20:00Z","mergedAt":"2026-12-22T08:21:00Z"}
```

With `--ledger qa-ledger.jsonl` the script reports QA queue wait, QA dwell and
label-removed→merge time. Update the ledger when QA starts, label is removed and
the PR merges.

## Targets (baseline → goal)

| Metric | Baseline | Goal |
|---|---|---|
| QA hold (CI green → label removed), median / mean / max | 10.5 / 29.1 / 184.1 min | ≤ 8 / ≤ 15 / ≤ 45 min |
| QA-required PR lifetime, median | 102.6 min | ≤ 45 min |
| Cancelled task rate | 14.5% | ≤ 5% |
| Duplicate PRs | 2 pairs (#118, #137/#138) | 0 |
| Worktrees | 12 for 1 open PR | ≤ open PRs + 1 |

## Cost discipline

Keep Flash as the default worker and leader model; reserve Pro for architecture,
concurrency, core mechanics and high-risk review. The audit showed the real waste
was cancelled/failed QA tasks, repeated QA on rebased heads and leftover
worktrees — not model unit price. Do not cut tests or QA to save cost; cut queue
time, stale QA, duplicate PRs and optional context.
