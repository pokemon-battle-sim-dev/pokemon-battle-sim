# Open-Core Structure & Licensing

This repository (`pokemon-battle-sim`) is the **public Open-Core portfolio showcase** for **Pokémon Battle Simulator**, licensed under the **[PolyForm Noncommercial License 1.0.0](./LICENSE)** (`Required Notice: Copyright (c) 2026 Yichen Wu`).

Historical releases up to and including **`v1.0.2`** were published under the Apache License 2.0 (which remains irrevocable for those historical tags and the published `v1.0.2` Docker monolith release).

## What is Public Here (Engineering Showcase)

- **Architecture & Documentation**: [ARCHITECTURE.md](./ARCHITECTURE.md), [API Contract](./docs/api/API_CONTRACT.md), [Public Deployment & Open-Core Plan](./docs/public-deployment-plan.md), and all 9 refreshed UI screenshots (`docs/assets/`).
- **Python Battle Engine & FastAPI Backend**: complete decoupled rule engine (`src/`), session lifecycle (`src/session/`), FastAPI contract layer (`src/server/`), SQLite + JWT accounts, PvP & Tower persistence, and `pytest` suites (`tests/`).
- **Curated Frontend Engineering Slices** (`frontend/src/`):
  - `battle/engine/` — pure TypeScript deterministic battle engine, `parity_vectors.json`, and **290 Vitest engine/parity tests**.
  - `components/battle/BattleArenaShell.tsx` — unified zero-scroll responsive arena architecture (Desktop + Mobile).
  - `hooks/useBattlePlayback.ts` — deterministic `BattleEvent` stream playback controller.
  - `index.css` & `styles/arena-v2.css` — Neon Sticker design tokens, zero-scroll arena grid, and Pokéball party indicator styling.
  - `types.ts` & `api/client.ts` — strict TypeScript transport contract mirroring FastAPI `/openapi.json`.
- **Deployment & DevOps**: `deploy/nginx.conf`, `deploy/monolith/`, `deploy/k8s/` (Kustomize + Helm Chart), `docker-compose.yml`, and GitHub Actions CI/CD workflows (`.github/workflows/`).
- **Live Showcase Site**: [GitHub Pages Showcase](https://pokemon-battle-sim-dev.github.io/pokemon-battle-sim/) (`site/`).

## What Lives in the Private Repository (`pokemon-battle-sim-private`)

To prevent low-effort commercial cloning while keeping core engineering work verifiable for recruiters and interviewers, the following live in the private repository:

- Full product UI page compositions (`frontend/src/pages/`, business `components/`, `tower/`, `pokepuzzle/`, `quiz/`, `content/`).
- Proprietary **MCTS search implementation & tuning weights** (`mcts.ts`, `mctsTuning.test.ts`).
- Full-app Playwright E2E specs (`frontend/e2e/`).
- Production K3s secrets, domain overlays, and private release management.

> **Recruiters / Interviewers**: Need to try the full product? Download the turnkey single-image release at **[Release v1.0.2](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0.2)** or browse the [GitHub Pages Showcase](https://pokemon-battle-sim-dev.github.io/pokemon-battle-sim/). Code walkthroughs of the private modules are available live during technical interviews.
