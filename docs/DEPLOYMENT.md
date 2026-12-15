# Deployment Guide

This document describes how to deploy the Pokémon Battle Simulator onto a clean
machine and expose it to other users over the internet. The entire application —
the database, the cache, the PokéAPI data service, the battle backend, and the
web frontend — is packaged into a single Docker image. Consequently, the only
prerequisite is Docker; no Python, Node.js, or database installation is required.

There are four ways to run the project, covered in this guide and elsewhere:

| Method | Document | Audience |
|---|---|---|
| Single monolithic image (`docker load` + `docker run`) | this guide | end users / one-command install |
| Pull image from GHCR | this guide (§3.1) | end users (once published) |
| Docker Compose (six services) | [`README.md`](../README.md#deployment-docker-compose) | full-stack deployment / development |
| Local development (`dev.py`) | [`DEVELOPMENT.md`](DEVELOPMENT.md) | contributors |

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

Versioned, ready-to-run image archives are published to the GitHub Releases page:

<https://github.com/pokemon-battle-sim-dev/pokemon-battle-sim/releases>

### 2.1 Current releases

| Release tag | Name | Asset | Purpose |
|---|---|---|---|
| `v1.0` | pokemon-battle-sim-stable | `pokemon-battle-sim-stable.tar` | the packaged single-image build |
| `pokemon-data-v1` | Pokémon Data Snapshot v1 | `pokemon_data.sql.gz` | pinned game-data dump (not a software version) |

To deploy, download the `v1.0` archive **`pokemon-battle-sim-stable.tar`**
together with its checksum file `pokemon_data.sha256` (see §2.2), placing both
in the same directory.

### 2.2 Automatic release pipeline (semver tags)

Pushing a semantic-version tag (for example `v1.1.0`) triggers the
`Publish Monolith Release` workflow, which builds the image and uploads an
archive named:

```
pokemon-battle-sim-v1.1.0-linux-amd64.tar
```

plus a matching `.sha256`. The data baked into that image comes from the pinned
`pokemon-data-v1` snapshot (see §9). This is the reproducible path for future
releases; the `v1.0` release above predates this pipeline.

> **Platform:** images are built for **linux/amd64** only.

### 2.3 Verify the checksum

Before loading, confirm the download is intact. On Linux or macOS:

```bash
sha256sum -c pokemon_data.sha256
```

On Windows (PowerShell):

```powershell
Get-FileHash .\pokemon-battle-sim-stable.tar -Algorithm SHA256
```

Compare the printed hash with the value inside the `.sha256` file.

---

## 3. Load and start the application

Open a terminal (on Windows use `cmd` or PowerShell; on macOS use Terminal) and
run:

```bash
# 1) Import the image (replace the filename/path with the downloaded archive)
docker load -i pokemon-battle-sim-stable.tar

# 2) Start the application (the first start initialises the database and takes
#    1–2 minutes)
docker run -d --name pokemon -p 80:80 \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0
```

If port 80 is already in use on the host, map a different host port instead —
for example `-p 8080:80` — and access the application at
`http://localhost:8080`.

### 3.1 Alternative: pull directly from GHCR

> **Status:** the container image is not yet published to GHCR. Once the release
> pipeline publishes it, the package must be made public for anonymous pulls.

Instead of downloading the archive, pull the versioned image straight from the
GitHub Container Registry:

```bash
docker pull ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0
docker run -d --name pokemon -p 80:80 \
  ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim:v1.0
```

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
building, battling, and the Pokédex (151 Pokémon) all function correctly —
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

As long as `docker rm pokemon` is not run, the data is preserved. Even if the
container is removed, re-running `docker run` re-imports the data automatically
(adding 1–2 minutes to the next start).

---

## 7. Troubleshooting

| Symptom | Cause / Resolution |
|---|---|
| `docker: command not found` | Docker Desktop is not installed or not running. |
| `localhost` does not load | Wait 1–2 minutes (first-time initialisation), or verify that Docker is running. |
| "port is already in use" | Change `-p 80:80` to `-p 8080:80` and open `localhost:8080`. |
| Users cannot open the link | Ensure the cloudflared terminal is still open; re-run the command for a new URL. |
| Images load slowly | After the first load, the browser caches them; subsequent visits are faster. |
| Reset the application entirely | Run `docker rm -f pokemon`, then `docker run` again. |

---

## 8. System requirements

- Image archive: roughly 1 GB or more (it bundles a full PostgreSQL database
  with the PokéAPI data store); ensure several GB of free disk space.
- Memory at runtime: approximately 0.8–1 GB (a machine with 4 GB of RAM is
  sufficient).

---

## 9. Build reproducibility and platform notes

The monolith image is rebuilt and published automatically by the
`Publish Monolith Release` workflow whenever a semantic-version tag such as
`v1.1.0` is pushed. The game data baked into the image comes from the pinned
`pokemon-data-v1` snapshot (`pokemon_data.sql.gz`), verified against
`deploy/monolith/pokemon_data.sha256` at build time. Two caveats:

- **Reproducibility is not byte-for-byte.** The pinned database snapshot makes
  the *data* reproducible, but the Dockerfile still references floating base
  image tags (`node:20-alpine`, `pokeapi/pokeapi:master`) and does not pin the
  Python dependency versions, so two builds of the same tag may differ. Fully
  reproducible builds would require pinning base-image digests
  (`...@sha256:...`) and locking Python dependencies.
- **Platform:** images are built for `linux/amd64` only. ARM64 (for example,
  Apple Silicon running natively) is not yet supported.
