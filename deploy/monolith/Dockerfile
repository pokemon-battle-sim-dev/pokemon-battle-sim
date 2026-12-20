# ============================================================================
# Pokémon Battle Simulator — single-image (monolith) deployment
#
# Everything runs in ONE container so it can be handed to a teacher as a single
# `docker load` + `docker run`:
#
#   - PostgreSQL   (PokéAPI data restored on first boot)
#   - Redis        (PokéAPI cache)
#   - PokéAPI      (Django REST API on 127.0.0.1:8000)
#   - FastAPI      (battle backend on 127.0.0.1:8001, single worker)
#   - nginx        (React SPA + /api reverse proxy on :80)
#
# The legacy Streamlit UI is omitted to keep the image lean.
# ============================================================================

# ---- Stage 1: build the React frontend ------------------------------------
FROM node:20-alpine AS frontend-build
WORKDIR /build
# dependency manifests only: npm ci is not invalidated by src/ or frontend/ changes
COPY frontend/package.json frontend/package-lock.json /build/frontend/
WORKDIR /build/frontend
RUN --mount=type=cache,target=/root/.npm npm ci
# copy-assets.mjs (prebuild) reads "<repo>/src/assets", so src/ must land at /build/src
WORKDIR /build
COPY src/ ./src/
COPY frontend/ /build/frontend/
WORKDIR /build/frontend
RUN npm run build

# ---- Stage 2: the monolith (Alpine + PokéAPI) ------------------------------
FROM pokeapi/pokeapi:master

USER root

# Aliyun apk mirror (reliable from mainland China).
RUN sed -i 's#dl-cdn.alpinelinux.org#mirrors.aliyun.com#g' /etc/apk/repositories \
    && apk add --no-cache \
        postgresql18 postgresql18-client postgresql18-contrib \
        redis nginx supervisor su-exec bash

# Backend (FastAPI) deps — installed into the SYSTEM Python, minimal set
# (no streamlit / Pillow / pyarrow). The PokéAPI Django app keeps its own venv.
RUN /usr/local/bin/python -m pip install --no-cache-dir \
        fastapi pydantic uvicorn requests python-dotenv

# Backend application code.
WORKDIR /app
COPY app.py ./
COPY src/ ./src/
COPY move_categories/ ./move_categories/
# Drop unused assets to keep the image small (images are served from dist).
RUN rm -rf ./src/assets/pokemon ./src/ui ./src/scripts

# React bundle + monolith nginx config (Alpine nginx includes http.d/*.conf).
COPY --from=frontend-build /build/frontend/dist /usr/share/nginx/html
COPY deploy/monolith/nginx.conf /etc/nginx/http.d/default.conf

# PokéAPI data dump, restored on first boot.
COPY deploy/monolith/pokemon_data.sql.gz /docker-entrypoint-initdb.d/pokemon_data.sql.gz

# Process supervisor + entrypoint + capped gunicorn config.
COPY deploy/monolith/gunicorn.conf.py /app/gunicorn.conf.py
COPY deploy/monolith/supervisord.conf /etc/supervisord.conf
COPY deploy/monolith/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

EXPOSE 80

ENTRYPOINT ["/entrypoint.sh"]
