#!/usr/bin/env bash
set -euo pipefail

# Build the monolithic image and export a checksummed portable archive.
#
# Usage:
#   deploy/monolith/build.sh                          # builds pokemon-battle-sim:stable
#   deploy/monolith/build.sh --tag v1.2.0             # builds pokemon-battle-sim:v1.2.0
#   deploy/monolith/build.sh --check                  # preflight check only (no docker build)
#   deploy/monolith/build.sh --out dist/release.tar   # custom output archive path

TAG="stable"
TAR=""
CHECK_ONLY=0

while [ "$#" -gt 0 ]; do
    case "$1" in
        --tag)
            TAG="${2:-}"
            shift 2
            ;;
        --out)
            TAR="${2:-}"
            shift 2
            ;;
        --check)
            CHECK_ONLY=1
            shift
            ;;
        -h|--help)
            sed -n '3,11p' "$0"
            exit 0
            ;;
        *)
            echo "[build] ERROR: unknown argument '$1'" >&2
            exit 1
            ;;
    esac
done

IMAGE="pokemon-battle-sim:${TAG}"
if [ -z "$TAR" ]; then
    TAR="pokemon-battle-sim-${TAG}.tar"
fi

# Resolve the project root (two levels above this script: deploy/monolith/).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

DUMP="deploy/monolith/pokemon_data.sql.gz"
SHA_FILE="deploy/monolith/pokemon_data.sha256"

if [ ! -s "$DUMP" ]; then
    echo "[build] ERROR: missing $DUMP" >&2
    echo "        Download it from the pokemon-data-v1 GitHub Release or regenerate via pg_dump." >&2
    exit 1
fi

if [ -s "$SHA_FILE" ]; then
    EXPECTED="$(tr -d '[:space:]' < "$SHA_FILE")"
    ACTUAL="$(sha256sum "$DUMP" | awk '{print $1}')"
    if [ "$EXPECTED" != "$ACTUAL" ]; then
        echo "[build] ERROR: snapshot SHA256 mismatch (expected $EXPECTED, got $ACTUAL)" >&2
        exit 1
    fi
    echo "[build] snapshot SHA256 OK: $ACTUAL"
fi

gzip -t "$DUMP"
echo "[build] snapshot gzip integrity OK"

if [ "$CHECK_ONLY" -eq 1 ]; then
    echo "[build] --check preflight passed for image '$IMAGE' -> '$TAR'"
    exit 0
fi

echo "[build] Building image '$IMAGE' ..."
docker build -f deploy/monolith/Dockerfile -t "$IMAGE" .

echo "[build] Exporting portable archive '$TAR' ..."
mkdir -p "$(dirname "$TAR")"
docker save "$IMAGE" -o "$TAR"
sha256sum "$TAR" > "${TAR}.sha256"

echo "[build] Done: $TAR ($(stat -c%s "$TAR") bytes) + ${TAR}.sha256"
echo
echo "Load and run:"
echo "  sha256sum -c ${TAR}.sha256"
echo "  docker load -i $TAR"
echo "  docker run -d --name pokemon -p 80:80 $IMAGE"
echo "  # open http://localhost"
