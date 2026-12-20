# Frontend image: build the Vite/React app, then serve the static bundle with
# nginx (which also reverse-proxies /api/ to the backend).
#
# The build context is the repository ROOT (not frontend/), because
# frontend/scripts/copy-assets.mjs reads "<repo>/src/assets" to copy the local
# Pokémon artwork into the bundle.

# --- build stage ---
FROM node:20-alpine AS build
WORKDIR /build

# dependency manifests only: npm ci is not invalidated by src/ or frontend/ changes
COPY frontend/package.json frontend/package-lock.json /build/frontend/
WORKDIR /build/frontend
RUN --mount=type=cache,target=/root/.npm npm ci

# Project-root src/ (holds src/assets/pokemon images). copy-assets.mjs resolves
# "<repo>/src/assets", i.e. /build/src/assets, so src/ must land at /build/src.
WORKDIR /build
COPY src/ ./src/
COPY frontend/ /build/frontend/
WORKDIR /build/frontend
RUN npm run build

# --- serve stage ---
FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /build/frontend/dist /usr/share/nginx/html
EXPOSE 80
