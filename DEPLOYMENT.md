# Deployment Guide (`v1.0.2+`)

This guide walks through deploying the latest **Pokémon Battle Simulator** (`v1.0.2`+) locally or publicly behind **Cloudflare**, with persistent accounts/teams/PvP/Tower storage and production security defaults.

Three deployment paths are supported:
1. **Single-Image Monolith (Fastest — 1 container, zero build tools required)**
2. **Multi-Container Docker Compose (From source, full PokéAPI stack)**
3. **Single-Node K3s + Helm (`deploy/k8s/` — Kubernetes portfolio showcase)**

---

## 1. Prerequisites

- **Docker Engine / Docker Desktop** (`docker --version` and `docker compose version`)
- **OpenSSL** (or PowerShell / Python `secrets`) to generate a 32-byte `JWT_SECRET`
- Platform note: pre-built release images target **`linux/amd64`**.

---

## 2. Option A — Deploy Latest Release Monolith (`v1.0.2`, Recommended)

The monolith image bundles **PostgreSQL 18 + Redis 8 + PokéAPI + FastAPI + React + Nginx** in a single verified container.

### 2.1 Pull from GHCR (fastest)

```bash
docker pull ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.2
```

*Or download the portable release archive (`pokemon-battle-sim-v1.0.2-linux-amd64.tar` + `.sha256`) from [GitHub Releases](https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases/tag/v1.0.2):*

```bash
# Verify integrity (Linux/macOS)
sha256sum -c pokemon-battle-sim-v1.0.2-linux-amd64.tar.sha256
# Load into local Docker
docker load -i pokemon-battle-sim-v1.0.2-linux-amd64.tar
```

### 2.2 Generate `.env` with Production Secrets

> **`JWT_SECRET` is mandatory.** Both `deploy/monolith/entrypoint.sh` and `docker-compose.yml` refuse to start if `JWT_SECRET` is missing or left at the public development fallback. Keep `.env` out of Git and reuse the same secret across restarts so logged-in sessions stay valid.

Linux / macOS / Git Bash:

```bash
cat > .env <<EOF
JWT_SECRET=$(openssl rand -hex 32)
# Optional: restrict CORS to your public Cloudflare hostname in production
# CORS_ORIGINS=https://play.yourdomain.com
EOF
```

Windows PowerShell:

```powershell
$secret = -join ((1..32) | ForEach-Object { "{0:x2}" -f (Get-Random -Max 256) })
"JWT_SECRET=$secret" | Out-File -Encoding ascii .env
```

### 2.3 Run the Container with Persistent Storage

```bash
docker run -d \
  --name pokemon \
  --restart always \
  -p 80:80 \
  --env-file .env \
  -v pokemon-battle-sim-data:/data \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.2
```

> If port `80` is already occupied, map `-p 8080:80` and browse `http://localhost:8080`.
> Wait **1–2 minutes** on first boot while the pinned PokéAPI snapshot imports into PostgreSQL; subsequent starts take ~5 seconds. All SQLite databases (`accounts.db`, `friends.db`, `pvp.db`, `tower.db`) and Pokédex cache files persist inside the `pokemon-battle-sim-data` volume at `/data`.

### 2.4 Verify the Running Deployment

```bash
# Expect HTTP 200 and JSON {"status": "ok", ...}
curl -s http://localhost/api/v1/pokedex/cache/status
docker logs --tail 30 pokemon
```

---

## 3. Option B — Multi-Container Docker Compose (From Source)

Use this path when building directly from the repository (PostgreSQL + Redis + PokéAPI + FastAPI backend + Nginx/React frontend):

```bash
# 1) Configure environment
cp .env.example .env
# Edit .env and set a strong JWT_SECRET (e.g. from `openssl rand -hex 32`)
# Optionally set CORS_ORIGINS=https://play.yourdomain.com for public hosting

# 2) Ensure sibling PokéAPI checkout exists next to repo (or set POKEAPI_SRC_DIR in .env)
# 3) Build and start all services
docker compose up -d --build

# 4) Verify health & active services
docker compose ps
curl -s http://localhost:8001/health
```

> **Note:** Preserve the named volumes `pokeapi_pg_data`, `pokeapi_redis_data`, and `pokemon_battle_sim_accounts` across updates so your PokéAPI seed and user accounts remain intact.

---

## 4. Option C — Single-Node K3s + Helm (`deploy/k8s/`)

For Kubernetes / K3s demonstration and single-node VPS hosting, see **[deploy/k8s/README.md](./deploy/k8s/README.md)**:

```bash
export JWT_SECRET="$(openssl rand -hex 32)"
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"

bash deploy/k8s/render.sh
bash deploy/k8s/import-images.sh --build
bash deploy/k8s/deploy.sh --apply
bash deploy/k8s/verify.sh
```

---

## 5. Exposing Publicly Behind Cloudflare (Tunnel & Hardening)

### 5.1 Option 1: Permanent Custom Domain via Cloudflare Tunnel (Recommended for Production)

1. Point a domain to Cloudflare DNS and create a Tunnel in **Cloudflare Zero Trust → Networks → Tunnels**.
2. Configure the Public Hostname route: `https://play.yourdomain.com` → `http://localhost:80` (or `http://frontend:80` inside Compose/K3s).
3. Lock down CORS in `.env`:
   ```ini
   CORS_ORIGINS=https://play.yourdomain.com
   ```
4. Built-in protections automatically active on the app:
   - **Cloudflare-aware IP rate limiting**: Nginx (`limit_req_zone` on `/api/v1/auth/`, `20 req/min`, burst `15`) and FastAPI `SecurityGuard` inspect `CF-Connecting-IP` so one abuser never locks out other visitors.
   - **Brute-force cooldown lockout**: 5 failed logins trigger HTTP `429 ACCOUNT_LOCKED` with `Retry-After` before running PBKDF2 work.
   - **Instant token revocation (`token_version`)**: password changes (`/auth/change-password`) and `Sign Out All Devices` (`/auth/logout-all`) immediately invalidate prior JWTs across all devices.
   - **CDN safety & headers**: `/api/v1/auth/*` and `/api/v1/account*` emit `Cache-Control: no-store, private` + `X-Content-Type-Options: nosniff` + `X-Frame-Options: DENY` so Cloudflare Edge never caches credentials or user profiles.

### 5.2 Option 2: Quick Zero-Config Tunnel (No Domain Required)

```bash
# Windows (after downloading cloudflared-windows-amd64.exe as cloudflared.exe)
cloudflared.exe tunnel --url http://localhost:80

# macOS / Linux
cloudflared tunnel --url http://localhost:80
```

---

## 6. Day-to-Day Operations & Upgrades

```bash
# Safe upgrade to a newer release while keeping /data and existing logins
docker pull ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.2
docker stop pokemon && docker rm pokemon
docker run -d --name pokemon --restart always -p 80:80 \
  --env-file .env \
  -v pokemon-battle-sim-data:/data \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.2

# Backup persistent SQLite state & cache volume
docker run --rm -v pokemon-battle-sim-data:/data -v "${PWD}:/backup" alpine \
  tar czf /backup/pbs-data-backup-$(date +%Y%m%d).tar.gz -C /data .
```

## 7. Troubleshooting

| Symptom | Resolution |
|---|---|
| Container exits immediately with `JWT_SECRET is not set` | Ensure `.env` exists with a random `JWT_SECRET` (not the dev fallback) and `--env-file .env` is passed. |
| `localhost` does not respond right after first launch | Wait 1–2 minutes for first-boot PokéAPI PostgreSQL import (`docker logs -f pokemon`). |
| Existing accounts fail login after redeploy | Verify you reused both the original `--env-file .env` (`JWT_SECRET`) and `-v pokemon-battle-sim-data:/data`. |
| `429 ACCOUNT_LOCKED` or `RATE_LIMITED` | Wait for the `Retry-After` cooldown window (120s for lockout); behind Cloudflare, ensure `CF-Connecting-IP` is forwarded. |
