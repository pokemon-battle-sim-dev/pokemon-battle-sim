# Pokémon Battle Simulator (Project ?)

## Project Team Info
- **Member(s):** Yichen Wu  
- **Project Number:** 2  
- **Repo URL:** None (add your repository link here once created)

---

## Description
This project is a single-player Pokémon Battle Simulator built with Python and Streamlit.  
The player creates a Pokémon by choosing a species and basic build preferences, then battles a randomly generated opponent Pokémon.

All core Pokémon data is fetched live from the PokéAPI, including species data, stats, abilities, move lists, move power/accuracy/type/category, and additional move metadata. The game uses this data to drive a turn-based battle loop where both combatants choose and execute moves each turn.

The app includes an initialization screen, battle screen, and final result screen with a replay option. It also includes bonus mechanics such as status effects and stat stage changes.

---

## Features
- Live Pokémon and move data from **PokéAPI**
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