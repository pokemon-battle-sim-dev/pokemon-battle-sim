# Contributing

Thanks for your interest in contributing to the Pokémon Battle Simulator. This
document explains how to report issues, propose changes, and submit pull
requests.

## Reporting issues

Before opening an issue, please check the existing issues to avoid duplicates.
When reporting a bug, include:

- the platform (OS, Docker vs. local `dev.py`);
- the steps to reproduce;
- the expected vs. actual behaviour;
- any relevant logs or screenshots.

## Development setup

Follow the instructions in the [README](./README.md#setup) to set up the
development environment (conda or venv for Python, plus Node.js for the React
frontend). The fastest way to run everything is:

```bash
python dev.py
```

## Branching model

This project follows **GitHub Flow**:

- `main` is the only long-lived branch and is always deployable.
- Create a short-lived feature or fix branch off `main` for your work.
- Open a pull request to merge back into `main`.

`main` is protected: every change must land through a pull request with a
passing CI build.

## Testing

Please run the tests before submitting a pull request:

```bash
# Offline unit tests (no PokéAPI needed)
python -m pytest tests/test_battle_mechanics.py tests/test_correctness.py -q

# Backend unit tests with coverage (as run by CI)
python -m pytest tests/ -q --cov=src --cov-branch --cov-report=term-missing

# Full suite (requires a local PokéAPI)
RUN_LOCAL_POKEAPI_TESTS=1 python -m pytest tests/ -q
```

For frontend changes, also verify the TypeScript build and coverage check:

```bash
cd frontend
npm ci
npm run build
npm run lint
npm run test:coverage
```

CI uploads the backend and frontend coverage reports as workflow artifacts and
adds their summaries to the job summary. The lint step must stay at zero errors
and zero warnings.

## Pull request process

- Use the pull request template provided in `.github/PULL_REQUEST_TEMPLATE.md`.
- Keep changes focused; one pull request should address one concern.
- Link any related issue with `Closes #<issue>`.
- CI must pass before the pull request can be merged.

## Style

- Python: follow the existing style in `src/` (typed dataclasses, scoped RNG,
  no UI imports in the engine or session layers).
- TypeScript/React: follow the existing conventions in `frontend/src/`.

The battle rules live in exactly one place (`src/`). Please do not re-implement
game mechanics in the frontend or the session layer.
