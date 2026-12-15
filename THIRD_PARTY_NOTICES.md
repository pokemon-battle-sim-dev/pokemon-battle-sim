# Third-Party Notices

This file lists third-party software, data, and reference material used by the
Pokémon Battle Simulator. The project itself is licensed under the
[Apache License 2.0](./LICENSE).

## Game data

- **[PokéAPI](https://github.com/PokeAPI/pokeapi)** — the RESTful Pokémon data
  source used for species, moves, abilities, and sprites. Distributed under the
  BSD-2-Clause license. The monolith build bundles a pinned snapshot of the
  PokéAPI database (see `deploy/monolith/pokemon_data.sha256`).
  - Docker images `postgres`, `redis`, and `pokeapi/pokeapi:master` are used by
    the containerised deployment and are subject to their respective upstream
    licenses.

## Reference material (not distributed as code)

The battle system was developed with reference to the mechanics of the following
projects. No code from these projects is included; they are cited for
attribution and are subject to their own licenses:

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** — MIT license.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** — MIT license.

## Type-coverage engine

`frontend/src/utils/typeCoverage.ts` is ported from the open-source reference
project [pokemonbuilder.app](https://github.com/ensinho/pokemonTeamBuilder)
(team by Ensinho). The upstream repository's current licensing terms must be
confirmed before redistribution; the original source and attribution are
preserved in the file header.

## Python dependencies

Declared in `requirements.txt`. Each package is distributed under its own
license (see the corresponding project page):

- streamlit, fastapi, uvicorn, pydantic, httpx, requests, python-dotenv,
  Pillow, pyarrow, pytest

## Frontend dependencies

Declared in `frontend/package.json`. Each package is distributed under its own
license (see the corresponding project page):

- React, react-dom, Vite, TypeScript, @dnd-kit/*, i18next, react-i18next,
  @fontsource-variable/fredoka, puppeteer-core (dev), @vitejs/plugin-react (dev)

## Fonts

- Fredoka (via `@fontsource-variable/fredoka`) — distributed under the SIL Open
  Font License.

---

The inclusion of a package in this file does not imply endorsement. Full license
texts are available in the respective upstream repositories.
