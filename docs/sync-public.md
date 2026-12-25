# Public showcase sync (open-core)

The private repository (`pokemon-battle-sim-private`) is the source of truth. The public
repository (`pokemon-battle-sim`) is an **open-core showcase**: the Python/TypeScript battle
engine, FastAPI backend, CI/CD, K3s manifests and curated design slices, plus README screenshots
and public docs — but **never** the full product UI, MCTS tuning weights, private source,
secrets, or heavy data artifacts.

This document describes the whitelist-controlled sync that keeps the public and private
repositories consistent, plus the separate organisation-profile facade and its cache-bust step.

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

## Showcase facade validation

`scripts/showcase_facades.py` is the executable manifest of the ten showcase PNGs (including
`screenshot-battle-mobile.png` at 780×1688 and `screenshot-battle-mobile-landscape.png` at
1688×780). It checks:

- every manifest PNG exists, is a valid PNG, and has the expected dimensions;
- `README.md` references all ten local `docs/assets/*.png` images with non-empty alt text;
- `site/index.html` references all ten `./assets/*.png` images with non-empty alt text and
  numeric intrinsic width/height attributes (the site CSS keeps `height:auto` so they stay
  responsive);
- an optional public checkout (README + site + assets) and organisation profile were synced
  and cache-busted.

```bash
python scripts/showcase_facades.py --public ../pokemon-battle-sim --org ../.github
```

`python scripts/refresh_generated_docs.py --tag <tag> --check` runs the private facade check
before comparing generated metrics; a missing screenshot, stale reference or stale `?v=` value
fails with the exact path and expected value. The private refresh flow treats `site/` and the
showcase tooling/tests as docs-only paths, so facade edits do not make the recorded metrics
baseline look stale.

## Organisation profile (`profile/README.md`)

The organisation repository `pokemon-battle-sim-dev/.github` is not covered by
`sync_public.mjs`. Its profile README embeds the same ten images from
`https://raw.githubusercontent.com/pokemon-battle-sim-dev/pokemon-battle-sim/main/docs/assets/`.
The dedicated updater `scripts/update_org_profile.py` validates that every manifest image
(desktop, retained portrait, and new landscape) is present, then rewrites every showcase raw URL
with a content-derived cache-bust:

```bash
python scripts/update_org_profile.py --org ../.github --check   # report stale/missing images
python scripts/update_org_profile.py --org ../.github --apply   # update profile/README.md only
python scripts/showcase_facades.py --org ../.github             # offline post-check
```

The token is `s` plus the first 12 hex characters of SHA-256 over each manifest image's name, a
NUL byte, and its PNG bytes (in manifest order). Regenerating any showcase PNG therefore changes
the token; re-running on unchanged bytes is a no-op. `--apply` refuses to write when a manifest
image is missing from the profile or an unknown showcase raw URL is present. Default dry-run
reports whether an update would be made. All GitHub updates go through a PR; never push `main`
directly.

## Manual sync

From the private repository root:

```bash
node scripts/sync_public.mjs            # dry run — prints the planned ADD/MOD, writes nothing
node scripts/sync_public.mjs --apply    # write the whitelisted files into ../pokemon-battle-sim
```

The public repo is located automatically at the sibling directory `../pokemon-battle-sim`
(override with `--public <dir>`).

After applying, review the public working tree, commit on a feature branch, and open a PR; never
push `main` directly (and let `pages.yml` rebuild the GitHub Pages showcase after merge):

```bash
cd ../pokemon-battle-sim
git status
git switch -c sync/showcase
git add -A
git commit -m "docs: sync open-core README and screenshots"
git push -u origin sync/showcase
gh pr create --base main --head sync/showcase \
  --title "chore: sync open-core showcase (docs + screenshots)" \
  --body "Whitelist sync from pokemon-battle-sim-private."
```

`OPEN_CORE.md` is public-only, so the sync never updates its prose. When the showcase inventory
or orientations change, update that file in the same public PR (it intentionally describes the
full refreshed screenshot set instead of a fixed count).

## One-command refresh (local)

From the private repository root, the pre-release flow refreshes all facade surfaces:

```powershell
powershell -File scripts/update_docs.ps1 -Version v1.0.2
```

The script builds the frontend, captures desktop + mobile portrait and landscape screenshots
(`docs/assets/`), regenerates metrics/CODE_STATS/ARCHITECTURE, runs the private facade
`--check`, then opens PRs for: (5) the private docs refresh, (6) the whitelist-synced public
showcase on the dedicated `sync/showcase` branch, and (7) the organisation profile on
`docs/showcase-refresh-<version>` after running `update_org_profile.py --apply` in a clean
temporary worktree. Public and org PRs use `origin/main` as their base; `main` is never pushed.

Use `-NoPush` to regenerate and validate locally plus dry-run the public/org checks without
committing. Use `-SkipCapture` (typically with `-NoPush`) to reuse already-regenerated
`docs/assets/` when only validating facade/tooling changes. `-SkipPublicRepo` and
`-SkipOrgProfile` opt out of the corresponding neighbour PR explicitly. The script requires
sibling checkouts `../pokemon-battle-sim` and `../.github` (or `-PublicRepoPath` /
`-OrgRepoPath`) with push access and an authenticated `gh` CLI.

## Automated sync (CI)

The `sync-public.yml` workflow (see `.github/workflows/`) runs the same script on a schedule and
on pushes to the private `main`, then pushes the whitelisted files to the public repository using
a dedicated fine-grained PAT stored in the secret `PUBLIC_REPO_PAT`. It pushes to `sync/showcase`
and opens a ready PR (the public `main` is ruleset-protected). The public `pages.yml` workflow
then republishes the showcase automatically.

The PAT needs **Contents: write** and **Pull requests: write** on the public repository. Keep it
scoped, short-lived, and out of any local file — it lives only in the private repository's
Actions secrets. The organisation `.github` profile is deliberately not part of this CI workflow:
`update_org_profile.py` produces a deterministic update, and its PR is opened by
`update_docs.ps1` with a checkout that has write access to that repository (or manually via the
commands above). If a future PAT is granted write access to `.github`, the same script can be
added as a separate PR-based workflow step without changing the cache-bust logic.

## Security invariants

- `frontend/**`, secrets, `*.tar`, `*.sql.gz`, `logs/`, `.tools/`, `.workbuddy/`, and the RAG
  store are excluded and guarded.
- The sync copies **whitelisted files only**; it never deletes public files.
- `OPEN_CORE.md` is public-only and never overwritten.
