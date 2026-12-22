# Third-Party Notices

This file lists third-party software, data, and reference material used by the
Pokémon Battle Simulator. Releases up to and including `v1.0.2` were licensed
under Apache License 2.0; subsequent commits and releases are licensed under the
[PolyForm Noncommercial License 1.0.0](./LICENSE) (`Required Notice: Copyright (c) 2026 Yichen Wu`).

## Game data

- **[PokéAPI](https://github.com/PokeAPI/pokeapi)** — the RESTful Pokémon data
  source used for species, moves, abilities, and sprites. Distributed under the
  BSD-2-Clause license. The monolith build bundles a pinned snapshot of the
  PokéAPI database (see `deploy/monolith/pokemon_data.sha256`).
  - Docker images `postgres`, `redis`, and `pokeapi/pokeapi:master` are used by
    the containerised deployment and are subject to their respective upstream
    licenses.

## Pokémon sprites

The battle arena renders Generation-5 pixel sprites (96×96 front/back) from the
official **[PokeAPI/sprites](https://github.com/PokeAPI/sprites)** repository,
fetched and stored locally under `src/assets/pokemon_sprites/`. These are the
same sprites used by community tools such as
[pokemonbuilder.app](https://pokemonbuilder.app).

Pokémon sprites, artwork, and all related names and trademarks are the property
of **Nintendo, Game Freak, and The Pokémon Company**. They are used here solely
for the non-commercial, fan-made purpose of illustrating battle gameplay and are
**not** licensed under this project's software license.

## Reference material (not distributed as code)

The battle system was developed with reference to the mechanics of the following
projects. No code from these projects is included; they are cited for
attribution and are subject to their own licenses:

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** — MIT license.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** — MIT license.

## Type-coverage engine

`frontend/src/utils/typeCoverage.ts` implements team type-coverage scoring
(offensive coverage, shared weaknesses, and defensive resistances combined into
a 0–100 score with a grade, coverage grid, and species recommendations). The
scoring behaviour — the formula, weights, and threat-priority ordering — was
derived from the approach of
[pokemonbuilder.app](https://github.com/ensinho/pokemonTeamBuilder) (team by
Ensinho) so that results are comparable, but the code is an original,
independently written implementation; no source from that project is
distributed.

## Python dependencies

Declared in `requirements.txt`. Each package is distributed under its own
license (see the corresponding project page):

- streamlit, fastapi, uvicorn, pydantic, httpx, requests, python-dotenv,
  Pillow, pyarrow, pytest

## Frontend dependencies

Declared in `frontend/package.json`. Each package is distributed under its own
license (see the corresponding project page):

- React, react-dom, Vite, TypeScript, @dnd-kit/*, i18next, react-i18next,
  @fontsource-variable/fredoka, puppeteer-core (dev), @vitejs/plugin-react (dev),
  vitest (dev)

## Fonts

- Fredoka (via `@fontsource-variable/fredoka`) — distributed under the SIL Open
  Font License.

---

The inclusion of a package in this file does not imply endorsement. Full license
texts are available in the respective upstream repositories.
