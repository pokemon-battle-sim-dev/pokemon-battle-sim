# Deployment Guide

This document describes how to deploy the Pokémon Battle Simulator onto a clean
machine and expose it to other users over the internet. The entire application —
the database, the cache, the PokéAPI data service, the battle backend, and the
web frontend — is packaged into a single Docker image. Consequently, the only
prerequisite is Docker; no Python, Node.js, or database installation is required.

---

## 1. Prerequisites

Docker Desktop is the only software that must be installed. All other
dependencies are bundled inside the image.

1. Open <https://www.docker.com/products/docker-desktop/>.
2. Download the installer for your operating system (Windows or macOS).
3. Run the installer and accept the default options.
4. Launch Docker Desktop and wait until the tray icon indicates that the engine
   is running (the first start may take a few minutes).

To verify the installation, open a terminal (on Windows press `Win+R`, type
`cmd`, and press Enter) and run:

```bash
docker --version
```

A version string (for example, `Docker version 29.x.x`) confirms that Docker is
installed correctly.

---

## 2. Obtain the image archive

Versioned, ready-to-run image archives are published automatically to the
GitHub Releases page:

<https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases>

For a release `v1.0.0`, download the archive:

```
pokemon-battle-sim-v1.0.0-linux-amd64.tar
```

together with its checksum file:

```
pokemon-battle-sim-v1.0.0-linux-amd64.tar.sha256
```

Place both files in the same directory.

> **If the archive is large:** GitHub limits a single release attachment to
> 2 GiB. If the uncompressed image exceeds that limit, the release instead
> contains a gzip-compressed `pokemon-battle-sim-v1.0.0-linux-amd64.tar.gz`
> plus a matching `.sha256`. `docker load` accepts the compressed archive
> directly, so the load command below is unchanged.
>
> **Platform:** images are currently built for **linux/amd64** only.

### 2.1 Verify the checksum

Before loading, confirm the download is intact. On Linux or macOS:

```bash
sha256sum -c pokemon-battle-sim-v1.0.0-linux-amd64.tar.sha256
```

On Windows (PowerShell):

```powershell
Get-FileHash .\pokemon-battle-sim-v1.0.0-linux-amd64.tar -Algorithm SHA256
```

Compare the printed hash with the value inside the `.sha256` file.

---

## 3. Load and start the application

Open a terminal (on Windows use `cmd` or PowerShell; on macOS use Terminal) and
run:

```bash
# 1) Import the image (replace the filename/path with the downloaded archive)
docker load -i pokemon-battle-sim-v1.0.0-linux-amd64.tar

# 2) Create a local .env file holding a fresh random signing secret. Keep it
#    safe: it signs every login token, and existing sessions stop working if it
#    changes. Never commit it.
printf 'JWT_SECRET=%s\n' "$(openssl rand -hex 32)" > .env

# 3) Start the application (the first start initialises the database and takes
#    1–2 minutes). The named volume keeps every account, PvP, Battle Tower and
#    Pokédex-cache file across restarts and container removal.
docker run -d --name pokemon -p 80:80 --env-file .env \
  -v pokemon-battle-sim-data:/data \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.0
```

> **`JWT_SECRET` is required.** The image refuses to start when `JWT_SECRET` is
> unset or equals the public development fallback value. On Windows, create a
> `.env` file containing one line, `JWT_SECRET=<random hex string>`, using the
> output of any secure generator (for example `openssl rand -hex 32` in Git Bash
> or WSL). Always start the container with `--env-file .env` (or
> `-e JWT_SECRET=...`) and the same `--env-file`/volume when recreating it.
>
> All server-side state lives on the `/data` volume: the account, PvP and
> Battle Tower SQLite databases plus the Pokédex disk cache. Do not remove the
> `pokemon-battle-sim-data` volume unless you intend to wipe all local data.

If port 80 is already in use on the host, map a different host port instead —
for example `-p 8080:80` — and access the application at
`http://localhost:8080`.

### 3.1 Alternative: pull directly from GHCR

Instead of downloading the archive, pull the versioned image straight from the
GitHub Container Registry (the package must be public for anonymous pulls):

```bash
docker pull ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.0
docker run -d --name pokemon -p 80:80 --env-file .env \
  -v pokemon-battle-sim-data:/data \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0.0
```

(reusing the `.env` file and volume created in section 3).

The `latest` tag always points to the newest **stable** release. Pre-release
versions (for example `v2.0.0-rc.1`) are published under their own version tag
only and never update `latest`.

---

## 4. Local testing

1. Open a browser and navigate to <http://localhost>.
2. On first start, allow 1–2 minutes for the data to load; a progress screen is
   displayed while the Pokémon data is initialised.
3. Once loading completes, the team builder and battle modes become available.

It is recommended to play one complete game locally — verifying that team
building, battling, and the Pokédex (1025 Pokémon) all function correctly —
before proceeding to public sharing.

---

## 5. Public access via Cloudflare Tunnel

By default, `localhost` is reachable only from the machine on which the
application is running. To allow other users to access it over the internet, use
Cloudflare Tunnel, which is free and requires neither a domain name nor
registration.

### 5.1 Install cloudflared

- **Windows:** Download `cloudflared-windows-amd64.exe` from
  <https://github.com/cloudflare/cloudflared/releases/latest>, rename it to
  `cloudflared.exe`, and place it in a fixed directory (for example,
  `C:\cloudflared\`).
- **macOS:** Run `brew install cloudflared`, or download the binary from the
  releases page above.

### 5.2 Start the tunnel

Open a second terminal window (leaving the Docker container running) and run:

```bash
# Windows (first change to the directory containing cloudflared.exe)
cloudflared.exe tunnel --url http://localhost

# macOS
cloudflared tunnel --url http://localhost
```

### 5.3 Share the URL

Once the command is running, it prints a public URL similar to the following:

```
https://xxxx-xxxx-xxxx.trycloudflare.com
```

Share this URL with the intended users, who can then open the game in a browser.

> **Notes:**
>
> - The URL is temporary: each run of the command issues a new address, which
>   must be shared again.
> - The tunnel remains active only while the terminal window is open. Closing
>   the window, putting the machine to sleep, or rebooting terminates the
>   tunnel; re-running the command restores it.
> - Users opening the link for the first time will briefly see a loading
>   screen, which is expected behaviour.

---

## 6. Day-to-day management

```bash
# Stop the application
docker stop pokemon

# Start it again (data is retained; subsequent starts are fast)
docker start pokemon

# Check the running status
docker ps

# View logs (for troubleshooting)
docker logs pokemon
```

All persistent server-side state lives on the named volume
`pokemon-battle-sim-data` (mounted at `/data`): accounts and saved
Pokémon/teams/history, PvP lobbies and sessions, Battle Tower records and the
Pokédex cache. The data survives `docker stop`/`docker start` and also survives
`docker rm pokemon` as long as the volume is kept. When recreating the
container, pass the same `--env-file .env` and `-v pokemon-battle-sim-data:/data`
so existing accounts keep their data and can still log in.

---

## 7. Troubleshooting

| Symptom | Cause / Resolution |
|---|---|
| `docker: command not found` | Docker Desktop is not installed or not running. |
| `localhost` does not load | Wait 1–2 minutes (first-time initialisation), or verify that Docker is running. |
| "port is already in use" | Change `-p 80:80` to `-p 8080:80` and open `localhost:8080`. |
| Users cannot open the link | Ensure the cloudflared terminal is still open; re-run the command for a new URL. |
| Images load slowly | After the first load, the browser caches them; subsequent visits are faster. |
| Reset the application entirely | Run `docker rm -f pokemon`, `docker volume rm pokemon-battle-sim-data`, then `docker run` again. This deletes every account, saved team, battle record and cache. |

---

## 8. System requirements

- Image archive: roughly 1 GB or more (it bundles a full PostgreSQL database
  with the PokéAPI data store); ensure several GB of free disk space.
- Memory at runtime: approximately 0.8–1 GB (a machine with 4 GB of RAM is
  sufficient).

---

## 9. Build reproducibility and platform notes

The monolith image is rebuilt and published automatically by the
`Publish Monolith Release` workflow whenever a version tag such as `v1.0.0` is
pushed. Two caveats:

- **Reproducibility is not byte-for-byte.** The pinned database snapshot makes
  the *data* reproducible, but the Dockerfile still references floating base
  image tags (`node:20-alpine`, `pokeapi/pokeapi:master`) and does not pin the
  Python dependency versions, so two builds of the same tag may differ. Fully
  reproducible builds would require pinning base-image digests
  (`...@sha256:...`) and locking Python dependencies.
- **Platform:** images are built for `linux/amd64` only. ARM64 (for example,
  Apple Silicon running natively) is not yet supported.
