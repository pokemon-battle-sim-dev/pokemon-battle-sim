# 前后端分离架构升级 — 第一阶段架构审计报告

> 审计日期：2026-11-22
> 审计范围：`app.py`、`src/*.py`、`src/ui/**`、`tests/**`
> 审计原则：只读不改代码，所有结论均基于实际源码核实，不臆测模块职责。

---

## 1. 当前项目架构图

```
┌─────────────────────────────────────────────────────────────────────┐
│  app.py  （Streamlit 入口，纯路由：依据 st.session_state.screen 分发）    │
└───────────────┬─────────────────────────────────────────────────────┘
                │ 调用
                ▼
┌─────────────────────────────────────────────────────────────────────┐
│  src/ui/  （Python UI 层）                                            │
│    screens/landing_screen.py    screens/init_screen.py               │
│    screens/battle_screen.py     screens/battle_log_screen.py         │
│    screens/result_screen.py     screens/developer_screen.py          │
│    presentation.py   components.py   sprites.py   layout.py          │
│    sortable.py       cache.py                                        │
└───┬───────────┬───────────────┬──────────────────┬───────────────────┘
    │ 直接调用   │ 直接调用        │ 直接调用           │ 直接调用
    ▼           ▼               ▼                  ▼
┌─────────┐ ┌──────────┐ ┌──────────────┐ ┌──────────────────────┐
│ src/api │ │src/battle│ │src/battle_   │ │ src/effects.py       │
│ .py     │ │ .py(引擎) │ │ events.py    │ │ src/damage.py        │
│ (数据层) │ └───┬──────┘ └──────┬───────┘ └──────────┬───────────┘
└────┬────┘     │               │                    │
     │          └───────┬───────┴────────────────────┘
     ▼                  ▼
┌────────────────────────────────────────────┐
│  src/models.py（领域模型：Stats/Move/       │
│  PokemonBattleData/BattleState/…）          │
└────────────────────────────────────────────┘
     ▲
     │ 仅 src/api.py 访问外部
     ▼
┌────────────────────────────────────────────┐
│  本地 PokéAPI（http://localhost/api/v2）     │   ← 游戏数据
│  在线 PokéAPI（https://pokeapi.co）          │   ← 精灵图（sprite）
└────────────────────────────────────────────┘
```

**依赖方向小结**（由实读 import 得到）：

| 模块 | 依赖的 src 模块 | 依赖 Streamlit | 依赖网络 |
|---|---|---|---|
| `app.py` | state, ui.* | ✅ | ❌ |
| `ui/screens/*` | battle, effects, damage, models, api, battle_events, ui.* | ✅ | ❌(间接) |
| `ui/cache.py` | api | ✅ | ✅(间接) |
| `ui/presentation.py` | battle_events | ✅ | ❌ |
| `src/battle.py` | damage, effects, battle_events, models | ❌ | ❌ |
| `src/effects.py` | battle_events, models | ❌ | ❌ |
| `src/damage.py` | models | ❌ | ❌ |
| `src/battle_events.py` | （无 src 依赖，仅 stdlib） | ❌ | ❌ |
| `src/models.py` | （无 src 依赖，仅 stdlib） | ❌ | ❌ |
| `src/api.py` | models | ❌ | ✅ |

---

## 2. 核心模块依赖关系

### 2.1 `app.py` 如何调用 UI
- `app.py` 是纯路由层：`init_session()` 初始化会话，然后读 `st.session_state.screen`，按值分发到 `render_landing_screen / render_init_screen / render_battle_screen / render_battle_log_screen / render_developer_screen / render_result_screen`。
- `app.py` **不直接 import 战斗引擎**，但通过 UI screen 间接依赖整个引擎。

### 2.2 UI 如何调用战斗引擎
- `battle_screen.py` 直接 import 引擎的**公开与私有函数**：
  - 公开：`execute_turn`、`apply_end_of_turn_effects`、`LOCKED_COMBO_MOVES`
  - 私有（下划线）：`_perform_attack`、`_apply_entry_hazards`、`_apply_entry_abilities`、`_reset_on_switch_out`
- `init_screen.py` 调用 `set_metronome_move_catalog`（引擎的模块级注入）。
- **关键发现：UI 层复刻了换人回合编排**。`execute_switch_turn` 在引擎中存在，但**只被 `tests/test_switch_mechanics.py` 引用，UI 从未调用**。UI 在 `_perform_manual_switch` 里手写了换人流程（记录 SWITCH_OUT → `_reset_on_switch_out` → 重绑 recorder → 记录 SWITCH_IN → `_apply_entry_hazards` → `_apply_entry_abilities` → `_choose_opponent_move` → `_perform_attack` → `apply_end_of_turn_effects`）。

### 2.3 `src/state.py` 承担什么职责
- 只有两个函数：`init_session()`（补齐缺失的 session key 默认值）与 `reset_game()`（重置战斗数据但保留已建队伍/图鉴缓存）。
- 它是 **Streamlit 会话状态的初始化/重置器**，不是领域层的"战斗状态管理"。真正的战斗状态对象是 `models.BattleState`。

### 2.4 `src/api.py` 是否只负责 PokéAPI 数据访问
**不是**。它混了三类职责：
1. **PokéAPI 数据访问**：`get_pokemon_choices`、`get_move_choices`、`load_pokedex_catalog`、`_parse_move`、`normalize_pokemon_profile`、`get_pokemon_details`（本地 PokéAPI 游戏数据）。
2. **精灵图获取**：`get_pokemon_sprite_image`、`get_pokemon_sprite_thumbnail_image`、`_get_sprite_url`（走**在线** PokéAPI，返回 bytes）。
3. **领域公式（放错层）**：`calculate_battle_stats`、`_compute_max_hp` 是战斗数值公式，却放在了数据访问层。

### 2.5 battle.py / models.py / battle_events.py 之间的依赖
- `battle.py → models.py`（类型）、`battle.py → damage.py / effects.py`（计算/效果）、`battle.py → battle_events.py`（旁路埋点）。
- `effects.py → models.py`、`effects.py → battle_events.py`。
- `damage.py → models.py`。
- `battle_events.py → （无依赖）`、`models.py → （无依赖）`。这两个是当前**最干净**的模块。
- `battle_events.py` 通过**鸭子类型**读取 `PokemonBattleData` 字段（`max_hp`/`name`/`stat_stages`/`status`/`transformed_into`），没有显式 import models，属于隐式契约。

### 2.6 是否存在 UI 直接修改战斗核心状态
**大量存在**。`battle_screen.py` 中：
- 直接改 `BattleState`：`state.player_hp / state.opponent_hp / state.player_idx / state.opponent_idx / state.winner / state.turn_count`。
- 直接改队伍 HP 列表：`player_hps[pi] = state.player_hp` 等。
- 直接改 `PokemonBattleData`：`new_pokemon.side_conditions = old_pokemon.side_conditions`、`new_pokemon.battle_effects = old_pokemon.battle_effects`。
- 直接调用引擎私有函数 `_perform_attack` 完成对手行动。
- **胜负判定逻辑（`_handle_knockouts` 里的 `state.winner = "player"/"opponent"/"draw"`）和替补切换逻辑全部落在 UI 层**，不在引擎内。

---

## 3. 当前前后端耦合问题

按严重程度排序：

| # | 耦合点 | 位置 | 影响 |
|---|---|---|---|
| C1 | **换人回合编排在 UI 层复刻** | `battle_screen._perform_manual_switch` | 引擎有 `execute_switch_turn` 却未被 UI 使用；两套换人逻辑易漂移，API 化时必须二选一 |
| C2 | **胜负判定 + 濒死替补逻辑在 UI 层** | `battle_screen._handle_knockouts` | 引擎 `execute_turn` 不判胜负、不换替补；"完整一回合"的语义被拆在 UI 与引擎两处 |
| C3 | **对手 AI 在 UI 层** | `battle_screen._choose_opponent_move` | 用 `random.choice`，API 后端无法复用它来生成对手行动 |
| C4 | **战斗状态碎片化，无聚合对象** | `BattleState` + `PokemonBattleData` + `player_team_hps` 列表 + `battle_log` + `presentation`，全散在 `st.session_state` | 无法一次序列化/恢复一整场战斗 |
| C5 | **模块级全局可变单例** | `battle._metronome_move_catalog`、`battle_events._active_recorder` | 多请求服务器下会串数据（线程不安全） |
| C6 | **全局 `random` 模块** | `battle.py`/`effects.py`/`damage.py` 全程 `random.*` | 引擎无确定性；服务器并发下不可控；测试靠外部 `random.seed` 兜底 |
| C7 | **数据缓存与 Streamlit 耦合** | `ui/cache.py` 的 `@st.cache_data/@st.cache_resource` | 缓存层无法脱离 Streamlit 复用 |
| C8 | **播放控制器耦合 `st.session_state`** | `ui/presentation.py` | 演出控制逻辑无法给 React 前端复用 |
| C9 | **领域公式混入数据层** | `api.calculate_battle_stats/_compute_max_hp` | 分层不纯，抽服务时需先拆出 |
| C10 | **`battle_events` 隐式依赖 `PokemonBattleData` 字段** | `battle_events.py` 鸭子类型 | 字段改名会静默破坏事件快照，缺显式契约 |

---

## 4. 战斗引擎独立运行的可行性

**结论：核心计算已可独立运行，但尚不是"完整战斗服务"。**

### 4.1 已经独立的部分（✅ 可直接被 API 复用）
- `damage.py`（属性克制/STAB/暴击/能力等级）、`effects.py`（命中判定/异常/能力变化/回合末残血）、`battle.py` 的 `execute_turn`、`apply_end_of_turn_effects`、`_perform_attack`、`_perform_special_status_move` 全程**不 import Streamlit、不 import requests**，只依赖 `models` 与 `random`。
- 现有 `tests/test_battle_mechanics.py`、`test_battle_events.py`、`test_switch_mechanics.py` 等已经**脱离 UI 直接 import 引擎**进行测试，证明引擎可独立实例化运行。

### 4.2 尚不独立的部分（❌ 阻碍"一次调用 = 一回合"）
1. **战斗开始/初始化**：`_start_team_battle`（UI）负责建对手队伍、`reset_for_battle`、注入 reserves、设 `BattleState`。引擎没有"创建一场战斗"的入口。
2. **玩家行动提交**：UI 直接选 `Move` 对象并调用 `execute_turn`，没有统一"提交行动"的门面。
3. **对手行动**：`_choose_opponent_move` 在 UI，引擎不知道对手要出什么。
4. **回合执行顺序**：`execute_turn` 内已实现（先制/速度/戏法空间），✅。
5. **状态变化**：在 `effects.py`/`battle.py`，✅。
6. **战斗结束判定**：引擎有 `is_battle_over(state)`（只看当前在场 HP），但**真正写 `winner` 的是 UI 的 `_handle_knockouts`**，且要考虑整队剩余。二者语义不一致。
7. **濒死换人/替补选择**：换人底层在引擎（`_switch_active`/`_force_switch`/reserves），但"玩家该选谁上场"这一编排在 UI。
8. **特殊机制/变身**：Transform/Imposter/Boss/Dynamax/Tera 逻辑都在引擎 `battle.py` 内，✅；但状态挂在可变 `PokemonBattleData` 上，序列化需额外处理。

**总体判断**：引擎约 **70% 解耦**。剩余 30% 是"回合编排 + 对手 AI + 濒死换人 + 胜负判定 + 全局随机/单例"，集中在 `battle_screen.py` 与模块级全局变量。

---

## 5. Battle Events API 化的改造建议

### 5.1 现状盘点
- 事件类型共 **17 种**（比任务书多 `MOVE_FAILED`）：`move_start / move_hit / move_miss / move_failed / damage / heal / stat_change / status_apply / status_damage / switch_out / switch_in / faint / weather_change / field_change / item_effect / turn_end / battle_end`。
- `BattleEvent` 数据结构：`type` + 语义字段（`actor/target/move/amount/stat/delta/status/text`）+ **权威快照**（双方 `hp/max_hp/name/species/stat_stages/status`）。
- **JSON 可序列化性**：✅ 字段全为 `str/int/dict` 基本类型，快照已 `deepcopy`，无对象引用泄漏；但**没有显式 `to_dict()` 方法，也没有 schema**。
- **动画信息完整性**：✅ 有文案、HP 变化、能力等级、异常；❌ 缺"属性克制倍率（超有效/效果不好）""是否暴击""多段第几下""PP 变化后值"等结构化字段（目前部分只存在于 `text` 字符串里）。
- **回合完整性**：✅ 一次回合内有序（start→hit→damage→…→turn_end→battle_end）；❌ 只覆盖单回合（recorder 每回合 begin/stop），没有"整场战斗事件流"。
- **双模式**：当前 recorder 只在正常速度模式开启；快速模式走 `battle_log` 字符串。即**事件系统目前只服务正常速度模式**。

### 5.2 改造建议（不丢信息、不重写引擎）
1. **为 `BattleEvent` 增加 `to_dict()` / `from_dict()`**（基于 `dataclasses.asdict`），作为 API 序列化契约；并补一个 `BattleActionResult` 聚合对象：`{turn, winner, final_state, events:[BattleEvent]}`。
2. **引入 Pydantic schema 模块**（`schemas/`），在 FastAPI 层做请求/响应校验，而引擎层继续用 dataclass，避免引擎反向依赖 Pydantic。
3. **补齐动画所需结构化字段**（保持向后兼容，新增可选字段）：`effectiveness`、`critical`、`hit_index`、`is_status_move`、`pp_after`。这些在引擎 `_perform_attack` 计算点可顺手采集，**不改变计算**。
4. **把 recorder 从模块级全局改为显式对象**：`begin_recording` 返回 recorder、引擎调用点显式传参（或改为 contextvars），彻底移除 `_active_recorder` 单例，保证服务器并发安全。
5. **快速模式也采集事件**（采集总是开启，由 UI 决定是否逐条渲染）。这样一条代码路径同时服务两种模式，API 也能无条件返回事件流；快速模式只是"不播放"。
6. **增加 `BATTLE_SNAPSHOT` 或把 `final_state` 结构化**：把"整队 HP、天气/场地、双方剩余宝可梦"纳入回合结果，让前端无需反推就能渲染终态。

---

## 6. 推荐的新项目目录结构

> 目标：引擎成为独立、可测试、可被 FastAPI 调用的核心服务；**保留现有 `src/ui` 与本地 PokéAPI**；迁移期用兼容 shim 保证旧 import 不破坏。

```
pokemon-battle-sim/
├── app.py                      # Streamlit 入口（不变，仅改 import 路径）
├── backend/                    # 【新增】FastAPI（第二阶段起）
│   ├── main.py                 # 应用装配
│   ├── routers/
│   │   ├── battle.py           # POST /battle/start, /battle/action, /battle/turn
│   │   └── catalog.py          # GET /pokemon, /move
│   ├── schemas/                # Pydantic：请求/响应/BattleEvent/状态
│   └── services/               # 薄编排层，调 src/core 的 BattleSession
├── src/
│   ├── core/                   # 【新增】引擎核心（从现有文件迁入）
│   │   ├── models.py           # 由 src/models.py 迁入
│   │   ├── damage.py
│   │   ├── effects.py
│   │   ├── battle.py           # 由 src/battle.py 迁入
│   │   ├── events.py           # 由 src/battle_events.py 迁入
│   │   ├── ai.py               # 【新增】对手行动选择（从 battle_screen 抽出）
│   │   └── session.py          # 【新增】BattleSession 聚合（队伍+HP+weather+winner）
│   ├── data/                   # 【新增】数据访问（从 api.py 迁入并拆分）
│   │   ├── pokeapi.py          # 本地 PokéAPI 访问
│   │   ├── sprites.py          # 在线精灵图 bytes
│   │   ├── catalog.py          # normalize/parse move/profile
│   │   └── stats.py            # calculate_battle_stats / _compute_max_hp（从 api 拆出）
│   ├── state.py                # Streamlit 会话默认值（UI 专属，保持）
│   └── ui/                     # 渲染层（保持，仅改 import 路径）
├── tests/                      # 不变 + 新增 core/session/api 测试
└── ...
```

**兼容 shim 策略（关键）**：迁移期保留 `src/battle.py`、`src/models.py`、`src/battle_events.py`、`src/api.py` 作为 **re-export 别名**（`from src.core.battle import *`），使现有 UI 与 364 项测试零改动通过，再逐步切换 import。

---

## 7. 需要修改的文件清单

按迁移阶段归类（"修改"含移动/重导出，不改变战斗逻辑）：

| 阶段 | 文件 | 动作 |
|---|---|---|
| 阶段0（不动） | 全部 | 仅审计，本报告 |
| 阶段1 | `src/battle_events.py` | 加 `to_dict`/`from_dict`；recorder 去全局单例；补动画结构化字段 |
| 阶段1 | `src/battle.py`、`src/effects.py` | recorder 调用点改为显式传参；补 effectiveness/critical 采集（不改计算） |
| 阶段1 | `src/models.py` | 抽 `serialize` 帮助函数（不新增强制依赖） |
| 阶段2 | 新建 `src/core/`、`src/data/` | 迁入 models/damage/effects/battle/events + 拆分 api；保留 shim |
| 阶段2 | 新建 `src/core/session.py`、`src/core/ai.py` | 从 `battle_screen.py` 抽出 `_handle_knockouts`/`_choose_opponent_move` 编排 |
| 阶段2 | `src/ui/screens/battle_screen.py`、`init_screen.py` | 改 import 路径；换人/胜负/AI 改为调用 core |
| 阶段3 | 新建 `backend/**` | FastAPI + Pydantic + 路由 + 服务层 |
| 阶段3 | `requirements.txt` | 增 `fastapi`、`uvicorn`、`pydantic` |
| 阶段4 | `src/ui/cache.py` | 数据缓存改为与 Streamlit 解耦（或新增 core 缓存层，UI 缓存做薄封装） |

---

## 8. 分阶段迁移计划

> 每一阶段都可独立合入、独立回归，且**不破坏现有功能与测试**。

- **阶段 0（当前）**：审计，产出本报告。不改代码。
- **阶段 1 — 事件系统 API 化（低风险，纯增量）**
  - 给 `BattleEvent` 加序列化、去全局 recorder、补动画字段。
  - 产出：`BattleEvent` 可被 FastAPI/Pydantic 直接消费；事件流不丢信息。
- **阶段 2 — 引擎聚合与目录整理（中风险）**
  - 建 `src/core`（BattleSession、AI）与 `src/data`；抽离 UI 里的换人/胜负/AI 编排进 `session.py`/`ai.py`。
  - 用 shim 保证旧 import 兼容。
- **阶段 3 — FastAPI 后端接入（中风险）**
  - `backend/` 起服务，暴露 `start/action/turn/catalog`；复用 `src/core`。
  - 现有 Streamlit 仍直连引擎（两套入口并存）。
- **阶段 4 — 数据层与缓存解耦 + 前端准备（低风险）**
  - 拆出与 Streamlit 无关的缓存；为 React 前端预留 REST 契约。
- **阶段 5 — 前端替换（远期，不在本阶段）**：React + TS 消费 REST API；Python UI 保留为 fallback。

---

## 9. 每个阶段的测试要求与回归风险

| 阶段 | 必跑测试 | 新增测试 | 回归风险 |
|---|---|---|---|
| 阶段1 | 全量 364 项（尤其 `test_battle_events.py`、`test_battle_mode_parity.py`、`test_knockout_flow.py`） | `BattleEvent.to_dict/from_dict` 往返；并发 recorder 隔离 | 低（纯增量，事件快照不变） |
| 阶段2 | 全量 + `test_switch_mechanics.py`、`test_ditto_transform.py`、`test_metronome.py` | `BattleSession` 完整一回合、濒死换人、胜负判定、AI 确定性 | **高**（动编排逻辑；换人/胜负是核心路径） |
| 阶段3 | 全量 + 新增 API 集成测试 | FastAPI 端到端：start→action→turn→result，与旧引擎结果逐字段对齐 | **高**（引入并发、序列化边界；全局 random/单例必须移除） |
| 阶段4 | 全量 + `test_live_pokeapi_*`、`test_sprite_source.py` | 缓存层解耦后命中/失效测试 | 中（缓存行为变化） |

**贯穿性回归原则**：每阶段跑 `pytest -q`（当前基线 `364 passed, 43 skipped, 12 subtests passed`）；重点保证"快速/正常两模式同 seed 结果完全一致"（`test_battle_mode_parity.py`）。

---

## 10. 可能破坏现有功能的高风险位置

1. **`battle_screen._perform_manual_switch`（手写换人）** — 涉及 SWITCH_OUT/IN、入口陷阱、入口特性、对手攻击目标切换；改错会破坏 U-turn/Roar/钉子等机制。
2. **`battle_screen._handle_knockouts`（胜负 + 替补）** — 濒死、双方同倒、最终 FAINT、winner 判定都在此；抽到引擎时若遗漏"最终倒下也记 FAINT"的修复会回归。
3. **`battle.apply_end_of_turn_effects`（约 325 行）** — 汇聚残血/天气/场地/种子/诅咒/灭歌/预知未来/道具/能力衰减等大量效果；任何抽取都可能漏分支。
4. **`battle._perform_attack` / `_perform_special_status_move`** — 核心招式结算，含蓄力/连续/多段/保护/无效化等分支。
5. **Transform 与特殊状态** — `_transform`/`_restore_transform`/`_try_imposter` + `PokemonBattleData.transform_snapshot`；以及 Boss/Dynamax/Tera/Illusion 字段，序列化时极易丢状态或泄漏临时值。
6. **`models.reset_for_battle`** — 复用队伍时必须把战斗态清零；抽状态管理时若少清一个字段会导致"上一局的 PP/异常带到下一局"。
7. **全局 `random` 与两个单例** — `_metronome_move_catalog`、`_active_recorder`；改为注入/contextvar 会改变测试里 `random.seed` 的确定性语义，需逐测试核对。
8. **`api.calculate_battle_stats` / `_compute_max_hp` 拆分** — 公式被 `test_correctness.py`、`test_live_pokeapi_*` 覆盖，移动时必须保持数值逐位一致。
9. **`ui/cache.py` 的 Streamlit 缓存** — 去掉 `@st.cache_data(persist="disk")` 会影响冷启动与本地 PokéAPI 抖动；需等价替换。
10. **`battle_events` 的鸭子类型字段依赖** — 字段改名会静默破坏快照，需补显式契约/类型注解后再动。

---

## 附：一句话结论

> 战斗引擎的**纯计算核心已经具备脱离 UI 独立运行的能力**，当前最大障碍不是算法，而是**"回合编排 + 对手 AI + 濒死换人 + 胜负判定"散落在 UI 层**、以及**模块级全局单例与全局随机数**。API 化应先做"事件序列化 + 去全局状态 + 抽离编排"三步，再引入 FastAPI，全程保持现有 Python UI 与 364 项测试绿灯。
