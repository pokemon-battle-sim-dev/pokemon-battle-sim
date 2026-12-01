#!/usr/bin/env bash
set -euo pipefail

# Build the monolithic image and export it as a portable .tar for the teacher.

IMAGE="pokemon-battle-sim:stable"
TAR="pokemon-battle-sim-stable.tar"

# Resolve the project root (two levels above this script: deploy/monolith/).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

DUMP="deploy/monolith/pokemon_data.sql.gz"
if [ ! -s "$DUMP" ]; then
    echo "[build] ERROR: missing $DUMP"
    echo "        Regenerate it from a running PokéAPI database with:"
    echo "        docker exec <db-container> pg_dump -U ash -d pokeapi --no-owner --no-privileges --format=plain | gzip > $DUMP"
    exit 1
fi

echo "[build] Building image '$IMAGE' ..."
docker build -f deploy/monolith/Dockerfile -t "$IMAGE" .

echo "[build] Exporting portable archive '$TAR' ..."
docker save "$IMAGE" -o "$TAR"

echo "[build] Done."
echo
echo "Deliver '$TAR' to the teacher, then on their machine run:"
echo "  docker load -i $TAR"
echo "  docker run -d --name pokemon -p 80:80 $IMAGE"
echo "  # open http://localhost"
