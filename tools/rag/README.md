# RAG 语义检索工具

`tools/rag/rag.py` 是一个**本地开发工具**（不是产品代码），用于给仓库文本建语义索引并按自然语言检索相关片段。只依赖 Python 标准库 + `numpy`，不需要安装 `requests`、faiss 或任何模型框架；向量推理全部在 DKU（昆山杜克大学）的 aichat 平台完成。

## 当前状态（2026-12-21 实测）

**不能宣称线上全链路可用：真实 DKU 凭据被拒（HTTP 401），本机无法完成真实建索引；重排端点在该平台也尚未找到。**

| 检查项 | 结果 |
| --- | --- |
| 端点可达 | ✅ `https://aichat.dukekunshan.edu.cn` 可访问，`/api/version` 返回 Open WebUI `0.14.0` |
| 平台调用格式 | ✅ `/openapi.json` 明确声明 `POST /api/embeddings`（以及 `/api/v1/embeddings`）为 OpenAI 兼容格式：Bearer 认证，请求 `{model, input}`，响应 `data[].embedding` |
| 真实 API key | ❌ 注册表 `HKCU\Environment\DKU_API_Key` 存在（51 字符、`sk-` 前缀），但 Bearer / 裸 Authorization / X-API-Key 三种认证方式调用 `/api/embeddings`、`/api/v1/embeddings`、`/api/models`、`/api/v1/models` 均返回 **HTTP 401**。该 key 的 48 位十六进制主体也不符合 DKU 当前 Open WebUI `0.14.0` 生成的 `sk-`+32 位十六进制格式（详见下文「认证变体排查」） |
| 真实 embedding | ❌ 因 401 未能验证 `Qwen3-Embedding-8B`（4096 维）在账号下是否可用 |
| 真实 rerank | ❌ DKU OpenAPI 中没有重排/打分路径；`/v1/rerank`、`/api/rerank`、`/api/v1/rerank`、`/rerank` 均返回 HTTP 405。Open WebUI 本身不公开重排路由，需要独立的重排服务（见下文） |
| 离线 mock 验证 | ✅ `test_rag.py` 8 个用例全部通过（本地 HTTP 测试服务按同样的 HTTP 契约模拟 4096 维 embedding 与 rerank，**不代表真实模型验证**） |
| `list` 无索引输出 | ✅ 显示 `embed_model: Qwen3-Embedding-8B`、`dim: 4096`、`index: not found`、`chunks: 0`（真实建索引前 chunk 数为 0 是真实的，不是伪造） |

### 卡点与恢复办法

1. **凭据**：请登录 DKU aichat（`https://aichat.dukekunshan.edu.cn`）网页端，在 `Settings > Profile > API keys` 重新创建/复制当前实例签发的 key（Open WebUI 0.14.0 应为 **35 字符**：`sk-` + 32 位十六进制），替换用户环境变量 `DKU_API_Key`（或注册表 `HKCU\Environment\DKU_API_Key`），重开终端/DSH 后再执行下方「真实索引」。如果组织要求轮换已暴露的 key，请先轮换。当前注册表里的 51 字符 key 被服务端判定无效（见下文）。
2. **重排服务**：DKU aichat 当前没有重排 API。可选方案：
   - 不配置重排：`query` 默认退化为纯 embedding 稠密检索，并在 stderr 给出警告（`reranked: false`）。
   - 自备兼容契约的重排服务后设置 `DKU_RERANK_URL`（见「接入重排器」）。embedding 和 rerank 两个模型名分别写死为 `Qwen3-Embedding-8B` / `Qwen3-Reranker-8B`；如果外部重排服务使用别的模型名，需要改 `rag.py` 中的 `RERANK_MODEL`。
3. 在凭据有效前，**不要**提交 `tools/rag/store/index.json` 或宣称已有真实语义检索结果。索引文件已被 `.gitignore` 忽略。

## 环境

- Windows PowerShell，工作目录为仓库根目录。
- 已验证的解释器：DSH 自带 Python 3.12.14（`D:\Program Files\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\python\python.exe`），`numpy 2.3.5`。下面的 `python` 请替换成你的带 numpy 的 Python；本机 PATH 上的 `python` 是另一个 miniconda，未用它验证。
- API key 读取顺序：`DKU_API_Key` 环境变量 → Windows 注册表 `HKCU\Environment\DKU_API_Key`。key 只放在 `Authorization: Bearer ...` 请求头里，不写入索引、不打印。
- urllib 默认直连 DKU 主机（不读取 Windows 系统代理，避免本机代理把 DKU 请求拦成 403）。确实需要代理时显式设置 `HTTPS_PROXY`/`HTTP_PROXY`，或设置 `DKU_RAG_PROXY` 指定代理 URL。

## 常用命令

全局选项（`--store`、`--base-url`、`--rerank-url`、`--timeout`、`--batch-size`）要写在子命令**之前**。

```powershell
$py = 'D:\Program Files\DeepSeek Harness\resources\runtime\primary-runtime\dependencies\python\python.exe'

# 1) 查看索引元数据（不访问网络，不需要 key）
& $py tools/rag/rag.py list

# 2) 建索引（写 tools/rag/store/index.json；每次全量重建，成功时原子替换）
& $py tools/rag/rag.py index backend docs README.md

# 3) 语义检索（前 5 条）
& $py tools/rag/rag.py query "battle turn order and speed" -k 5
& $py tools/rag/rag.py search "battle turn order and speed" -k 5   # search 是 query 的别名

# 机器可读输出
& $py tools/rag/rag.py query "damage formula" -k 3 --json

# 跳过重排器（即使配置了 DKU_RERANK_URL）
& $py tools/rag/rag.py query "damage formula" -k 3 --no-rerank

# 自定义索引位置 / 单次测试
& $py tools/rag/rag.py --store .rag/index.json index docs
& $py tools/rag/rag.py index docs --max-chars 2000 --overlap-chars 200
```

`index` 接受一个或多个文件/目录；目录递归扫描，跳过 `.git`、`.agent-teams`、`.workbuddy`、`.tools`、`node_modules`、`dist`、`build`、`__pycache__`、虚拟环境等目录，跳过 lockfile、`.min.js`/`.min.css`/`.map` 以及大于 1.5 MB 的文件。目录内按扩展名只收文本/代码/Markdown/JSON 等（显式传入的文件会尝试读取，含 NUL 字节视为二进制跳过），本工具的索引文件即使被显式传入也会被排除。建索引需要能读取 DKU key，且服务端返回严格 4096 维向量；维度不符、无可用文件、空索引或任何 API 错误都会失败退出（退出码 2），不会写出半成品索引。

`query` 的流程：问题 → embedding → 与索引内 L2 归一化向量做余弦相似度 → 取 `--candidates` 个候选 → 若配置了重排器则用 `Qwen3-Reranker-8B` 重排 → 输出前 `--top-k` 条（默认 8，候选默认 24）。结果包含路径、起止行号、片段文本、稠密分数，以及重排后的分数（若执行了重排）。

`list` 在索引存在时打印 `embed_model`、`rerank_model`、`dim`、创建时间、源文件数、chunk 数、索引路径；索引不存在时仍然打印期望的模型/维度，并明确显示 `index: not found` 和 `chunks: 0`。

## 接入重排器

DKU 主机没有重排路由时，设置 `DKU_RERANK_URL` 指向一个兼容以下契约的服务：

```http
POST <DKU_RERANK_URL>
Authorization: Bearer <DKU_API_Key>
Content-Type: application/json

{"model":"Qwen3-Reranker-8B","query":"...","documents":["...", "..."],"top_n":3}
```

响应支持 `results: [{index, relevance_score}]`（Open WebUI external reranker / Jina 风格；也兼容 `score` 字段）。重排请求失败（网络、HTTP 状态、响应格式）时命令会报错退出，不会悄悄当作已重排。未设置 `DKU_RERANK_URL` 时，`query` 会继续返回稠密检索结果并在 stderr 提示 `reranked with ... rerank and returning dense retrieval results`；`--json` 中 `reranked: false`、`rerank_model: null`。

## 环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `DKU_API_Key` | 回退读注册表 `HKCU\Environment\DKU_API_Key` | Bearer token |
| `DKU_RAG_BASE_URL` | `https://aichat.dukekunshan.edu.cn` | DKU 基础地址（`--base-url` 优先） |
| `DKU_EMBED_URL` | 空（用 `<base>/api/embeddings`） | 覆盖完整 embedding URL（`--base-url` 不覆盖它时生效） |
| `DKU_RERANK_URL` | 空（仅稠密检索） | 完整重排 URL（`--rerank-url` 优先） |
| `DKU_RAG_STORE` | `tools/rag/store/index.json` | 索引文件路径（`--store` 优先） |
| `DKU_RAG_TIMEOUT` | `120` 秒 | 单次请求超时（`--timeout` 优先） |
| `DKU_RAG_BATCH_SIZE` | `8` | 每次 embedding 请求的片段数（`--batch-size` 优先） |
| `DKU_RAG_MAX_CHARS` / `DKU_RAG_OVERLAP_CHARS` | `3000` / `300` | 切片最大字符数 / 重叠字符数（对应 index 选项优先） |
| `DKU_RAG_PROXY` | 空 | 显式代理 URL；为空时直连（不继承系统代理） |

## 测试与验证记录

### 离线契约测试（可复现，不依赖网络/key）

```powershell
& $py tools/rag/test_rag.py
# Ran 8 tests ... OK
```

覆盖：建索引 → `list` → 检索的完整 CLI 往返（mock 服务接收 `/api/embeddings` 与 `/v1/rerank`，校验 Bearer 认证、模型名、4096 维、重排顺序、索引不含 key）、无重排 URL 时警告并返回稠密结果、`--no-rerank` 跳过已配置重排器、错误 key 返回 HTTP 401 且不泄漏 key、无索引时 `list` 报 0 chunks、切片长度上限/行号/重叠、超长单行切分、纯空白输入。

### 真实端点探测（2026-12-21）

```text
GET  https://aichat.dukekunshan.edu.cn/api/version
     -> {"version":"0.14.0","deployment_id":""}
GET  .../openapi.json -> 有 POST /api/embeddings、POST /api/v1/embeddings（Bearer）
POST .../api/embeddings     (真实 key) -> HTTP 401 expired or invalid token
POST .../api/v1/embeddings  (真实 key) -> HTTP 401 expired or invalid token
POST .../v1/rerank          -> HTTP 405（/api/rerank、/api/v1/rerank、/rerank 同为 405）
```

结论：HTTP 契约与工具实现一致，**真实索引/真实检索因 key 401 未验证**；修复 key 后重新运行 `index` 和 `query` 并记录结果即可完成线上验收。若模型在有效 key 下不可用，错误信息会直接显示服务端 HTTP 状态与响应摘要。

### 认证变体排查（2026-12-21）

**key 来源精确比对（只展示脱敏信息）：**

- 当前 DSH/PowerShell 进程环境 `os.environ` 中**没有** `DKU_API_Key`；`rag.py` 因而回退读取注册表。
- `HKCU\Environment\DKU_API_Key`：`REG_SZ`，长度 **51**，`sk-7f…bd51`，`sha256` 前 12 位 `711ad564de9f`；`sk-` 后为 **48 位小写十六进制字符**；纯 ASCII；无首尾空白、无换行、无引号、无内部空白。`HKCU\Environment` 中没有其他 DKU key。
- 服务端为 Open WebUI `0.14.0`。其 `v0.14.0` 源码 [`create_api_key()`](https://raw.githubusercontent.com/open-webui/open-webui/v0.14.0/backend/open_webui/utils/auth.py) 为 `key = str(uuid.uuid4()).replace('-', ''); return f'sk-{key}'`，即 **`sk-` + 32 位十六进制 = 35 字符**；[Open WebUI API Keys 文档](https://docs.openwebui.com/features/authentication-access/api-keys/)也写明密钥格式为 `sk-` 后跟 32 个十六进制字符。注册表中的 51 字符值**不是该版本实例新生成密钥的格式**（可能是旧版本/其他服务/其他平台的 key，或复制错值）。

**6 个认证头 × 路径组合（body 均为 `{"model":"Qwen3-Embedding-8B","input":"test"}`，直连不复用代理、不跟随重定向；`<key>` 为上述注册表值，已脱敏）：**

| 请求头 | `POST /api/v1/embeddings` | `POST /api/embeddings` |
| --- | --- | --- |
| `Authorization: Bearer <key>` | **401** `{"detail":"Your session has expired or the token is invalid. Please sign in again."}` | **401** `{"detail":"Your session has expired or the token is invalid. Please sign in again."}` |
| `Authorization: <key>`（无 Bearer） | **401** `{"detail":"Not authenticated"}` | **401** `{"detail":"Not authenticated"}` |
| `X-API-Key: <key>` | **401** `{"detail":"Your session has expired or the token is invalid. Please sign in again."}` | **401** `{"detail":"Your session has expired or the token is invalid. Please sign in again."}` |

补充：`GET /api/models`、`/api/v1/models` 在三种认证头下也分别返回同样的 `invalid token` / `Not authenticated` / `invalid token` 401；加浏览器 UA、Origin、Referer 后 Bearer 仍 401；`GET /health` 与 `GET /api/config` 无认证均 200（Open WebUI 0.14.0，OIDC `Duke NetID`）。响应无 `WWW-Authenticate` / `Location`，均为 JSON 401。

**结论：** Bearer 与 `X-API-Key` 都被 Open WebUI 当作 API key 处理，但服务端查不到该 key、直接 401（`invalid token`）；不是“需要网页 JWT”的提示，也不是 header 大小写/拼写问题。按 Open WebUI 0.14.0 的认证逻辑，若 key 本身有效但 API Keys 总开关关闭或权限不足，应返回 **403** 而不是 401；当前所有 key 端点都在凭据查找阶段被拒。因此最可能原因是**注册表里的这个 `sk-…` 值不是 DKU aichat 当前实例签发的有效 API key**（长度与当前版本签发格式不符），而不是 embedding 权限/模型配置问题（后者需先通过认证才会暴露）。需用户在 DKU 网页端重新生成 key（应为 `sk-`+32 hex，35 字符）并替换注册表/环境变量后重试。

## 文件

- `tools/rag/rag.py`：唯一实现文件（CLI、API 客户端、切片、索引读写、检索/重排）。
- `tools/rag/test_rag.py`：离线测试（本地 mock HTTP 服务）。
- `tools/rag/README.md`：本说明。
- `tools/rag/store/index.json`：运行 `index` 后生成，已忽略，不入库。
