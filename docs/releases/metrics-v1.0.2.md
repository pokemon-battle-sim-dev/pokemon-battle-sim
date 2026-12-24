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
