#!/bin/sh
set -e

PGDATA=/var/lib/postgresql/data
DUMP=/docker-entrypoint-initdb.d/pokemon_data.sql.gz

echo "[entrypoint] Pokémon Battle Simulator (monolith) starting..."

# Ensure the PostgreSQL socket directory exists on every boot.
mkdir -p /run/postgresql
chown -R postgres:postgres /run/postgresql

# Persistent volume for the trainer-account SQLite database (cross-restart sync).
mkdir -p /data

# ---- First boot: initialize PostgreSQL and import the PokéAPI data --------
if [ ! -s "$PGDATA/PG_VERSION" ]; then
    echo "[entrypoint] First boot: initializing PostgreSQL data directory..."
    mkdir -p "$PGDATA"
    chown -R postgres:postgres "$PGDATA"

    su-exec postgres initdb -D "$PGDATA" --auth=trust --encoding=UTF8

    echo "[entrypoint] Starting PostgreSQL temporarily to import data..."
    su-exec postgres pg_ctl -D "$PGDATA" -o "-c listen_addresses=127.0.0.1" -w start

    echo "[entrypoint] Creating role and database..."
    psql -h 127.0.0.1 -U postgres -c "CREATE ROLE ash SUPERUSER LOGIN PASSWORD 'pokemon';"
    psql -h 127.0.0.1 -U postgres -c "CREATE DATABASE pokeapi OWNER ash;"

    echo "[entrypoint] Importing PokéAPI data (first boot only, may take a minute)..."
    gunzip -c "$DUMP" | psql -h 127.0.0.1 -U ash -d pokeapi -v ON_ERROR_STOP=1

    echo "[entrypoint] Running PokéAPI schema migrations (sync pinned snapshot to image)..."
    /usr/bin/redis-server --save "" --appendonly no --daemonize yes
    (
        cd /code && \
        POSTGRES_HOST="127.0.0.1" \
        POSTGRES_PORT="5432" \
        POSTGRES_USER="ash" \
        POSTGRES_PASSWORD="pokemon" \
        POSTGRES_DB="pokeapi" \
        REDIS_CONNECTION_STRING="redis://127.0.0.1:6379/1" \
        /code/.venv/bin/python manage.py migrate --noinput
    )
    /usr/bin/redis-cli shutdown nosave || true

    echo "[entrypoint] Stopping temporary PostgreSQL..."
    su-exec postgres pg_ctl -D "$PGDATA" -w stop

    echo "[entrypoint] First-boot import complete."
else
    echo "[entrypoint] PostgreSQL data already present, skipping import."
fi

echo "[entrypoint] Launching services (supervisord)..."
exec supervisord -c /etc/supervisord.conf
