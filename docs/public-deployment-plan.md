# 公网部署与 Open-Core 演进计划

> 适用项目：**Pokémon Battle Simulator**（`v1.0.2+`）  
> 目标：以**低成本、可控风险**将项目部署到公网，同时通过 **Open-Core + PolyForm Noncommercial 1.0.0** 兼顾**求职展示**与**防竞争者滥用**，并以 **单节点 K3s** 作为 Kubernetes 能力的真实落地证明。

---

## 1. 协议与 Open-Core 边界

### 1.1 许可证变更记录

- **历史版本（`<= v1.0.2`）**：已按 **Apache License 2.0** 发布。根据 Apache-2.0 的不可撤销条款，历史已发布版本的授权保持不变。
- **未来版本（`> v1.0.2`）**：切换为 **[PolyForm Noncommercial License 1.0.0](../LICENSE)**（个人独立版权）：
  - 允许面试官、招聘方、开发者与学习者自由阅读、运行、研究和 Fork（仅限非商业用途）；
  - **明确禁止任何商业使用与竞品商业化托管**；
  - 保留 `THIRD_PARTY_NOTICES.md` 中的非商业粉丝项目声明（宝可梦名称、精灵图与商标归 Nintendo / Game Freak / The Pokémon Company 所有）。

### 1.2 公开仓 vs 私有仓拆分建议

| 归属 | 建议内容 | 目的 |
|---|---|---|
| **公开仓（PolyForm Noncommercial 1.0.0）** | 架构文档（`ARCHITECTURE.md`）、API 契约（`docs/api/`）、双引擎核心与 `parity_vectors.json`、代表性测试（`pytest` / `Vitest`）、CI/CD 工作流、`deploy/k8s/` 与 Helm Chart、公网在线 Demo 链接与截图 | 让面试官直观看到你的工程架构、测试纪律、容器化与 K3s 能力 |
| **私有仓（仅后续新增核心壁垒）** | 高阶 MCTS 搜索权重与调参脚本、反作弊与排位匹配算法、生产密钥与真实域名配置（`overlays/prod/`）、监控告警与运营分析、完整精修前端页面（见下节） | 防止竞争者零成本 `git clone` 并换壳部署 |

> **提示**：在公开仓中直接删除旧文件并不能清除 Git 历史。若决定将某些已存在模块彻底移入私有仓，应新建干净的公开展示快照仓，或仅将**后续新增**的竞争力模块放入私有仓。

### 1.3 前端要不要开源？（务实建议）

- **现实前提**：任何部署到公网的 React/TS 前端都会以 JS/CSS bundle 下发到访客浏览器。**闭源不能让前端代码“绝对不可见”，只能提高直接复制改名的门槛**；真正限制商业抄袭靠的是 **PolyForm Noncommercial 1.0.0** 协议约束。
- **求职视角**：
  - 对多数面试官而言，**一个秒开的公网 Live Demo 远比阅读几万行 React JSX 更有说服力**；
  - 但如果是投递**偏前端 / 全栈岗位**，面试官常会挑 1~2 个代表模块看代码品味（状态流、动画/回放解耦、类型安全、测试）。
- **推荐做法（折中收益最大化）**：
  - **保留公开** 2~3 个最具工程含金量的前端切片：`BattleArenaShell.tsx`（统一零滚动架构）、`useBattlePlayback.ts`（确定性事件流回放）、`frontend/src/battle/engine/`（纯 TS 引擎与 parity 测试）、`index.css` 设计令牌规范说明；
  - **可转私有** 耗费大量精力打磨的**完整业务页面拼装、Neon Sticker 定制美术资源组合、后续新功能前端页面**，对外通过公网 Demo + 截图/录屏展示效果。

---

## 2. 公网部署分期计划

### Phase 0：公网上线前安全与合规清单（约半天，必做）

- [ ] **强随机密钥**：生产环境必须显式配置 `JWT_SECRET` 与 `POSTGRES_PASSWORD`，禁止使用默认开发值。
  - 进度（P3b）：单镜像与 Docker Compose 已强制要求真实 `JWT_SECRET`（compose 插值必填；单镜像 entrypoint 拒绝未设置或等于公开开发回退值的密钥），`deploy/monolith/supervisord.conf` 与 `docker-compose.yml` 也已把账号/好友/PvP/爬塔数据库和 Pokédex 缓存全部指向 `/data`。`POSTGRES_PASSWORD` 仍为待办；`deploy/k8s/` 清单见 Phase 2 缺口清单。
- [ ] **CORS 收敛**：将 `src/server/app.py` 的 `allow_origins=["*"]` 改为读取环境变量 `CORS_ORIGINS`（仅允许正式公网域名）。
- [ ] **基础限流与防滥用**：在 Cloudflare WAF 和/或 Nginx 层配置 `limit_req`（特别是登录/注册、创建对战、高 CPU 请求）。
- [ ] **数据备份**：对 SQLite（账号、队伍、好友、PvP 房间、爬塔记录）设置每日快照备份到 Cloudflare R2 或 S3（免费额度足够）。
- [ ] **合规页脚**：页面保持清晰的非商业粉丝与工程展示说明（无广告、无内购、无付费解锁）。

---

### Phase 1：最小成本公网首发（1 天跑通，月成本约 \$4–\$6）

**目标**：最快速度把 `v1.0.2+` 挂上公网，简历里立刻拥有可点击体验的 HTTPS 网址。

```text
用户 ──HTTPS──▶ Cloudflare (DNS / TLS / WAF / CDN / Brotli)
                     │ (Cloudflare Tunnel 或 443)
                     ▼
             单台 x86 VPS (2 vCPU / 4 GB RAM)
                     │
             Docker 单镜像容器 (ghcr.io/...:v1.0.x)
               ├── Nginx (gzip level 6 · catalog.json -86.6%)
               ├── React SPA + 4,100 静态本地资源
               ├── FastAPI + GZipMiddleware (:8001)
               └── Persistent Volume: /data (SQLite)
```

**关键步骤**：
1. 购买 1 台 `2 vCPU / 4 GB RAM` 的 **`linux/amd64`** VPS（如 Hetzner / 阿里云或腾讯云轻量 / RackNerd；当前镜像仅构建 `linux/amd64`）。
2. 域名接入 Cloudflare：可先用免费 `is-a.dev` 子域，或购买个人域名（约 \$8–\$10/年）。
3. 配置 **Cloudflare Tunnel（`cloudflared`）**：免开公网入站端口、隐藏真实源站 IP、自带 HTTPS 与 DDoS 防护。
4. 在 GitHub 仓库 Secrets 中配置：
   - `JWT_SECRET`（必填，`openssl rand -hex 32` 生成；`.github/workflows/cd-deploy.yml` 已通过 `-e JWT_SECRET` 注入容器。缺少该 secret 时部署会在配置检查阶段明确失败；轮换后已签发的 30 天登录令牌会失效，属预期行为）
   - `DEPLOY_HOST`
   - `DEPLOY_USER`
   - `DEPLOY_SSH_KEY`
   - （可选）`DEPLOY_PORT`、`PRODUCTION_HTTP_PORT`
5. 持久化：容器挂载 `-v pokemon-battle-sim-data:/data`。单镜像在 `deploy/monolith/supervisord.conf` 中通过 `ACCOUNT_DB_PATH=/data/accounts.db`、`FRIENDS_DB_PATH=/data/friends.db`、`PVP_DB_PATH=/data/pvp.db`、`TOWER_DB_PATH=/data/tower.db`、`POKEDEX_CACHE_PATH=/data/.pokemon_battle_sim_pokedex.json` 让账号、好友、PvP 房间、爬塔数据与 Pokédex 缓存全部落在该卷上；`docker-compose.yml` 的 backend 使用同一组路径。重建容器只需保留同一卷与同一 `JWT_SECRET`。
6. 之后每次发布正式版 Release（`v1.x.x`），现有的 `.github/workflows/cd-deploy.yml` 会自动拉取 GHCR 镜像、挂载 `-v pokemon-battle-sim-data:/data` 并执行 `/health` 健康检查。

---

### Phase 2：单节点 K3s 公网生产方案（1–2 天，求职王牌）

**为什么选 K3s 而不是 EKS/GKE？**
- K3s 是 CNCF 认证的完整 Kubernetes 发行版，内存占用仅约 500MB，单台 `2C4G` VPS 即可稳定运行；
- 相比每月 \$100+ 的托管 K8s，单节点 K3s 体现的是**“理解 Kubernetes 架构，同时尊重成本与业务阶段，拒绝过度工程化”**的成熟判断。

```text
用户 ──HTTPS──▶ Cloudflare (CDN / WAF / TLS)
                     │ (Cloudflare Tunnel 或 Traefik 443)
                     ▼
             K3s Traefik Ingress (你的正式域名)
               ├── /api/*  ──▶ Service: backend  (replicas: 1, Recreate)
               │                   ├── Secret: pbs-secret (JWT_SECRET, POSTGRES_PASSWORD, CORS_ORIGINS)
               │                   └── PVC: local-path (挂载 SQLite 目录)
               └── /*      ──▶ Service: frontend (replicas: 2, RollingUpdate, nginx gzip)
```

#### 上线前需补齐的 `deploy/k8s/` 3 个真实缺口

> 状态（P3b）：单镜像与 `docker-compose.yml` 已补齐持久化与必填 `JWT_SECRET`；以下 3 个 `deploy/k8s/` 缺口仍未处理，Phase 2 前需逐项关闭。

1. **为 `backend.yaml` 添加 PersistentVolumeClaim（PVC）**
   - 现状：`deploy/k8s/backend.yaml` 未挂载持久卷，Pod 重启会丢失 SQLite 中的账号、队伍、PvP 和爬塔数据。
   - 动作：新增 `local-path` 持久卷（例如 `5Gi`），并通过环境变量指定 `ACCOUNT_DB_PATH`、`FRIENDS_DB_PATH`、`PVP_DB_PATH`、`TOWER_DB_PATH`、`POKEDEX_CACHE_PATH` 落到挂载目录（如 `/data/`）。
2. **为 `backend.yaml` 注入 Kubernetes `Secret`**
   - 现状：仅挂载 `configMapRef: pbs-config`，未注入敏感环境变量。
   - 动作：从 `pbs-secret` 注入 `JWT_SECRET`、`POSTGRES_PASSWORD`、`CORS_ORIGINS`（切勿提交真实值到 Git）。
3. **固定镜像标签与真实域名 TLS**
   - 现状：`backend.yaml` 使用 `:latest` + `IfNotPresent`，`ingress.yaml` 使用 `pokemon.local`。
   - 动作：改为 `ghcr.io/pokemon-battle-sim-dev/pokemon-battle-sim-backend:v1.x.x`（如转私有仓则配置 `imagePullSecrets`）；`ingress.yaml` 替换为真实域名，并接入 `cert-manager`（Let's Encrypt）或 Cloudflare Tunnel。

#### 可选求职加分项（按时间挑选 1–2 项即可）
- **自动备份 `CronJob`**：每日将 `/data/*.db` 使用 `sqlite3 .backup` 安全快照压缩并上传至 Cloudflare R2 / S3。
- **`NetworkPolicy`**：限制 Postgres / Redis 端口仅允许 `backend` / `pokeapi` Pod 访问。
- **轻量可观测性**：部署 Uptime Kuma 或精简版 Prometheus + Grafana，监控 `/health`（数据库延迟、活跃对战数、请求量、容器内存/CPU）。
- **展示素材**：在 README 与 GitHub Pages 补充 `kubectl get pods,svc,ingress,pvc` 实拍截图与架构说明。

---

### Phase 3：水平扩展演进路线（写进面试方案，有真实流量再做）

当并发增长到单节点瓶颈时，按以下顺序平滑演进（不需要提前花钱）：

1. **外置对战会话状态**：将 `BattleSessionManager` 的内存字典与锁迁入 **Redis**（`deploy/k8s/redis.yaml` 已预留）。
2. **数据库多写升级**：将账号 / 好友 / PvP / 爬塔 SQLite 迁移至 **PostgreSQL**。
3. **无状态多副本与弹性扩缩容**：将 `backend` 从 `replicas: 1` + `strategy: Recreate` 切换为 `RollingUpdate`，接入 **HPA**（基于 CPU/请求数）与 **PodDisruptionBudget（PDB）**。
4. **GitOps 持续交付**（可选）：接入 Argo CD / Flux，自动同步私有 `overlays/prod/` 配置变更。

---

## 3. 成本估算对比

| 方案 | 典型配置 | 月成本估算 | 适用阶段 |
|---|---|---|---|
| **Phase 1：Monolith + Cloudflare** | 2 vCPU / 4 GB VPS + 免费 Cloudflare | **~\$4–\$6** | 首发上线、稳定求职演示 |
| **Phase 2：单节点 K3s + Cloudflare** | 2 vCPU / 4 GB VPS + 免费 Cloudflare / R2 | **~\$5–\$8** | 体现真实 Kubernetes 落地能力 |
| **托管 K8s（EKS / GKE）** | 控制面 + 多节点 + LB | **\$100–\$150+** | 不推荐用于当前个人项目 |

---

## 4. 面试表达要点（可直接用于简历 / 自我介绍）

- **架构权衡**：“我没有盲目上 EKS，而是先通过 Docker 单镜像配合 Cloudflare 验证公网可用性与 CDN/gzip 加速（核心图鉴传输体积下降 86.6%），再迁移到单节点 K3s，完整实践了 Ingress、Secret、PVC、健康探针、资源限制和滚动发布。”
- **有状态服务约束**：“`backend` 当前因内存 `BattleSessionManager` 采用 `replicas: 1` + `Recreate` 防止跨 Pod `404`；并设计了向 Redis 外置会话 + PostgreSQL + HPA 平滑演进的路径。”
- **开源与合规治理**：“项目由两周课程原型独立演进为双引擎全栈平台；在 `v1.0.2` 后采用 Open-Core 策略并切换至 PolyForm Noncommercial 1.0.0，既保护核心投入，又保留架构、测试契约与 K3s 部署资产供技术评审。”
