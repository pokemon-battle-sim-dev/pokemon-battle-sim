# Code Metrics Report

> **Current snapshot:** **v1.0.2** — automated via `scripts/code_metrics.py` and `scripts/refresh_generated_docs.py`; full definitions and exclusions are in [`docs/releases/metrics-v1.0.2.md`](./docs/releases/metrics-v1.0.2.md).
>
> **Historical baselines:** the v1.0 and v1.0.1 rows below are retained for growth comparison and are **not current totals**. The original SCC v1.0 report is preserved in [`docs/releases/legacy-code-stats-v1.0.md`](./docs/releases/legacy-code-stats-v1.0.md); v1.0.1 has its own [`metrics-v1.0.1.md`](./docs/releases/metrics-v1.0.1.md).

## Release Growth Comparison

| Release | Files | Total Lines | Effective SLOC | App SLOC | Test SLOC | Notes |
|---|---:|---:|---:|---:|---:|---|
| **v1.0** (2026-12-02) | 184 | 33,665 | 25,991 | — | 8,814 | Initial Python + React v1.0 baseline (SCC) |
| **v1.0.1** (2026-12-20) | **357** | **72,618** | **61,566** | **39,274** | **13,509** | Dual-engine parity, PUCT MCTS+Switch, Trainer Hub, Squad Vault, Wizard, Release Factory |
| **v1.0.2** (2026-12-24) | **653** | **172,869** | **147,179** | **100,441** | **33,805** | Automated refresh from final main tree (`9cf621a`) |

> The historical SCC v1.0 baseline measured only first-party code (it excluded docs and used SCC's complexity definitions). Rows from v1.0.1 onward use the tracked-file effective-SLOC reporter, so compare totals within that methodology. Every `v*` tag release runs the reporter for its GitHub Release assets; `scripts/refresh_generated_docs.py --tag <tag> --check` catches stale docs.

## Current Snapshot

## Code Metrics Report (v1.0.2)

- **Generated (UTC)**: `2026-12-24T23:05:34Z`
- **Source commit**: `9cf621a2d58c45fc3a8938b4183048cf056e5f21` (committed 2026-12-24)
- **Total Files**: **653** | **Total Lines**: **172,869** | **Effective Code Lines (SLOC)**: **147,179** (85.1%)
- **Application Code SLOC**: **100,441** (372 files) | **Test Code SLOC**: **33,805** (193 files) | **Docs & Config**: **12,933** (88 files)
- **Method**: counts cover Git-tracked text/code files in the recorded source-commit tree, read from committed Git blobs (never the working tree). Each line is blank, comment-only, or code: full-line and block-comment lines are comments; Python triple-quoted blocks opening a stripped line with either `'''` or `"""` (module/class/function docstrings and similar multiline strings) count as comments through their matching closing delimiter. Blank lines inside blocks remain blank, and inline trailing comments or strings after code count as code. Effective SLOC = total - blank - comment. Application and test SLOC include code languages only; docs/config (Markdown, JSON, YAML) are included in the grand total and reported separately.
- **Exclusions**: generated/vendored/build and local-state directories (`.git`, `node_modules`, `dist`, `build`, `coverage`, `screenshots`, `audit_shots`, `logs`, caches and virtualenvs); embedded data under `frontend/public/pokemon_*`, `frontend/public/data/` and `docs/assets/`; `frontend/package-lock.json`; monolith data archives. Untracked files, ignored directories and binary files without a counted language are never scanned.
- **Test classification**: files under a `tests/` directory, `test_*` files, and `*.test.ts` / `*.test.tsx` count as test code.

| Language | Files | Total Lines | Effective SLOC | Comments | Blank |
|---|---:|---:|---:|---:|---:|
| TypeScript | 178 | 39,511 | 34,663 | 1,831 | 3,017 |
| TSX / React | 146 | 36,958 | 34,294 | 603 | 2,061 |
| Python | 168 | 43,723 | 32,842 | 4,610 | 6,271 |
| CSS | 42 | 32,455 | 27,593 | 714 | 4,148 |
| JSON | 26 | 6,953 | 6,953 | 0 | 0 |
| Markdown | 35 | 5,304 | 4,124 | 0 | 1,180 |
| JavaScript | 21 | 4,659 | 3,924 | 377 | 358 |
| YAML | 27 | 2,180 | 1,856 | 148 | 176 |
| HTML | 3 | 607 | 565 | 0 | 42 |
| PowerShell | 5 | 356 | 247 | 55 | 54 |
| Shell | 2 | 163 | 118 | 18 | 27 |
| **Total** | **653** | **172,869** | **147,179** | **8,356** | **17,334** |
