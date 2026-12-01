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

Obtain the image archive from the project owner (via a USB drive, cloud storage,
or a shared file):

```
pokemon-battle-sim-stable.tar   (approximately 130 MB)
```

Place the archive in a convenient location (for example, the desktop) and note
its path.

---

## 3. Load and start the application

Open a terminal (on Windows use `cmd` or PowerShell; on macOS use Terminal) and
run:

```bash
# 1) Import the image (replace the path with the actual location of the archive)
docker load -i <path-to>/pokemon-battle-sim-stable.tar

# 2) Start the application (the first start initialises the database and takes
#    1–2 minutes)
docker run -d --name pokemon -p 80:80 pokemon-battle-sim:stable
```

If port 80 is already in use on the host, map a different host port instead —
for example `-p 8080:80` — and access the application at
`http://localhost:8080`.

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

- Image archive: approximately 130 MB.
- Memory at runtime: approximately 0.8–1 GB (a machine with 4 GB of RAM is
  sufficient).
