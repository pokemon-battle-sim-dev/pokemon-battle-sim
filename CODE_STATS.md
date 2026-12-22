# Code Metrics Report

**Project:** Pokemon Battle Simulator
**Latest Release Snapshot:** **v1.0.2** (2026-12-22) — automated via `scripts/code_metrics.py` (see [`docs/releases/metrics-v1.0.2.md`](./docs/releases/metrics-v1.0.2.md))
**Previous Baseline:** **v1.0** (2026-12-02) — SCC v4.1.0

## Release Growth Comparison

| Release | Files | Total Lines | Effective SLOC | App SLOC | Test SLOC | Notes |
|---|---:|---:|---:|---:|---:|---|
| **v1.0** (2026-12-02) | 184 | 33,665 | 25,991 | — | 8,814 | Initial Python + React v1.0 baseline (SCC) |
| **v1.0.1** (2026-12-20) | **357** | **72,618** | **61,566** | **39,274** | **13,509** | Dual-engine parity, PUCT MCTS+Switch, Trainer Hub, Squad Vault, Wizard, Release Factory |

> Every `v*` tag release automatically executes `scripts/code_metrics.py`, attaches `code-metrics-<tag>.md` / `.json` to the GitHub Release assets, and appends the live table to the release notes.

---

**Project:** Pokemon Battle Simulator
**Version:** v1.0
**Generated:** 2026-12-02
**Tool:** [SCC (Sloc Cloc and Code)](https://github.com/boyter/scc) v4.1.0
**Scope:** First-party source code only (third-party dependencies and binary assets excluded)

---

## 1. Summary

> These figures represent the code volume of **v1.0** of the project.

| Metric | Value |
|---|---|
| **Effective lines of code (LOC)** | **25,991** |
| Total lines (incl. blanks & comments) | 33,665 |
| Blank lines | 4,048 |
| Comment lines | 3,626 |
| Files analyzed | 184 |
| Cyclomatic complexity (total) | 3,971 |
| Comment density (comments / code) | ~14% |

---

## 2. Methodology & Exclusions

Counts were produced with SCC after excluding generated, vendored, and binary content:

- **Dependencies / builds:** `node_modules`, `frontend/dist`, `deploy/`, `.tools/`
- **Caches:** `__pycache__`, `.pytest_cache`, `.mypy_cache`
- **Binary assets:** `*.png`, `*.webp`, `*.jpg`, `*.map`, `*.pyc`, `*.tar`, `*.gz`
- **Workspace noise:** `logs/`, `screenshots/`, `.workbuddy/`
- **Documentation (audits):** `docs/` is excluded by `.gitignore` — see Section 6 for its standalone figures.

Only files tracked as project source are counted; the values below therefore reflect the code written for this project, not library or tool-generated code.

---

## 3. Language Breakdown

| Language | Files | Code (LOC) | Share |
|---|---:|---:|---:|
| Python | 110 | 18,959 | 72.9% |
| TypeScript (incl. TSX) | 38 | 3,370 | 13.0% |
| JSON | 15 | 1,065 | 4.1% |
| Markdown | 4 | 910 | 3.5% |
| JavaScript | 8 | 813 | 3.1% |
| CSS | 1 | 388 | 1.5% |
| HTML | 2 | 342 | 1.3% |
| Config (YAML / Dockerfile / txt) | 6 | 144 | 0.6% |
| **Total** | **184** | **25,991** | **100%** |

---

## 4. Module Breakdown

| Module | Path | Files | Code (LOC) | Share |
|---|---|---:|---:|---:|
| **Backend** | `src/`, `app.py`, `dev.py` | 47 | 10,086 | 38.8% |
| **Tests** | `tests/` | 61 | 8,814 | 33.9% |
| **Frontend** | `frontend/src/` | 38 | 3,744 | 14.4% |
| **Scripts & data** | `scripts/`, `move_categories/` | 17 | 1,416 | 5.4% |
| **Documentation** | root `*.md` | 4 | 910 | 3.5% |
| **Build scripts** | JS tooling | 8 | 813 | 3.1% |
| **Config & other** | `vite.config.ts`, YAML, Dockerfile, etc. | 9 | 208 | 0.8% |
| **Total** | | **184** | **25,991** | **100%** |

### Backend composition
- **Production code:** 10,086 LOC across 47 files (45 Python files: battle engine, damage/effects, session, API, terminal UI).
- **Test code:** 8,814 LOC across 61 files — a test-to-production ratio of roughly **0.87 : 1**, indicating a high level of automated test coverage.

---

## 5. Largest Files (by code lines)

| File | Language | Code (LOC) | Complexity |
|---|---|---:|---:|
| `src/battle.py` | Python | 2,634 | 830 |
| `src/ui/screens/init_screen.py` | Python | 1,268 | 361 |
| `tests/test_battle_mechanics.py` | Python | 1,130 | 77 |
| `tests/test_move_implementations.py` | Python | 804 | 37 |
| `src/ui/screens/battle_screen.py` | Python | 647 | 221 |
| `src/api.py` | Python | 568 | 172 |
| `frontend/src/components/team/PokemonBuilder.tsx` | TypeScript | 547 | 110 |
| `src/session/battle_session.py` | Python | 498 | 86 |
| `src/damage.py` | Python | 453 | 232 |
| `README.md` | Markdown | 429 | 0 |

---

## 6. Documentation (`.gitignore`d)

The `docs/` directory is excluded from the figures above. For completeness:

| Scope | Files | Code (LOC) |
|---|---:|---:|
| `docs/` (audit & design notes) | 9 | 1,148 |

**Total including docs:** 25,991 + 1,148 = **27,139 LOC / 193 files**.

---

## 7. Observations

- **Python dominates (72.9%)** — this is a backend-heavy project; the frontend is comparatively lightweight (~14%).
- **Test investment is strong** — test code (8,814 LOC) is nearly equal to backend production code (10,086 LOC).
- **Complexity is low relative to size** — ~0.15 complexity per LOC, suggesting readable, modular code.
- **Hotspot:** `src/battle.py` alone accounts for ~2,634 LOC and 830 complexity, and is the primary candidate for refactoring/monitoring.
- **COCOMO estimate (organic):** ~$826k, ~12.8 months, ~5.7 people. This is a mechanical line-count heuristic and should be treated as a rough reference only, not a real cost projection.

---

## 8. Reproducibility

```bash
# From the project root
scc --exclude-dir=node_modules,dist,__pycache__,.pytest_cache,.workbuddy,logs,screenshots,deploy,.tools \
    --exclude-ext=png,webp,jpg,jpeg,map,pyc,tar,gz .
```

> Note: `scc` is vendored locally at `.tools/scc.exe` (excluded from version control — see `.gitignore`).
