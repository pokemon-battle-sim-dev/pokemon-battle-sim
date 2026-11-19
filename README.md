# Pokémon Battle Simulator (Project ?)

## Project Team Info
- **Member(s):** Yichen Wu  
- **Project Number:** 2  
- **Repo URL:** None (add your repository link here once created)

---

## Description
This project is a single-player Pokémon Battle Simulator built with Python and Streamlit.  
The player composes a Pokémon by choosing its species, ability, characteristic, and up to four moves, then battles a randomly generated opponent Pokémon.

On the first visit, Pokémon and move data for the first 151 species is loaded concurrently from the local PokéAPI and cached on disk and in memory. The start screen includes a searchable Pokédex with local images, base stats, abilities, types, type matchups, and the full learnable-move list with power, accuracy, PP, and effect metadata. Battles reuse the cached snapshot instead of fetching Pokémon and move details again. The fetch pool defaults to 24 workers and can be adjusted with `POKEAPI_FETCH_WORKERS` (1–32).

The app includes an initialization screen, battle screen, and final result screen with a replay option. It also includes bonus mechanics such as status effects and stat stage changes.

---

## Features
- Pokémon and move data loaded from the configured **PokéAPI** on first visit
- Searchable first-generation Pokédex with locally cached images and battle data
- Persistent cache for Pokémon profiles and all referenced move metadata
- Pokémon builder with guided recommendations, advanced manual selection, and one-click random builds
- Pokémon creation/init flow:
  - choose species
  - random IV-like stat variation
  - nature-like stat preference
- Turn-based combat:
  - player selects a move each turn
  - opponent selects random move
  - speed-based turn order
- Damage system:
  - physical/special/status move handling
  - STAB (Same-Type Attack Bonus)
  - type effectiveness chart
  - critical hits and random damage factor
  - accuracy checks/misses
- Bonus status mechanics:
  - burn, poison, paralysis, sleep, freeze
  - end-of-turn residual damage (burn/poison)
  - paralysis speed penalty and action skip chance
- Simple battle log and turn summary
- End screen with winner + play again

- v2 bonus:
  - PP tracking and depletion
  - Auto-Struggle when all moves have 0 PP
  - Ability interactions (Levitate immunity; Blaze/Torrent/Overgrow/Swarm low-HP boost)
  - Move detail panel showing exact move metadata and effect text from PokéAPI

- v3 bonus: Pokémon sprite images rendered from PokéAPI official artwork/front_default on battle and result screens
---

## Battle System References

The battle system of this project is developed with reference to the mechanics and battle simulation behavior of the following open-source projects maintained by the Smogon community:

- **[Pokémon Showdown](https://github.com/smogon/pokemon-showdown)** – Used as the primary reference for Pokémon battle mechanics, including turn resolution, move execution, abilities, status conditions, stat changes, and battle state transitions.
- **[Pokémon Damage Calculator](https://github.com/smogon/damage-calc)** – Used as a reference for Pokémon damage formulas, damage calculations, and generation-specific battle mechanics.
- **[Smogon](https://github.com/smogon)** – Provides competitive Pokémon resources and open-source projects that help inform the design and implementation of the battle system.

This project implements its own battle system for a single-player Pokémon Battle Simulator. These projects serve as references for understanding and reproducing Pokémon battle mechanics; this project is not affiliated with or endorsed by Smogon or Pokémon Showdown.

## SetUp

### 1) Clone/download project
Place files in a folder, e.g. `pokemon-battle-sim/`.

### 2) Create and activate environment (recommended)
```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate

## How to Play

```bash
cd pokemon-battle-sim
streamlit run app.py
```

## test website
http://localhost/api/v2/
http:localhost/api/v2/pokemon/bulbasaur/

## How to build PokeAPI
```bash
git clone https://github.com/PokeAPI/pokeapi.git
cd pokeapi
docker compose down -v
docker compose up -d --build
docker compose -f docker-compose.yml -f docker-compose-dev.yml up -d
docker compose exec -T app python manage.py migrate
docker compose exec -T app python manage.py shell --settings=config.docker_compose --command "from data.v2.build import build_all; print('IMPORT_OK'); build_all(); print('BUILD_ALL_DONE')"
```

## test files
```
python -m pytest -v tests/test_battle_mechanics.py
cmd /c "set RUN_LOCAL_POKEAPI_TESTS=1&& python -m pytest -v -s tests\test_live_pokeapi_all_moves.py"
cmd /c "set RUN_LOCAL_POKEAPI_TESTS=1&& python -m pytest -q -s tests\test_live_pokeapi_all_moves.py"
```