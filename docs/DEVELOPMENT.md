# Development Guide

This document is for contributors who want to run and modify the Pokémon Battle
Simulator locally. It covers environment setup, the dev launcher, running the
frontend and backend separately, testing, and common problems.

For a high-level view of how the pieces fit together, see
[`ARCHITECTURE.md`](ARCHITECTURE.md).

---

## 1. Prerequisites

- **Python 3.12** (the `pokemon-battle` conda environment targets 3.12)
- **conda** (recommended) or **venv**
- **Node.js + npm** (for the React frontend)
- **Docker + Docker Compose** (for the local PokéAPI data service)

---

## 2. Python environment

### Option A — conda (recommended)

```bash
conda env create -f environment.yml
conda activate pokemon-battle
```

### Option B — venv

```bash
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS / Linux:
source .venv/bin/activate
pip install -r requirements.txt
```

Dependencies:

- `streamlit` (legacy UI)
- `fastapi`, `uvicorn`, `pydantic` (backend API)
- `httpx`, `requests` (HTTP / data access)
- `python-dotenv` (config), `Pillow` (image processing), `pyarrow` (dataframes)
- `pytest` (tests)

---

## 3. Frontend

```bash
cd frontend
npm install
cd ..
```

The frontend is a Vite + React + TypeScript app. Its dev server proxies `/api`
to the FastAPI backend (see `frontend/vite.config.ts`).

---

## 4. Local PokéAPI

The app reads game data from a PokéAPI instance at `http://localhost/api/v2`
(override with the `POKEAPI_BASE_URL` environment variable). To run one locally:

```bash
git clone https://github.com/PokeAPI/pokeapi.git
cd pokeapi
docker compose down -v
docker compose up -d --build
docker compose -f docker-compose.yml -f docker-compose-dev.yml up -d
docker compose exec -T app python manage.py migrate
docker compose exec -T app python manage.py shell --settings=config.docker_compose --command "from data.v2.build import build_all; print('IMPORT_OK'); build_all(); print('BUILD_ALL_DONE')"
```

Verify the API is up at:

- http://localhost/api/v2/
- http://localhost/api/v2/pokemon/bulbasaur/

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `POKEAPI_BASE_URL` | `http://localhost/api/v2` | PokéAPI endpoint the backend fetches from |
| `POKEAPI_FETCH_WORKERS` | `24` | concurrent fetch workers when building the catalog (1–32) |

---

## 5. Running the app

### 5.1 One-command launch (recommended)

```bash
python dev.py
```

`dev.py` starts every service at once, so you don't need to open multiple
terminals. It automatically:

- Detects and starts the local PokéAPI container (Docker Compose, in the sibling
  `../pokeapi` directory).
- Launches FastAPI (`127.0.0.1:8001`) and Streamlit (`localhost:8501`) using the
  `pokemon-battle` conda environment.
- Starts the React frontend (`localhost:5173`, auto-copying the local image assets).
- Runs health checks and prints every service address; each service's logs are
  written to `logs/`.
- Stops all services when you press `Ctrl+C`.

Optional flags:

```bash
python dev.py --skip pokeapi     # skip PokéAPI (assume it is already running)
python dev.py --skip streamlit   # React only, do not start Streamlit
python dev.py --reload           # FastAPI --reload (backend edits apply automatically)
```

Service addresses:

| Service | Address |
|---|---|
| PokéAPI | http://localhost/api/v2 |
| FastAPI | http://127.0.0.1:8001 (interactive docs at `/docs`) |
| Streamlit | http://localhost:8501 |
| React | http://localhost:5173 |

### 5.2 Manual launch (each service separately)

```bash
# Streamlit
streamlit run app.py

# FastAPI
python -m uvicorn src.server.app:app --host 127.0.0.1 --port 8001

# React
cd frontend && npm run dev
```

> **Note:** Streamlit caches imported modules. After editing `src/` files,
> restart the app for changes to take effect.

---

## 6. Testing

```bash
# Full suite (all categories + correctness tests; requires local PokéAPI)
RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest tests/ -q

# Offline unit tests only (no PokéAPI needed)
python -m pytest tests/test_battle_mechanics.py tests/test_correctness.py -q

# Move correctness / status / type-chart verification
python -m pytest tests/test_correctness.py -v
```

Verification scripts (independent of pytest):

```bash
# Sweep every indexed move and assert it executes without falling back to "not implemented"
python scripts/verify_all_moves.py

# Sweep all ailment moves and assert they actually apply their status effect
python scripts/verify_status_effects.py
```

Frontend type-check and build:

```bash
cd frontend
npm run build
```

---

## 7. Common problems

| Problem | Resolution |
|---|---|
| `ModuleNotFoundError: streamlit` | Activate the `pokemon-battle` conda env (or install `requirements.txt`). |
| Backend can't reach PokéAPI | Confirm the PokéAPI container is up, or set `POKEAPI_BASE_URL` correctly. |
| React build fails on first run | Run `npm install` in `frontend/`. |
| Streamlit shows stale code | Restart the Streamlit app (it caches imported modules). |
| `RUN_LOCAL_POKEAPI_TESTS` tests hang | The local PokéAPI must be running before the full suite. |

For deployment (Docker Compose, monolith image, GHCR), see
[`DEPLOYMENT.md`](DEPLOYMENT.md).
