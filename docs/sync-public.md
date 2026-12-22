# Public showcase sync (open-core)

The private repository (`pokemon-battle-sim-private`) is the source of truth. The public
repository (`pokemon-battle-sim`) is an **open-core showcase**: the Python/TypeScript battle
engine, FastAPI backend, CI/CD, K3s manifests and curated design slices, plus README screenshots
and public docs — but **never** the full product UI, MCTS tuning weights, private source,
secrets, or heavy data artifacts.

This document describes the whitelist-controlled sync that keeps the two repositories consistent.

## Whitelist

`.github/sync/whitelist.json` is the single source of truth. It has three lists:

- `include` — paths (globs) copied from private → public. Everything else is **ignored**.
- `exclude` — a safety net: if an `include` match also hits an `exclude`, the sync **refuses**
  that file and reports it (the sync never silently leaks).
- `publicOnly` — files that exist only in the public repo and are **never overwritten**
  (currently `OPEN_CORE.md`).

The include list covers: `README.md`, root legal/guide docs (`LICENSE`, `SECURITY.md`,
`THIRD_PARTY_NOTICES.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `CHANGELOG.md`,
`ARCHITECTURE.md`, `CODE_STATS.md`, `DEPLOYMENT.md`), the static `site/**`, `docs/assets/**`
(screenshots), `docs/api/**`, `docs/releases/**`, selected public design docs, and the
`pages.yml` workflow.

The exclude list covers everything that must stay private: environment files, `*.tar`,
`deploy/monolith/pokemon_data.sql.gz`, `logs/`, `screenshots/`, cache/tool directories,
`tools/rag/store/`, the entire `frontend/**` source, `move_categories/`, internal docs
(`docs/anythingllm-local.md`, `docs/phase*`, `docs/team-*`, `docs/design/`, `docs/aegis/`,
`docs/audit-*`), and the AnythingLLM / sync helper scripts.

> Before changing the whitelist, re-read the private-only list and confirm nothing in `include`
> pulls a private artifact. The exclude guard is the last line of defense, not a substitute for a
> correct `include` list.

## README Open-Core callout

The public `README.md` carries a one-line Open-Core callout (`> **Open-Core Showcase** …`) right
after the license badge. The sync script reads that callout from the **public** README and
re-inserts it into the private README before writing, so the private copy never leaks the callout
and the public copy always keeps it.

## Manual sync

From the private repository root:

```bash
node scripts/sync_public.mjs            # dry run — prints the planned ADD/MOD, writes nothing
node scripts/sync_public.mjs --apply    # write the whitelisted files into ../pokemon-battle-sim
```

The public repo is located automatically at the sibling directory `../pokemon-battle-sim`
(override with `--public <dir>`).

After applying, review the public working tree, commit, push, and let `pages.yml` rebuild the
GitHub Pages showcase:

```bash
cd ../pokemon-battle-sim
git status
git add -A
git commit -m "docs: sync open-core README and screenshots"
git push
```

## Automated sync (CI)

The `sync-public.yml` workflow (see `.github/workflows/`) runs the same script on a schedule and
on pushes to the private `main`, then pushes the whitelisted files to the public repository using
a dedicated fine-grained PAT stored in the secret `SYNC_PAT`. The public `pages.yml` workflow then
republishes the showcase automatically.

The PAT only needs **Contents: write** on the public repository. Keep it scoped, short-lived, and
out of any local file — it lives only in the private repository's Actions secrets.

## Security invariants

- `frontend/**`, secrets, `*.tar`, `*.sql.gz`, `logs/`, `.tools/`, `.workbuddy/`, and the RAG
  store are excluded and guarded.
- The sync copies **whitelisted files only**; it never deletes public files.
- `OPEN_CORE.md` is public-only and never overwritten.
