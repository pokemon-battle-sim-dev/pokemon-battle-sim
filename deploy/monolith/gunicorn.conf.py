# Monolith gunicorn config: caps workers so a high-core teacher machine doesn't
# spawn dozens of workers (which would compete for memory with postgres, redis
# and the backend inside the same container). The PokéAPI is read-only and the
# backend's first-boot catalog build is CPU-bound in a single process, so more
# workers don't speed it up — 4 keeps the container ~350 MB. Override with
# GUNICORN_WORKERS.
import os

bind = "0.0.0.0:{}".format(os.environ.get("SERVER_PORT", "80"))
workers = int(os.environ.get("GUNICORN_WORKERS", "4"))
threads = workers
