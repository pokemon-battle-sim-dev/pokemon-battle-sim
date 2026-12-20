# RAG 语义检索工具

`tools/rag/rag.py` 是一个**本地开发工具**（不是产品代码），用于给仓库文本建语义索引并按自然语言检索相关片段。只依赖 Python 标准库 + `numpy`，不需要安装 `requests`、faiss 或任何模型框架；向量推理全部在 DKU（昆山杜克大学）aichat 平台的 **OpenAI 兼容网关（端口 3443）** 完成。

## 当前状态（2026-12-21 实测通过）

**真实全链路可用：建索引 + 稠密检索 + 重排均已在本机跑通。**

| 检查项 | 结果 |
| --- | --- |
| 端点可达 | ✅ `https://aichat.dukekunshan.edu.cn:3443` OpenAI 兼容网关，`GET /v1/models` 返回完整模型列表 |
| 真实 API key | ✅ 注册表 `HKCU\Environment\DKU_API_Key`（`sk-` 前缀）在 3443 网关有效（Bearer 认证） |
| 真实 embedding | ✅ `POST /v1/embeddings`（`Qwen3-Embedding-8B`）→ 200，4096 维 |
| 真实 rerank | ✅ `POST /v1/rerank`（`Qwen3-Reranker-8B`）→ 200，`results:[{index,relevance_score}]` |
| 真实建索引 | ✅ `index src tests tools scripts docs frontend/src ...` → **325 文件 / 1095 chunks** |
| 真实检索 | ✅ `query "How does the battle engine resolve a turn?"` 返回重排后的相关片段（首条 `ARCHITECTURE.md:242-312`） |
| 离线 mock 验证 | ✅ `test_rag.py` 47 个用例全部通过（本地 HTTP 测试服务按同样的 HTTP 契约模拟 4096 维 embedding 与 rerank） |

### 端口说明（重要，曾误判）

- **端口 3443** = DKU 的 OpenAI 兼容网关，鉴权用 51 字符 `sk-` key（本仓库默认，已配置好）。
- **端口 443** = Open WebUI 网页端，签发的 key 是 `sk-`+32 hex（35 字符），与 3443 网关的 key 不是一回事。早期 401 排查误把 443 当成唯一端点，结论「key 无效需重新生成」是**错误**的——正确做法是改用 3443 网关。

## 环境

- Windows PowerShell，工作目录为仓库根目录。
- 任一带 `numpy` 的 Python 均可（本机实测 Python 3.14.7 + numpy 2.5.4；DSH 自带 Python 3.12.14 + numpy 2.3.5 亦可）。下面的 `python` 请替换成你的带 numpy 的 Python。
- API key 读取顺序：`DKU_API_Key` 环境变量 → Windows 注册表 `HKCU\Environment\DKU_API_Key`。key 只放在 `Authorization: Bearer ...` 请求头里，不写入索引、不打印。
- urllib 默认直连 DKU 主机（不读取 Windows 系统代理，避免本机代理把 DKU 请求拦成 403）。确实需要代理时显式设置 `HTTPS_PROXY`/`HTTP_PROXY`，或设置 `DKU_RAG_PROXY` 指定代理 URL。

## 常用命令

全局选项（`--store`、`--base-url`、`--rerank-url`、`--timeout`、`--batch-size`）要写在子命令**之前**。

```powershell
# 1) 查看索引元数据（不访问网络，不需要 key）
python tools/rag/rag.py list

# 2) 建索引（写 tools/rag/store/index.json；每次全量重建，成功时原子替换）
python tools/rag/rag.py index src tests tools scripts docs frontend/src README.md

# 3) 语义检索（前 5 条，默认走重排）
python tools/rag/rag.py query "battle turn order and speed" -k 5
python tools/rag/rag.py search "battle turn order and speed" -k 5   # search 是 query 的别名

# 机器可读输出
python tools/rag/rag.py query "damage formula" -k 3 --json

# 跳过重排器（纯稠密检索）
python tools/rag/rag.py query "damage formula" -k 3 --no-rerank

# 自定义索引位置 / 单次测试
python tools/rag/rag.py --store .rag/index.json index docs
python tools/rag/rag.py index docs --max-chars 2000 --overlap-chars 200
```

`index` 接受一个或多个文件/目录；目录递归扫描，跳过 `.git`、`.agent-teams`、`.workbuddy`、`.tools`、`node_modules`、`dist`、`build`、`__pycache__`、虚拟环境等目录，跳过 lockfile、`.min.js`/`.min.css`/`.map` 以及大于 1.5 MB 的文件。目录内按扩展名只收文本/代码/Markdown/JSON 等（显式传入的文件会尝试读取，含 NUL 字节视为二进制跳过），本工具的索引文件即使被显式传入也会被排除。建索引需要能读取 DKU key，且服务端返回严格 4096 维向量；维度不符、无可用文件、空索引或任何 API 错误都会失败退出（退出码 2），不会写出半成品索引。

`query` 的流程：问题 → embedding → 与索引内 L2 归一化向量做余弦相似度 → 取 `--candidates` 个候选 → 若配置了重排器则用 `Qwen3-Reranker-8B` 重排 → 输出前 `--top-k` 条（默认 8，候选默认 24）。结果包含路径、起止行号、片段文本、稠密分数，以及重排后的分数（若执行了重排）。

`list` 在索引存在时打印 `embed_model`、`rerank_model`、`dim`、创建时间、源文件数、chunk 数、索引路径；索引不存在时仍然打印期望的模型/维度，并明确显示 `index: not found` 和 `chunks: 0`。

## 环境变量

| 变量 | 默认值 | 作用 |
| --- | --- | --- |
| `DKU_API_Key` | 回退读注册表 `HKCU\Environment\DKU_API_Key` | Bearer token |
| `DKU_RAG_BASE_URL` | `https://aichat.dukekunshan.edu.cn:3443` | DKU OpenAI 兼容网关基础地址（`--base-url` 优先） |
| `DKU_EMBED_URL` | 空（用 `<base>/v1/embeddings`） | 覆盖完整 embedding URL（`--base-url` 不覆盖它时生效） |
| `DKU_RERANK_URL` | 空（用 `<base>/v1/rerank`） | 覆盖完整重排 URL（`--rerank-url` 优先） |
| `DKU_RAG_STORE` | `tools/rag/store/index.json` | 索引文件路径（`--store` 优先） |
| `DKU_RAG_TIMEOUT` | `120` 秒 | 单次请求超时（`--timeout` 优先） |
| `DKU_RAG_BATCH_SIZE` | `8` | 每次 embedding 请求的片段数（`--batch-size` 优先） |
| `DKU_RAG_MAX_CHARS` / `DKU_RAG_OVERLAP_CHARS` | `3000` / `300` | 切片最大字符数 / 重叠字符数（对应 index 选项优先） |
| `DKU_RAG_PROXY` | 空 | 显式代理 URL；为空时直连（不继承系统代理） |

## 测试与验证记录

### 离线契约测试（可复现，不依赖网络/key）

```powershell
python tools/rag/test_rag.py
# Ran 47 tests ... OK
```

覆盖：建索引 → `list` → 检索的完整 CLI 往返（mock 服务接收 `/v1/embeddings` 与 `/v1/rerank`，校验 Bearer 认证、模型名、4096 维、重排顺序、索引不含 key）；默认重排器与 `--no-rerank`、稠密回退；`--no-rerank` 跳过已配置重排器、错误 key 返回 HTTP 401 且不泄漏 key、无索引时 `list` 报 0 chunks、切片长度上限/行号/重叠、超长单行切分、纯空白输入。

### 真实端点探测（2026-12-21，端口 3443 网关）

```text
GET  https://aichat.dukekunshan.edu.cn:3443/v1/models
     -> 200，完整模型列表（Qwen3-Embedding-8B / Qwen3-Reranker-8B / gpt-5.4 等）
POST .../v1/embeddings  {model:"Qwen3-Embedding-8B", input:[...]}
     -> 200，data[].embedding 4096 维（列表输入返回 N 条向量）
POST .../v1/rerank      {model:"Qwen3-Reranker-8B", query, documents}
     -> 200，results:[{index, relevance_score}]
POST .../v1/chat/completions {model:"gpt-5.4", ...}
     -> 200
```

结论：端口 3443 的 OpenAI 兼容网关完整提供 embedding + rerank + chat，与工具实现的契约一致，真实索引（325 文件 / 1095 chunks）与真实检索均已验证通过。

### 401 误判说明（历史）

早期（2026-12-20）在**端口 443**（Open WebUI 网页端）用同一 51 字符 key 调用 `/api/embeddings`、`/api/v1/embeddings`、`/api/models` 均返回 HTTP 401，据此得出「key 无效需重新生成 35 字符 key」的错误结论。实际根因是**端点选错**：443 是 Open WebUI 网页端（35 字符 key），3443 才是该 51 字符 key 对应的 OpenAI 兼容网关。改用 3443 后一切正常，key 无需更换。

## 文件

- `tools/rag/rag.py`：唯一实现文件（CLI、API 客户端、切片、索引读写、检索/重排）。
- `tools/rag/test_rag.py`：离线测试（本地 mock HTTP 服务）。
- `tools/rag/README.md`：本说明。
- `tools/rag/store/index.json`：运行 `index` 后生成，已忽略，不入库。
