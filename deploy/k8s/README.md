# K3s Demo Manifests & Helm Chart

> **Note:** Daily development and low-cost production deployments intentionally stay on **Docker Compose** (`docker-compose.yml`), the **single-image monolith** (`deploy/monolith/`), and **release-only `cd-deploy.yml`**. This directory is a standalone **K3s / Helm reference setup** for Kubernetes practice and portfolio demonstration.

## Architectural constraint (important)

- **`backend` MUST stay at `replicas: 1`** (with `strategy: Recreate`) because `BattleSessionManager` stores live battle sessions in single-process memory. Scaling beyond 1 pod without externalizing sessions to Redis (or enabling sticky sessions) causes cross-pod `404 BATTLE_NOT_FOUND` errors.
- `frontend` (nginx + static React SPA) is completely stateless and runs **`replicas: 2`** cleanly.

## Quick start on local K3s

1. Import locally built images into K3s containerd:
   ```bash
   docker build -f backend/Dockerfile -t pokemon-battle-sim-backend:latest .
   docker build -f frontend/Dockerfile -t pokemon-battle-sim-frontend:latest .
   docker save pokemon-battle-sim-backend:latest | sudo k3s ctr images import -
   docker save pokemon-battle-sim-frontend:latest | sudo k3s ctr images import -
   ```
2. Create the Secret (do **not** commit real passwords):
   ```bash
   kubectl create namespace pokemon-battle-sim
   kubectl -n pokemon-battle-sim create secret generic pbs-secret \
     --from-literal=POSTGRES_PASSWORD='change-me'
   ```
3. Apply via Kustomize:
   ```bash
   kubectl apply -k deploy/k8s/
   kubectl -n pokemon-battle-sim get pods,svc,ingress
   ```
4. Add `127.0.0.1 pokemon.local` to `/etc/hosts` and visit `http://pokemon.local`.

## Helm Chart option

```bash
helm template pbs deploy/k8s/helm/pokemon-battle-sim
helm upgrade --install pbs deploy/k8s/helm/pokemon-battle-sim \
  -n pokemon-battle-sim --create-namespace
```

## Path to horizontal scaling (HPA)

To safely raise `backend.replicas > 1`:
1. Move `BattleSessionManager` state/locks from in-memory dicts into Redis (`redis` service is already included).
2. Switch backend `strategy` to `RollingUpdate` and add a `HorizontalPodAutoscaler`.
