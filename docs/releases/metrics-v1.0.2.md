## Code Metrics Report (v1.0.2)

- **Generated (UTC)**: `2026-12-25T13:07:26Z`
- **Source commit**: `f0e3cd4ec0e241312a2b0a8edd6b582db86128be` (committed 2026-12-25)
- **Total Files**: **659** | **Total Lines**: **174,841** | **Effective Code Lines (SLOC)**: **148,745** (85.1%)
- **Application Code SLOC**: **101,648** (375 files) | **Test Code SLOC**: **34,047** (195 files) | **Docs & Config**: **13,050** (89 files)
- **Method**: counts cover Git-tracked text/code files in the recorded source-commit tree, read from committed Git blobs (never the working tree). Each line is blank, comment-only, or code: full-line and block-comment lines are comments; Python triple-quoted blocks opening a stripped line with either `'''` or `"""` (module/class/function docstrings and similar multiline strings) count as comments through their matching closing delimiter. Blank lines inside blocks remain blank, and inline trailing comments or strings after code count as code. Effective SLOC = total - blank - comment. Application and test SLOC include code languages only; docs/config (Markdown, JSON, YAML) are included in the grand total and reported separately.
- **Exclusions**: generated/vendored/build and local-state directories (`.git`, `node_modules`, `dist`, `build`, `coverage`, `screenshots`, `audit_shots`, `logs`, caches and virtualenvs); embedded data under `frontend/public/pokemon_*`, `frontend/public/data/` and `docs/assets/`; `frontend/package-lock.json`; monolith data archives. Untracked files, ignored directories and binary files without a counted language are never scanned.
- **Test classification**: files under a `tests/` directory, `test_*` files, and `*.test.ts` / `*.test.tsx` count as test code.

| Language | Files | Total Lines | Effective SLOC | Comments | Blank |
|---|---:|---:|---:|---:|---:|
| TypeScript | 178 | 39,511 | 34,663 | 1,831 | 3,017 |
| TSX / React | 146 | 36,958 | 34,294 | 603 | 2,061 |
| Python | 172 | 44,736 | 33,623 | 4,679 | 6,434 |
| CSS | 42 | 32,464 | 27,600 | 714 | 4,150 |
| JSON | 26 | 6,954 | 6,954 | 0 | 0 |
| JavaScript | 22 | 5,288 | 4,436 | 447 | 405 |
| Markdown | 36 | 5,439 | 4,240 | 0 | 1,199 |
| YAML | 27 | 2,180 | 1,856 | 148 | 176 |
| HTML | 3 | 612 | 569 | 0 | 43 |
| PowerShell | 5 | 536 | 392 | 78 | 66 |
| Shell | 2 | 163 | 118 | 18 | 27 |
| **Total** | **659** | **174,841** | **148,745** | **8,518** | **17,578** |
