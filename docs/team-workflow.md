# 团队协作工作流

本文档固化本项目在「frontend-quality-polish」阶段实际使用的多成员协作方式：谁做什么、任务怎么分、PR/CI 怎么走、什么时候必须停、以及如何避免成员空转和成本浪费。它是对 [CONTRIBUTING.md](../CONTRIBUTING.md) 中 GitHub Flow 的团队内补充，不改变项目对外的贡献流程。

> 最新调度、QA lane、PR/auto-merge 触发器、清理和度量规则见 [team-scheduling.md](team-scheduling.md)。两文冲突时以 team-scheduling.md 为准。

## 1. 角色分工

| 角色 | 职责 | 典型产出 |
|---|---|---|
| **captain** | 统筹目标与拆任务、写精确 spec、评审与合并决策、处理阻塞和接管 | 任务列表、评审意见、最终交付 |
| **restyler** | 前端页面重构：把现有页面迁到 Tailwind 设计令牌体系（团队构建器、图鉴、对战、账号等） | 页面/组件改动、构建通过 |
| **backend** | 后端与数据：账号 API、PokeAPI 数据落地、静态目录与资源同步 | `src/server/*`、`src/api.py`、数据脚本与测试 |
| **tester** | 自动化测试：后端 pytest、前端 Vitest，补边界用例与回归 | 测试文件、测试报告 |
| **verifier** | 独立 QA：运行构建/测试、在真实浏览器核对页面与交互，确认验收项 | QA 报告、复现步骤 |
| **ux-reviewer** | 体验评审：对照参考站检查视觉一致性、可用性、响应式与可访问性 | 体验问题清单（含严重级别） |
| **researcher** | 调研：参考产品、依赖与方案可行性，给事实依据而非猜测 | 调研结论、方案对比 |
| **toolsmith** | 工具与脚本：截图/审计脚本、指标脚本、发布辅助工具 | 可复用脚本与用法说明 |
| **docs-writer** | 文档：README、CHANGELOG、`docs/*.md`、PR 描述，确保与代码一致 | 文档提交（只改文档类文件） |

角色可以兼任，但同一时间一名成员只认领一个未完成任务；实现者不批准自己的实现。

## 2. 任务分配与升级

- **轻任务用便宜模型**：只读调研、文档、QA/验证、简单且边界清晰的实现，交给运行在 DeepSeek Flash 上的成员，控制成本。
- **复杂实现先给精确 spec**：captain 写明要改的文件/范围、要用的设计令牌或接口约定、禁区（例如不要动别人正在改的文件）、验收标准和验证命令；成员按 spec 执行，不自行扩大范围。
- **卡住才升级**：成员遇到 spec 不明确、跨文件冲突、反复验证失败或超时，带着「已尝试什么、证据是什么、卡在哪」回报 captain，由 captain 接管或重拆任务；不要自行绕路改产品逻辑。
- **Just-in-time 任务生成**：每个就绪 PR 最多只建 1 个当前 QA 任务；不要提前铺 QA 长链。PR 未 ready、有冲突、SHA 变化或 label 已移除时都不应创建 QA。修复后复用/新建一条绑定新 SHA 的 QA，不要 cancel 旧链再重建。
- **共享 worktree 纪律**：只提交自己改的具体文件，`git add <file> ...`，严禁 `git add -A`（工作区里有 tester 等留下的无关未跟踪文件）。不碰不属于本次任务的文件；后端 `src/server/*.py` 由 backend 修改期间，docs 只把路由 docstring 缺口记入待办，不直接改。

## 3. PR 与 CI

- **一功能一分支一 PR**：从 `origin/main` 切短生命周期分支，改动聚焦，PR 描述写清「改了什么、为什么、如何验证、是否还有待办」。
- **小改动合并**：同一主题的零散小修/文档调整合并到少量 PR，减少重复触发 CI 的次数。
- **全绿 auto-merge**：`auto-merge.yml` 在 `workflow_run`（Docker build & CD verify completed）或 `pull_request` 的 `labeled`/`unlabeled` 上触发；先等 5 分钟补齐必需检查，再按当前 head SHA 要求全部 required checks SUCCESS、mergeStateStatus MERGEABLE/CLEAN、无 opt-out label，然后 squash `--delete-branch`。`workflow_dispatch` 可带 `pr_number`/`dry_run` 手动重评。
- **分支卫生**：新分支一推送，`auto-pr.yml` 自动开 draft PR；若同一 head SHA 已有 MERGED/CLOSED PR，则跳过并尝试删除残留远程分支，杜绝重复 PR。成员完成后标记 **ready for review**。`branch-hygiene.yml` 每 6 小时兜底清理「PR 已合并/关闭但仍残留」的远程分支（保留 `main` 与 `archive/*`）。所有 PR base 必须是 `main`，禁止堆叠 feature branch；合并后立即执行 `python scripts/cleanup_worktrees.py`（见 team-scheduling.md）。
- **有问题继续改**：同一分支上补提交直到 CI 全绿，不另起重复 PR；合并后再动别的分支前先同步 `main`，减少冲突（多人同改 README 等文件时由后合并者 rebase 解决）。
- **本地优先验证**：能本地跑的验证先跑（`npm run build`、`npm test`、定向 `pytest`），再交给 CI 兜底；CI 负责最终把关。

## 4. 截止时间与成本

- **08:30 硬停**：到点后不再开启新任务或大规模改动，只做在途 PR 的收尾。
- **08:20 检查点**：检查每个在途 PR 的 CI/合并状态，确认已交付或明确交接，把未完成事项写进任务输出与报告。
- **18:00 低谷续跑**：白天/低谷时段不持续烧调用；到 18:00 之后按计划恢复未完成的工作（已有分支/PR 可直接续跑）。
- **预算约 ¥2/小时**：成员优先用低成本模型；captain 只做统筹与评审；避免用高成本模型做只读扫描、文档搬运或重复验证。写文档、调研等可离线完成的轻任务不应占用昂贵额度。

## 5. 减少空转

- **交付即查状态**：推送或开 PR 后立即查看一次 CI/PR 状态，把结果写进报告即可，不守着轮询。
- **不轮询空等**：等待依赖任务时由调度/消息唤醒，不用循环查询或睡眠等待；依赖有缺口时明确说明并继续其他可独立推进的工作。
- **独立任务并行**：互不重叠的任务（前端 restyle、后端账号/PokeAPI、测试、文档、体验评审）同时派发；有文件级冲突风险的任务串行或错开范围。
- **一次报告到位**：完成或失败时用一条消息向 captain 汇报任务 id、attempt、改动文件、验证证据与待办，不发无新信息的确认消息。

## 6. 角色 → 推荐 skill 映射

成员可用 `skill` 工具按名称加载对应 skill，提升效率与效果；**以后新任务的 description 首行写「先 load skill X」**，成员领到任务后据此加载对应 skill，再开始执行。

| 角色 | 推荐 skill |
|---|---|
| **restyler**（前端） | `ui-ux-governance`、`verification-before-completion`、`ego-browser` |
| **verifier**（QA） | `verification-before-completion`、`ego-browser`、`ui-ux-governance` |
| **researcher**（调研） | `brainstorming`、`first-principles-review` |
| **tester**（测试） | `test-driven-development`、`systematic-debugging`、`verification-before-completion` |
| **backend**（后端） | `systematic-debugging`、`test-driven-development`、`verification-before-completion`、`diagnose-windows-sandbox-acl` |
| **ux-reviewer**（体验） | `ui-ux-governance`、`ego-browser`、`brainstorming` |
| **toolsmith**（工具） | `dsh-doc`、`writing-skills`、`systematic-debugging` |
| **docs-writer**（文档） | `recording-architecture-decisions`、`establishing-project-context`、`writing-plans` |
| **captain**（统筹） | `verification-before-completion`、`requesting-code-review`、`dispatching-parallel-agents`、`long-task-continuation` |

多角色兼任时取并集；与当前任务无关的 skill 不必加载，避免无谓开销。

## 7. 交付检查单

- [ ] 改动只落在本任务范围内，未触碰他人正在编辑的文件
- [ ] 本地验证命令已运行并记录结果（构建、测试或文档链接检查）
- [ ] 文档描述与当前代码一致，未把未合并的能力写成既有事实
- [ ] 改动文件已显式 `git add`，分支已推送，PR 已创建（base=`main`）
- [ ] 任务输出包含 PR 链接、改动文件列表、待办事项
- [ ] PR base 为 `main`，非堆叠；视觉改动在 PR 打开时即加 `needs-visual-qa`
- [ ] PR body 带自检/浏览器证据（命令、结果、截图、已知限制）；未就绪不请求 QA
- [ ] QA 任务绑定当前 head SHA，且仅在 MERGEABLE/CLEAN、8/8 checks 绿、ready 时创建
- [ ] 合并后清理对应 worktree / 本地分支 / 远程引用（`scripts/cleanup_worktrees.py`）
- [ ] 已向 captain 发送完成/失败报告后进入空闲

## 8. 文档待办

- **FastAPI 路由 docstring / OpenAPI 描述**：`src/server/routes/*.py` 的路由说明目前仍偏简略；因 backend 正在修改 `src/server/*.py`，文档成员暂不改动这些文件。待后端改动稳定后，由 backend 或 docs-writer 在独立分支补齐各路由 docstring、响应示例与错误码说明，并同步 `docs/api/`。
- **新增页面截图**：README 的 Product Preview 仍是设计系统改版前的截图；待前端 restyle 与浏览器验证完成后统一重拍（含 Type Chart、引导、旅程徽章、账号页）。
- **`ARCHITECTURE.md` / `DEPLOYMENT.md` 的深度同步**：README 已更新设计系统、账号系统与全量图鉴事实；架构与部署文档中更细的模块图、环境变量（`JWT_SECRET`、`ACCOUNT_DB_PATH`、`POKEAPI_BASE_URL`）说明可在后续文档任务中补充。
