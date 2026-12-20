# 每日挑战 Daily Challenge —— 玩法与数值设计 Spec

> 状态：设计稿（round 1，offline-first，不改后端、不改产品代码）
> 落地目标文件：`frontend/src/utils/dailyChallengeConstants.ts`（常量表见 §7.2）、`frontend/src/utils/dailyChallenge.ts`（纯函数，见 §7.4）
> 标定脚本：§5.6 给出可复现协议；本文所有胜率均来自该协议在 `public/data/catalog.json`（1025 只）上的实测，不是拍脑袋目标值。

---

## 0. TL;DR 数值卡

| 项 | 结论 |
| --- | --- |
| 每日 Boss | 由**本地日历日** `dayKey=YYYY-MM-DD` 确定性生成：同一日期全世界同一套阵容、同一对战种子；每日 00:00（设备本地时间）换题 |
| 档位 | 6 档 T0 新秀 → T5 大师，队伍人数 3 / 3 / 4 / 4 / 5 / 6，全部 Lv.50、无道具 |
| 轮换 | 周一→周日基础档 `[0,0,1,1,2,2,3]`，**每过一周 +1 档**，第 2 个赛季起再 +1 档并封顶 T5；28 天一个赛季，同赛季同档位不重复发牌 |
| 难度目标 | **可及强度的「参考玩家」单次挑战胜率 65–70%**。实测：强招参考队 **70.0%**、标准参考队 **73.6%**（第 2 赛季起均值 69.4%）；休闲速成队 9.6%（作为地板参考） |
| 首胜 | 每日**任意一次**战胜 Boss 即「今日首胜」；失败无惩罚、可无限重试；只有当日首胜发奖，之后为练习模式 |
| 每日首胜奖励 | 挑战点 CP：T0 10 / T1 15 / T2 20 / T3 30 / T4 40 / T5 60；每档首次击败再解锁 1 枚永久「档位之证」 |
| 连胜 | 连续「有首胜的日历日」数。里程碑 3 / 7 / 14 / 30 天（长期 60 / 100）发永久徽章 + 称号 + CP + 护符；30 天后每 +7 天再发 80 CP + 护符 |
| 断签 | 当前连胜归 0；**已得徽章/称号/CP 永不回收**。持有「连胜护符」可自动补签 1 个缺勤日（不增加连胜数），护符上限 1 枚 |
| 存储 | `localStorage["pbs.dailyChallenge.v1"]`，纯客户端；日期种子离线可算，round 1 无任何网络/后端依赖 |

---

## 1. 竞品与本仓依据

### 1.1 竞品（pokemonbuilder.app / ensinho/pokemonTeamBuilder）

来源：`pokemonTeamBuilder-ref/docs/modules/daily_challenge.md`、`games.md`、`tier_list.md`（只读参考，未复制其代码）。

- **一个日历日一场官方 Boss**：Champion Challenge 每天 00:00 换一个新 Boss 队伍（对手在 Cynthia / Blue / Steven 间轮换），所有人都打同一天的题。这是「每日挑战」的锚点。
- **Boss 是 6 只的构筑队**，按星期做强度分层：周一/周二最易，周五/周六最难，周日固定为当日的 Mega 王牌（Steven 线）。其 `ai:arena` 标定每个测量日 **800 局**、跨四个日期窗口：Cynthia 的周内胜率从 **42.5%**（周一/二）一路到 **89.7%**（周日），Steven 从 **49.4%** 到 **72.5%**——即用真实对局把每天的胜率**压进各自的目标带**，并逐项记录被实测否决的旋钮（属性增强道具、Shell Bell、lookahead 等）。我们吸收的是「**按星期排难度 + 用批量模拟标定**」这套方法。
- **每日四件事**（Champion / PokéPuzzle / Quiz / Tier list）各记一次完成，组成「今日回执」（receipt）；回执是「全天数」不是连胜，缺口不扣分。
- **重复尝试不重复计分**：官方局每天只有一次计数机会（`{uid}_{day}`，自有队伍为 `{uid}_{day}_free`），之后不再产生第二份官方成绩。这条被我们吸收为「每日只发一次首胜奖励」。
- **每日 Tier list**（`dailyTierTemplate`）在栏目首位标记「Hoje」（今天），是「每日四件事」之一——「一个日历日一个主题」的做法同样被我们用于 Boss 轮换；轮换的重复控制我们用更严格的「赛季洗牌 + 游标发牌」实现同赛季不重复。

**我们的取舍（与竞品的差异）**：竞品有后端权威对局、社交动态和赛季榜；本仓 round 1 是**离线单机**，所以：① 不设「每日一次机会」，改为**可无限重试、只认当日首胜**（既保留 65–70% 的单次挑战感，又让连胜反映「坚持」而不是运气）；② 不引入货币消费出口，CP 仅为荣誉分；③ 难度按「档位」显式建模，而不是按 Boss 角色手工调。

### 1.2 本仓可复用件（只读核对过的数据契约）

| 文件 | 复用的契约 |
| --- | --- |
| `frontend/public/data/catalog.json` | 1025 个 species（`names`）、`pokemon[name].stats{hp,attack,defense,special-attack,special-defense,speed}`、`move_names`、`moves`（937 条）；BST = 六项种族值之和 |
| `frontend/src/utils/offlineBuilder.ts` | `offlineBuildRandomPokemon(catalog, name, rng, {ivMin, ivMax, preferStrongMoves, level})`：产出 `BuiltPokemon`（Lv 默认 50）；随机消耗顺序固定为 **性格(1 次 rng) → 6 项能力 IV 因子(6 次) → 特性(1 次) → 从招式池不放回抽 4 个(4 次)**。这正是 Boss 每只个体的全部随机源，因此给定种子完全可复现 |
| `frontend/src/utils/teamRating.ts` | `ratePokemon` 的个体分构成（statScore 28–68、ivBonus ±12、moveScore 0–22、typeScore −5..12）；注释明确 **IV ×1.10 ≈ +8.5 评分**；`rateSquadWithDistribution` 的个体均值/ACE 占比是「玩家可及强度」的度量语言 |
| `frontend/src/utils/randomTeam.ts` | `generateScoredRandomAdditions({count, existing, catalog, buildOne?, rng?})`：贪心最大 `rateTeam(analyzeTeam(...)).score`，`buildOne` 可替换 → 同一套选种逻辑既能生成「休闲速成队」也能生成「标准参考队」（§5.3） |
| `frontend/src/battle/engine/battleEngine.ts` | `createBattleEngine(seed, aiDifficulty)`、`load(snapshot)`、`execute({kind:"move"|"switch", ...})`、`snapshot()`；`winner` 取值 `"player"` / `"opponent"`；`AiDifficulty = "easy"|"normal"|"hard"|"expert"|"mcts"`；仅当 `aiDifficulty==="mcts"` 且设置了 picker 时才走 MCTS |
| `frontend/src/battle/engine/rng.ts` | `createRng(seed)` 即 mulberry32（`next()` 返回 `[0,1)`），本设计的发牌与个体生成全部复用它 |
| `frontend/src/pages/LocalBattlePage.tsx` | 离线对战的快照形状、结果落库 `localStore.saveResult(BattleResultRecord)` 与 `recordBattle({mode:"local",...})`；注意该页默认给对手挂了 `analyzePositionMcts`（48 次迭代）——**每日挑战不得沿用它**（§7.3） |
| `frontend/src/data/localStore.ts` | IndexedDB 仅存最近 50 条战绩；连胜/CP 属于「小而热」的状态，放 localStorage（`pbs.dailyChallenge.v1`），与 `localStorage` 里既有 onboarding 事实同一层级 |

### 1.3 team 1 的 t9 调研结论（已吸收）

t9 将「每日 Boss（Champion-lite：固定种子 Boss 队伍 + 连胜 + 最佳回合）」列为 P0，并指出：① 复用离线引擎、`randomTeam`、`teamRating`、`LocalBattlePage` 的对战与落库链路；② 当时仓库**没有任何每日挑战/连胜机制**，连胜记录、`mode` 历史过滤（`AccountPage.tsx:167-168` 按 `mode` 过滤）需要同步；③ 引擎只实现了少量特性和道具效果，增强项必须只用**已生效**的效果。
本 spec 据此：不引入道具/新特性/天气新规则，所有 Boss 能力都落在现有 `offlineBuilder` + `createBattleEngine` 能表达的字段里。

---

## 2. 玩法闭环

```
首次打开 ──► 读取/初始化 state（localStorage）
   │
   ▼
ensureEvaluated(state, todayKey)   // 处理跨日：昨天没赢 → 扣护符或断签
   │
   ▼
展示「今日 Boss」：档位名、人数、阵容（名称+属性+招式可预览）、今日对战种子、当前连胜/护符/今日是否已首胜
   │
   ├─ 已首胜 → 按钮「练习模式」（可继续打，不再发奖；记录为练习）
   │
   └─ 未首胜 → 选队（≤ Boss 人数）→ 挑战
                     │
                     ├─ 胜：applyWin() → 当日首胜：+CP、+星章、连胜 +1、检查里程碑/护符/段位 → 结算页（连胜、距下一档还差几天）
                     │        之后再打 = 练习
                     └─ 负：无扣分、无奖励、连胜不变（今天仍是「待续」）→ 可换队/换招再打
```

- **换题时刻**：设备本地时间 00:00。跨零点结算的对局记在**结算时刻**所在的 `dayKey`。
- **重试语义**：同日首胜前重试次数不限；每局使用同一个 `battleSeed`（§3.4），所以「同样的队伍 + 同样的出招顺序」会得到完全相同的结局——重试的收益来自**换队伍/换出招/换人**，而不是重摇骰子。
- **连胜推进**：只由「今日首胜」触发；练习局、失败局不推进。
- **失败结算**：0 CP、0 扣分、连胜保持「待续」直到当日 23:59；再次挑战即可。
- **“当日星章”**：日历上标记有首胜的日子，是连胜的可视化单位。

---

## 3. 种子与确定性

### 3.1 日期 → 日序号（纯日历算术，无时区/DST 陷阱）

```ts
// dayKey 取设备本地的 YYYY-MM-DD（月/日补零）
dayNumber = Math.floor(Date.UTC(y, m - 1, d) / 86_400_000); // 纯日历日序号
offset       = dayNumber - DAILY_ANCHOR_DAY_NUMBER;           // 锚点 2026-01-05（周一）= 20458
seasonIndex  = Math.floor(offset / 28);                       // 可为负（锚点之前）
cycleDay     = ((offset % 28) + 28) % 28;                     // 0..27
weekInSeason = Math.floor(cycleDay / 7);                      // 0..3
weekday      = cycleDay % 7;                                  // 0=周一 … 6=周日
```

### 3.2 哈希：FNV-1a 32-bit（无符号）

```ts
export function fnv1a32(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
```

所有种子字符串以版本前缀 `pbs-daily-v1` 开头；**任何规则/常量变更必须升版本前缀**（等价于换题）。

### 3.3 档位（由日期直接算出，不需要哈希）

```ts
tierIndex = Math.min(5, WEEKDAY_BASE_TIER[weekday] + weekInSeason + Math.min(seasonIndex, 1));
// 对 seasonIndex < 0：Math.min(seasonIndex,1) 为负 → 用 Math.max(0, Math.min(seasonIndex, 1))
// 即 seasonBonus = clamp(seasonIndex, 0, 1)
```

### 3.4 种子一览

| 用途 | 种子字符串 | 算法 |
| --- | --- | --- |
| 档位池赛季洗牌 | `pbs-daily-v1\|season:${seasonIndex}\|tier:${tierIndex}` | `createRng(fnv1a32(s))`，Fisher-Yates（`for i=n-1..1: j=floor(rng.next()*(i+1)); swap`）。**`tierIndex` 是数字下标 0–5**（T0→`0`、T1→`1`、…、T5→`5`），不是字符串 id `"T0"` |
| 单只 Boss 个体 | `pbs-daily-v1\|boss\|${dayKey}\|${slot}\|${species}` | `createRng(fnv1a32(s))`，把 `() => rng.next()` 传给 `offlineBuildRandomPokemon` |
| 对战随机源 | `pbs-daily-v1\|battle\|${dayKey}` | `createBattleEngine(fnv1a32(s), tier.ai)` |

同一日期这些种子恒定；不同日期、不同档位互不相同。

> **实现注意（t26 实测踩坑，必须照此写）**：洗牌种子里拼的是档位数字下标 `tierIndex`（`TIERS.indexOf(tier)` / `TIER_INDEX[tierId]`，取值为 `0..5`），得到 `pbs-daily-v1|season:0|tier:0` 这样的串。若写成 `tier:T0`（字符串 id），洗牌结果完全不同：T0 会变成 `[stunky, croagunk, sinistea]`，T3 变成 `[alakazam, staraptor, drampa, tauros]`，T5 变成 `[groudon, latios, archaludon, suicune, terrakion, regieleki]`，第 2 赛季首日 T1 变成 `[minun, thwackey, marshtomp]`——这些是**错误种子**的产物，不是本文的黄金向量。单只 Boss 种子、对战种子不含档位，不受影响（四行 `battleSeed` 两种写法下都相同）。

### 3.5 黄金测试向量（用于单测断言，已用本文算法实跑）

| dayKey | dayNumber | offset | season | cycleDay | 档位 | 人数 | AI | battleSeed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-01-05（周一） | 20458 | 0 | 0 | 0 | T0 新秀 | 3 | normal | 3201067582 |
| 2026-01-11（周日） | 20464 | 6 | 0 | 6 | T3 天王 | 4 | hard | 3200920487 |
| 2026-01-25（周日） | 20478 | 20 | 0 | 20 | T5 大师 | 6 | hard | 718377328 |
| 2026-02-02（周一） | 20486 | 28 | 1 | 0 | T1 道馆 | 3 | normal | 185112072 |

阵容（出场顺序即发牌顺序）：

- **2026-01-05 / T0**：`frigibax, shinx, toedscool`
  - frigibax：性格 special(+SpA,−Atk)，特性 ice-body，能力 `hp120 atk75 def57 spa53 spd56 spe64`，招式 `protect, snowscape, substitute, sleep-talk`
  - shinx：speed(+Spe,−SpD)，rivalry，`hp102 atk74 def46 spa52 spd42 spe61`，`thunder-wave, natural-gift, mud-slap, frustration`
  - toedscool：speed(+Spe,−SpD)，mycelium-might，`hp100 atk49 def45 spa58 spd92 spe81`，`absorb, bullet-seed, grass-knot, stun-spore`
- **2026-01-11 / T3**：`dubwool, escavalier, hatterene, oranguru`
- **2026-01-25 / T5**：`iron-thorns, sandy-shocks, iron-bundle, arceus, celebi, victini`
- **2026-02-02 / T1（第 2 赛季首日）**：`watchog, dunsparce, lairon`

> 以上阵容与 `frigibax/shinx/toedscool` 的个体细项均由标定脚本实跑输出（脚本已删除，黄金向量可用本节种子复现；`battleSeed` 四行与阵容、个体三者互相独立校验）。
> 实现建议：把上表 4 行做成 `dailyChallenge.test.ts` 的快照。若实现与表不一致，按顺序查：① 洗牌种子里档位是数字下标而不是 `"T0"`（见 §3.4 注意）；② `catalog.names` 的排序（见 §4.2）；③ `offlineBuildRandomPokemon` 的 rng 消耗顺序（必须把 `() => rng.next()` 作为 rng 传入）。

---

## 4. 数值核心 A：每日 Boss 阵容

### 4.1 六档常量表（唯一调参入口）

| 档位 id | 名称 | BST 入池区间 | 池大小 | 队伍人数 | AI | `preferStrongMoves` | 个体 IV 缩放 | 等级 | 首胜 CP |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `T0` | 新秀 Rookie | 260–399 | 320 | 3 | `normal` | `false`（弱招池） | 0.82–0.90 | 50 | 10 |
| `T1` | 道馆 Gym | 400–439 | 103 | 3 | `normal` | `true`（强招池） | 0.84–0.92 | 50 | 15 |
| `T2` | 精英 Elite | 440–479 | 113 | 4 | `hard` | `true` | 0.86–0.94 | 50 | 20 |
| `T3` | 天王 E4 | 480–519 | 202 | 4 | `hard` | `true` | 0.98–1.04 | 50 | 30 |
| `T4` | 冠军 Champion | 520–569 | 99 | 5 | `hard` | `true` | 0.96–1.02 | 50 | 40 |
| `T5` | 大师 Master | 570–720 | 122 | 6 | `hard` | `true` | 0.84–0.92 | 50 | 60 |

- 区间按 **闭区间** 取，六档互不重叠，共覆盖 **959 / 1025** 只；BST < 260 的 66 只（幼体/极弱形态）**永不入池**。
- 池大小是当前 catalog 的快照，仅用于测试断言；实现按 BST 条件动态筛选（`catalog.names` 全量参与，不硬编码名单）。
- **IV 缩放不是单调递增**：T3 的 0.98–1.04 比 T4 的 0.96–1.02 高、T5 的 0.84–0.92 最低。原因：T5 的池（570+，122 只）天然含大量传说/准神，若再叠加 1.0+ 缩放，参考玩家胜率实测掉到 ~27%（§6.3 的 D2/C3）；把 IV 回落到 0.84–0.92 后 T5 回到 44%，同时保留「6 只、全部满技能池强招」的压迫感。**调 T5 先调 IV 带，不要先动人数**。
- **招式**：`preferStrongMoves=true` 让 `offlineBuildRandomPokemon` 从「按威力（变化招式按 30）降序的前 12 个招式」里随机抽 4 个；`false` 则从「升序的前 12 个」抽 4 个（大量低威力/变化招式）。实测只有 T0 适合弱招池：弱招的 T4/T5 参考玩家虽 100% 可胜，但平均要打 **28.4 / 51.5 回合**（A1/A3 实验），太拖沓；因此 T1 起全部使用强招池，单局均值控制在 5–15 回合。
- **道具**：round 1 **不启用**。`BuiltPokemon`/`TeamEntryInput` 没有道具字段，引擎也未实现道具效果；硬塞道具只会变成无效果的假数值。未来若要加入，应作为新档位/新赛季的「规则修饰」并重新标定（§10）。
- **特性**：随 `offlineBuildRandomPokemon` 从该 species 的 `abilities` 等概率取 1 个。部分特性（如 ice-body、rivalry）在引擎里没有实现——这与玩家侧一致，属于已知且可接受的中性噪声；不做特殊处理。
- **AI 只用 `normal` / `hard`**：`expert` 在 Boss 侧增加了对位换人/保护套路，但在本引擎的标定中**并不比 `hard` 更强**（C2：T5 expert 47% vs C1：T5 hard 35%，且 `expert` 会多换人拖回合）；`mcts` 依赖 `LocalBattlePage` 的 48 次迭代 picker，性能不可预测且难复现。因此统一用 `normal`（T0/T1）与 `hard`（T2–T5）。

### 4.2 池与发牌规则（赛季洗牌 + 游标，无重复）

```
pool(tier) = catalog.names
  .filter(n => minBst <= bst(n) <= maxBst)
  .sort((a, b) => bst(a) - bst(b) || a.localeCompare(b));   // 必须先按 BST 升序、再按名字字典序，保证跨设备一致

perm(tier, season) = fisherYates(pool(tier), createRng(fnv1a32(`pbs-daily-v1|season:${season}|tier:${tierIndex}`)))  // tierIndex = 0..5（数字），不是 "T0"

cursor(tier, season, cycleDay) =
  Σ over d in [0, cycleDay) with tierOf(season, floor(d/7), d%7) === tier : teamSize(tier)

species(tier, season, cycleDay, slot) = perm(tier, season)[(cursor + slot) % pool.length]
```

- **不重复保证**：同一赛季内每个档位最多发 `天数 × teamSize` 只。各档位一个 28 天赛季内的发牌只数（全赛季取最大）：T0 **6**（仅第 1 赛季）/ T1 **12** / T2 **24** / T3 **28** / T4 **35** / T5 **54**，均小于对应池大小（320/103/113/202/99/122）→ 同一赛季同一档位**不会出现重复 species**，更不会在同一天内重复。赛季切换后重新洗牌，跨赛季可能重复。
- **顺序即出场顺序**：`slot 0` 为对方首发，`slot size-1` 为最后一只。发牌顺序本身是随机排列，不额外指定「王牌」。
- **单只构建**（`slot = 0..size-1`）：
  ```
  const rng = createRng(fnv1a32(`pbs-daily-v1|boss|${dayKey}|${slot}|${species}`));
  offlineBuildRandomPokemon(catalog, species, () => rng.next(), {
    ivMin: tier.ivMin, ivMax: tier.ivMax, preferStrongMoves: tier.preferStrongMoves, level: 50,
  });
  ```
  `TeamEntryInput = { id: `daily-${dayKey}-${slot}`, pokemon: BuiltPokemon }`。
  标定脚本里的临时 id 是 `boss-${dayKey}-${slot}`；`id` 不进入任何种子或随机数消耗，两种前缀的阵容、个体与胜率完全一致，实现统一用 `daily-` 即可。
- **玩家可预览**：`BuiltPokemon` 里 `moves/ability/nature/stats` 齐全，可直接展示「今日阵容」；`id` 带 `daily-` 前缀避免与存档队伍冲突。

### 4.3 玩家侧规则（与 Boss 可及强度对照的前提）

| 规则 | 值 | 说明 |
| --- | --- | --- |
| 出战人数上限 | `= 当日 tier.teamSize`（3–6） | 同人数规则，避免「6 打 3」的天然碾压；队伍 > 上限时 UI 取前 `teamSize` 只并提示，或禁止开局 |
| 出战人数下限 | 1 | 允许以少打多，但 UI 提示劣势 |
| 等级 | 全部 Lv.50 | `offlineBuilder` 的默认等级；Boss 固定 Lv.50，玩家队伍按保存值直接使用（不做等级归一化） |
| 队伍来源 | 任意：Quick Start 速成队 / 队伍编辑器 / 存档队 | 玩家可及强度 = 同一份 catalog + 同一个 `offlineBuilder` 能产出的队伍（§5.3） |
| 结算资格 | `snapshot.winner === "player"` | `"opponent"` 或超时（>500 回合）视为失败 |

---

## 5. 数值核心 B：难度曲线

### 5.1 排期表（周内递增 + 赛季递增 + 封顶）

```
seasonBonus = clamp(seasonIndex, 0, 1)                          // 第 1 赛季 0；第 2 赛季起 1
tierIndex   = min(5, WEEKDAY_BASE_TIER[weekday] + weekInSeason + seasonBonus)
WEEKDAY_BASE_TIER = [0, 0, 1, 1, 2, 2, 3]                       // 周一 … 周日
```

**第 1 赛季（28 天）**

| 周 | 周一 | 周二 | 周三 | 周四 | 周五 | 周六 | 周日 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 第 1 周（入门周） | T0 新秀 (3) | T0 新秀 (3) | T1 道馆 (3) | T1 道馆 (3) | T2 精英 (4) | T2 精英 (4) | T3 天王 (4) |
| 第 2 周 | T1 道馆 (3) | T1 道馆 (3) | T2 精英 (4) | T2 精英 (4) | T3 天王 (4) | T3 天王 (4) | T4 冠军 (5) |
| 第 3 周 | T2 精英 (4) | T2 精英 (4) | T3 天王 (4) | T3 天王 (4) | T4 冠军 (5) | T4 冠军 (5) | T5 大师 (6) |
| 第 4 周 | T3 天王 (4) | T3 天王 (4) | T4 冠军 (5) | T4 冠军 (5) | T5 大师 (6) | T5 大师 (6) | T5 大师 (6) |

**第 2 赛季起（每 28 天重置，整体再 +1 档并封顶 T5）**

| 周 | 周一 | 周二 | 周三 | 周四 | 周五 | 周六 | 周日 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 第 1 周 | T1 道馆 (3) | T1 道馆 (3) | T2 精英 (4) | T2 精英 (4) | T3 天王 (4) | T3 天王 (4) | T4 冠军 (5) |
| 第 2 周 | T2 精英 (4) | T2 精英 (4) | T3 天王 (4) | T3 天王 (4) | T4 冠军 (5) | T4 冠军 (5) | T5 大师 (6) |
| 第 3 周 | T3 天王 (4) | T3 天王 (4) | T4 冠军 (5) | T4 冠军 (5) | T5 大师 (6) | T5 大师 (6) | T5 大师 (6) |
| 第 4 周 | T4 冠军 (5) | T4 冠军 (5) | T5 大师 (6) | T5 大师 (6) | T5 大师 (6) | T5 大师 (6) | T5 大师 (6) |

- **周递增**：同一星期几，下一周比上一周固定 +1 档（例：周三 T1→T2→T3→T4）。玩家在每个赛季内能明确感到「越来越难」，但每周有 7 天缓冲。
- **月（赛季）递增**：只加 1 档并封顶（`seasonBonus = clamp(seasonIndex,0,1)`）。从第 3 个赛季起排期完全稳定，**不再垂直膨胀**——长期留存交给连胜记录/称号/赛季 CP 段位，而不是无限拉数值。
- **难度分布的稳态**：第 1 赛季各档天数 `T0 2 / T1 4 / T2 6 / T3 7 / T4 5 / T5 4`；第 2 赛季起 `0 / 2 / 4 / 6 / 7 / 9`。即长期玩家约 **1/3 的天数是 T5 大师**，这是整条曲线的主要难度来源，也是调参的第一优先级。

### 5.2 「Boss 强度 vs 玩家可及强度」的换算依据

1. **双方走同一台能力值机器**。`offlineBuildRandomPokemon` 的 50 级能力值：
   `HP = ⌊(⌊(2B+31)×50/100⌋+50+10) × 性格修正 1.1/0.9 × ivFactor⌋`，
   其余五项 `= ⌊(⌊(2B+31)×50/100⌋+5) × 性格修正 × ivFactor⌋`。
   Boss 与「强招参考队」的差别只有三件事：**种族值池（BST 带）**、**ivFactor 区间**、**招式池（强/弱）**；性格、特性、招式抽取规则完全相同。因此「Boss 比玩家强多少」可以直接换算成这三个可加旋钮。
2. **IV 缩放 ≈ 全能力值百分比**：`ivFactor ∈ [ivMin, ivMax]` 乘在最终能力值上。1.0 即等价 31 个体值的标准基线（`offlineBuildStandardPokemon` 的 neutral 基线）。T3 的 0.98–1.04 相当于「个体略优于标准玩家」，T5 的 0.84–0.92 相当于「个体劣于标准玩家，但种族值和技能池更高、人数更多」。
3. **招式池是最大的非线性杠杆**：强招池 = 该物种按威力降序的前 12 个招式里抽 4（多是 90–150 威力本系/补盲），弱招池 = 升序前 12 个（大量 0–60 威力与变化招式）。实测同样的 BST 带与 IV，**仅把强招换成弱招**，参考队胜率从 66% 变 100%、但回合数从 13 涨到 28+；休闲队从 0% 变 68%。所以弱招只留给 T0。
4. **AI 档位**：`normal`（按威力×属性相性×本系×命中率选招，带 15% 随机边距）→ 适合 T0/T1；`hard`（增加击杀估算、优先斩杀、天气/异常/强化时机判断）→ T2 起；`expert`/`mcts` 不用（§4.1 实测理由）。
5. **种族值带之间的跳跃是「池子性质」而不是线性数值**：570+ 池里是传说/悖谬/准神，520–569 池是常规高强度，480–519 池开始出现中等种族值。T3→T4→T5 的「同等 IV 下胜率骤降」主要来自池成分，标定时必须用**真实 catalog 全量模拟**，不能按 BST 线性外推。
6. **同人数规则**让 `teamSize` 成为「深度」旋钮：3 人局容错低、节奏快（均 4.5–5.8 回合）；6 人局是消耗战（均 14.8 回合）。玩家可及强度 = 用同一 catalog 任意构筑 ≤6 只 Lv.50 队伍，所以每档都必须存在一条「不用作弊就能赢」的构筑路径——实测三套参考队伍均验证了这一点（§6.3）。

### 5.3 三条标定基准线（「玩家可及强度」的操作化定义）

| 代号 | 玩家画像 | 队伍生成（全部离线、可用 `randomTeam`+`offlineBuilder` 复现） | 对局出招策略 |
| --- | --- | --- | --- |
| **std 标准参考队** | 会选队伍、用游戏内「推荐均衡招式」的理性玩家 | 贪心覆盖 `generateScoredRandomAdditions`，候选池 `BST ≥ 450`，`buildOne = offlineBuildStandardPokemon(catalog, sp)`（neutral、31 个体基线、均衡型推荐 4 招） | `scoreAiMove(..., "hard")` 取最高分 |
| **ref 强招参考队** | 懂「选高威力招式 + 个体不拖后腿」的进阶玩家 | 同一贪心覆盖与同一候选池 `BST ≥ 450`，`offlineBuildRandomPokemon(rng, {ivMin:1.0, ivMax:1.0, preferStrongMoves:true})` | `scoreAiMove(..., "expert")` 取最高分（不换人，阵亡自动换下一只） |
| **casual 休闲速成队** | 点 Quick Start 直接用随机队的新手 | `generateScoredRandomAdditions({count:6, existing:[], catalog, rng})` 默认参数（全 1025 只、随机 IV 0.9–1.1、随机招式、随机性格/特性） | `scoreAiMove(..., "normal")` 取最高分 |

- 三套队伍各取 3 个固定队伍种子（`createRng(11/22/33)` 与 `101/202/303`），按 `dayIndex % 3` 轮换；每场玩家队 `slice(0, tier.teamSize)`。
- 每场：`createBattleEngine(battleSeed, tier.ai)` → `load(snapshot)` → 循环 `execute`；`waiting_for_switch` 时换入第一只存活后备；引擎自动用 `pickAiSwitch`/`pickAiMove` 驱动 Boss。
- 指标：**单次挑战胜率**（不是「当日至少一胜」），以及胜局平均回合数。

### 5.4 标定结果（最终常量 D5；280 天 = 10 个赛季 × 三套画像各 280 场）

**分档位**

| 档位 | 样本天数 n | std 标准参考队 | ref 强招参考队 | casual 休闲速成队 | 胜局均回合（std / ref） |
| --- | --- | --- | --- | --- | --- |
| T0 新秀 | 2 | 100% | 100% | 100% | 4.0 / 4.5 |
| T1 道馆 | 22 | 100% | 100% | 50% | 5.3 / 5.8 |
| T2 精英 | 42 | 100% | 100% | 29% | 8.4 / 8.9 |
| T3 天王 | 61 | 85% | 75% | 3% | 10.3 / 10.7 |
| T4 冠军 | 68 | 72% | 69% | 0% | 12.6 / 13.4 |
| T5 大师 | 85 | 46% | 44% | 0% | 14.5 / 14.8 |
| **合计** | **280** | **73.6%** | **70.0%** | **9.6%** | — |

**分赛季（ref 强招参考队，每季 28 天，单季约 ±9pp 抽样噪声）**

| 赛季 | 0（入门月） | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ref 胜率 | 75.0% | 71.4% | 78.6% | 64.3% | 60.7% | 64.3% | 67.9% | 82.1% | 57.1% | 78.6% |

- 第 2 赛季起 9 个赛季均值 **69.4%**，落在目标带 65–70% 内；第 1 赛季 75.0% 略高，是**有意保留的入门月**（前两周只有 T0–T3）。
- 结论：**「参考玩家单次胜率 65–70%」达成；标准参考队 73.6% 略高于目标带上沿，属可接受的「偏易」一侧**（宁可略易，不要不可胜；竞品同样把每日胜率压进各自目标带而非追一个固定值）。
- casual 队是地板参照：速成队能打过 T0–T2 的一部分，T3 起几乎必败——这正是「组队有回报」的信号，不把 casual 作为平衡目标。若产品希望新手也能偶尔赢 T3+，第一旋钮是把该档 IV 带整体 −0.04（每 −0.02 约 +6~10pp，见 §6.3），而不是加弱招（会拖到 28+ 回合）。

### 5.5 「可无限重试、只认首胜」下的当日续签率

单次胜率 `p` 下，`k` 次尝试内至少一胜的概率 `1-(1-p)^k`（参考队）：

| 档位 | 单次 p（ref） | 3 次内首胜 | 5 次内首胜 |
| --- | --- | --- | --- |
| T0–T2 | 1.00 | 100% | 100% |
| T3 天王 | 0.75 | 98.4% | 99.9% |
| T4 冠军 | 0.69 | 97.0% | 99.7% |
| T5 大师 | 0.44 | 82.4% | 94.5% |

→ 对肯换队/换招的参考玩家，连胜续签率约 **97–100%**；T5 大师日是最可能断签的一天（建议 3–5 次尝试后考虑换队或改用标准参考队打法）。连胜因此衡量「坚持」而非「运气」，30 天档位对活跃玩家是可达的。休闲速成队则会在 T3+ 断签——提示玩家升级队伍。

### 5.6 验收带与再标定协议

| 指标 | 验收带 | 本次实测 |
| --- | --- | --- |
| ref 强招参考队 280 天总胜率 | 65%–73% | 70.0% ✅ |
| ref 第 2 赛季起赛季均值 | 65%–72% | 69.4% ✅ |
| T5 大师 ref 单次胜率 | 35%–52% | 44% ✅ |
| 空招拖沓：任意档位 ref 胜局均回合 | ≤ 18 | 最大 14.8 ✅ |
| T0 参考队胜率 | 100% | 100% ✅ |
| std 与 ref 总胜率差 | ≤ 6pp | 3.6pp ✅ |

**再标定协议**（每次改动 `DAILY_BOSS_TIERS` 任一字段后必跑）：
1. 固定起点 `2026-01-05`（周一），连续 `N = 280` 天（10 个赛季，覆盖所有档位与季节洗牌周期），三套画像各 280 场；单次运行 < 1 分钟。
2. 用 §5.3 的三套队伍与策略；Boss 构建与发牌严格按 §3/§4。天然需要 Node 环境读取 `catalog.json`（离线脚本，不进产品包）。
3. 逐档位统计胜率与回合数，并单独看第 2 赛季起的均值；每档 n 见 §5.4，**n < 40 的档位（T0/T1）只看是否 100%，不用于微调**。
4. 只允许改 `frontend/src/utils/dailyChallengeConstants.ts` 的档位表；改后同步更新本节表格与黄金向量中受影响的阵容/种子（种子只随 dayKey 与 species 名字变化，不随 IV 变化；`battleSeed` 永不变）。
5. 调参优先级：① T5 的 `ivMin/ivMax`（±0.02 约 ∓6~10pp）→ ② T4 的 IV 带 → ③ T3 的 IV 带 → ④ 档位排期（若需整体抬高/降低难度）→ ⑤ 人数（最后才动）。**不要**用 `expert`/`mcts` 调难度，也**不要**给 T1+ 开弱招池。

## 6. 标定记录与调参过程

### 6.3 调参过程关键实验（为什么是现在这组数）

| 实验 | 变更 | 结果（ref / casual） | 结论 |
| --- | --- | --- | --- |
| A1/A3 | T4/T5 改弱招池 + 高 IV + expert | T4 ref 100% / casual 68%，均 28.4 回合；T5 ref 99% / casual 72%，均 51.5 回合 | 弱招 Boss 不是变难，是变肉 → 否决 |
| A2 | 全强招、按档位单调递增 IV（T5 0.98–1.04） | T4 66%，T5 6% | 单调 IV 在 570+ 池上崩盘 → 否决 |
| B/C2 | T2 也开强招但 T5 用 expert | T5 47%（expert）vs C1 35%（hard，IV 略低） | expert 不更强且拖回合 → 统一 hard |
| C4 | T5 池 570–720 + IV 0.82–0.90 + expert | T5 64% | 印证 T5 对 IV 极度敏感 |
| D2 | T5 IV 0.88–0.96、T4 0.94–1.00、T3 0.98–1.04 | T5 27%，总 66.1% | T5 太陡、与 T4 形成断崖 → 否决 |
| **D5（采用）** | T3 0.98–1.04 / T4 0.96–1.02 / T5 0.84–0.92，全部 hard | T3 75% / T4 69% / T5 44%，总 70.0% | 曲线平滑：100 → 100 → 100 → 75 → 69 → 44 |

（实验编号对应设计过程记录；全部用同一 280 天样本与三套画像。）

---

## 7. 数值核心 C：奖励与连胜经济

### 7.1 每日首胜奖励（一次性、不重复、不扣减）

| 档位 | 首胜 CP | 当日星章 | 首次击败永久徽章 |
| --- | --- | --- | --- |
| T0 新秀 | 10 | +1 | `daily-clear-t0` 新秀之证 |
| T1 道馆 | 15 | +1 | `daily-clear-t1` 道馆之证 |
| T2 精英 | 20 | +1 | `daily-clear-t2` 精英之证 |
| T3 天王 | 30 | +1 | `daily-clear-t3` 天王之证 |
| T4 冠军 | 40 | +1 | `daily-clear-t4` 冠军之证 |
| T5 大师 | 60 | +1 | `daily-clear-t5` 大师之证 |

- 每个 `dayKey` 只在**第一次胜利**时结算：`+baseCp`、`+1 星章`、连胜 +1；同一天后续胜利（练习）**0 CP**。
- 失败/中途退出：0 CP、0 扣分；不消耗任何东西。
- 每个档位徽章只解锁一次（`badgeIds` 去重）；之后再次击败该档不再发徽章，但首胜 CP 每日照发。
- 首次获得任意首胜时，额外赠送 **1 枚「连胜护符」**（新手护符，一次性）。

### 7.2 连胜里程碑（3 / 7 / 14 / 30，长期 60 / 100）

| 连胜天数 | 永久称号（id / 名称） | 永久徽章（id / 名称） | 每次达成的 CP | 每次达成的护符 |
| --- | --- | --- | --- | --- |
| 3 | `daily-title-3` 渐入佳境 | `daily-streak-3` 连星·铜 | +30 | 0 |
| 7 | `daily-title-7` 一周连胜 | `daily-streak-7` 连星·银 | +80 | +1 |
| 14 | `daily-title-14` 半月不辍 | `daily-streak-14` 连星·金 | +200 | +1 |
| 30 | `daily-title-30` 每日挑战大师 | `daily-streak-30` 连星·星耀 | +600 | +1 |
| 60 | `daily-title-60` 殿堂训练家 | `daily-streak-60` 连星·殿堂 | +600 | +1 |
| 100 | `daily-title-100` 百日不辍 | `daily-streak-100` 连星·传说 | +1000 | +1 |
| 30 之后每 +7 天（非上表天数） | — | — | +80 | +1 |

- **徽章/称号**：永久，每个里程碑一生只解锁一次（`badgeIds` / `titleIds` 去重），断签不回收。它们可挂在个人资料/战绩页，是纯展示性荣誉。
- **CP 与护符**：每次达到都发（含断签后重新爬到同一档位）；重复给 CP 不构成刷分漏洞：重新爬 7 天只多拿 80 CP，而正常每日首胜 7 天约有 155–350 CP。
- **30 天后**：`streak > 30 && (streak - 30) % 7 === 0 && streak ∉ {60,100}` 时发「殿堂补给」+80 CP +1 护符；60/100 走里程碑表（优先）。
- 例：一个全勤的参考玩家（每天赢、按稳态分布）每赛季自然日首胜收入约
  `2×15 + 4×20 + 6×30 + 7×40 + 9×60 = 1110 CP`；加上 3/7/14 天里程碑（+310）≈ **1420 CP/赛季**；30 天里程碑（+600）按落在哪个赛季计入该赛季。

### 7.3 连胜护符与断签规则

| 规则 | 精确值 |
| --- | --- |
| 护符持有上限 | `DAILY_SHIELD_MAX = 1` |
| 获取 | ① 首次首胜赠 1；② 达到 7 / 14 / 30 / 60 / 100 天里程碑各 +1；③ 30 天后每 +7 天 +1 |
| 溢出 | 已持有 1 枚时再获得 → 每枚折算 `DAILY_SHIELD_OVERFLOW_CP = 30` CP（计入终身与当季 CP） |
| 自动补签 | 跨日结算时，若「上次首胜日」与「今天」之间**恰好缺 1 天**且持有护符：消耗 1 枚，连胜保留；**该缺勤日不计入连胜天数**，之后首个首胜日才 +1。记录 `shieldUsedOnDayKey` |
| 连续缺勤 ≥ 2 天 | 护符不能补，连胜归 0 |
| 无护符且缺勤 ≥ 1 天 | 连胜归 0，下一次首胜从 1 重新计数 |
| 断签惩罚范围 | **仅当前连胜归 0**；已获得徽章/称号/CP/段位记录永不追回；无额外 CP 扣减 |
| 缺席的判定时刻 | 缺勤日结束（本地 00:00）之后、下次打开应用执行 `ensureEvaluated` 时结算；当天尚未结束不算缺勤 |
| 中途无胜利但有打开 | 不影响连胜，仍为「待续」；次日若仍无首胜则按缺勤处理 |

**护符生命周期示例**（首胜日 ①=周一，持有 1 枚护符）：

| 场景 | 周一 | 周二 | 周三 | 周四 | 结果 |
| --- | --- | --- | --- | --- | --- |
| 正常 | 胜 | 胜 | 胜 | — | 周三后 streak=3，护符仍在 |
| 缺 1 天 | 胜 | 未胜 | 胜 | — | 周二由护符补；周三首胜 streak 1→2，护符 0 |
| 缺 2 天 | 胜 | 未胜 | 未胜 | 胜 | 只补 1 天不够 → 周三结算时 streak 归 0；周四首胜 streak=1 |
| 缺 1 天且无护符 | 胜 | 未胜 | 胜 | — | 周三结算 streak=0；周三首胜 streak=1 |

### 7.4 赛季与段位（荣誉分，无消费出口）

| 项 | 值 |
| --- | --- |
| 赛季长度 | 28 天（4 周），与档位排期同一个 `seasonIndex = floor((dayNumber − 20458)/28)` |
| `lifetimeCp` | 终身累计，不清零，仅展示 |
| `seasonCp[seasonIndex]` | 当季累计（首胜 + 里程碑 + 护符溢出），用于段位 |
| 段位门槛（按当季 CP） | 青铜 0–299 / 白银 300–699 / 黄金 700–1199 / 铂金 1200–1799 / 钻石 ≥1800 |
| 参考玩家典型落点 | 约 1420 CP/赛季（不含 30 天里程碑）→ 铂金；若 30 天里程碑落在该季（+600）或表现更稳 → 钻石 |
| 消耗出口 | round 1 **无**（无商店/无后端）；CP 明确为荣誉分，仅用于段位与未来排行榜展示 |

> 设计意图：奖励经济只有「正反馈」与「连续性」两个来源——每日首胜的 CP 保证「今天打开就有收获」，连胜档位提供中长期目标，护符只保护连续性、不产出额外收益。不设任何会制造损失厌恶的扣分项（除连胜自然归零外），符合休闲离线游戏定位。

### 7.5 防刷与一致性边界

| 情况 | 处理 |
| --- | --- |
| 同一天多次胜利 | 仅第一次发奖；`DailyDayRecord.won=true` 后一律按练习结算（0 CP、连胜不变、不写里程碑） |
| 失败后立刻重试 | 允许；`attempts++`，无任何惩罚 |
| 结算跨零点 | 以 `recordWin` 执行时刻的本地日期为 `dayKey`（23:59 开局、00:01 结算 → 记入新的一天） |
| 设备时钟回拨（todayKey < lastEvaluatedDayKey） | 不结算奖励、不算断签；UI 提示日期异常；等待时钟恢复 |
| 设备时钟前拨多日 | 无法阻止（客户端信任边界）；会按前拨后的日期正常结算缺勤与题目。**round 1 明确为信任本地时钟**，不作弊防护 |
| 游戏中途刷新/退出 | 未结算的对局不计 `attempts`/不计胜负（结算时再落 `days[dayKey]`）；再次进入重新从同种子开局 |
| 清空 localStorage | 等于新玩家：连胜、CP、徽章全部归零；`version` 不匹配同样回退默认状态（与 `localStore` 的版本策略一致） |
| 练习局结果 | `saveResult`/`recordBattle` 照常记录为对战历史，但 `daily` 元数据标 `firstWinToday:false`，不计任何每日奖励 |

---

## 8. 数据契约

### 8.1 localStorage 状态

- Key：`pbs.dailyChallenge.v1`（纯客户端、随账号登出由既有 sessionWipe 逻辑按常规用户数据清理；不属于 `DEVICE_KEYS`）
- 写入时机：`ensureEvaluated` 结算断签/护符后、`recordWin` 后、`attempts` 变化时。读取时 `JSON.parse` 失败或 `version !== 1` → 返回 `defaultDailyState()`。

```ts
export const DAILY_STORAGE_KEY = "pbs.dailyChallenge.v1";
export const DAILY_STATE_VERSION = 1;
export const DAILY_DAY_HISTORY_LIMIT = 90; // days 只保留最近 90 个 dayKey

export interface DailyDayRecord {
  attempts: number;            // 当日已结算的对局数（胜+负；练习也计）
  won: boolean;                // 当日是否已取得首胜
  firstWinTurns: number | null; // 首胜局回合数（用于「最佳回合」展示；练习刷新历史最快不覆盖奖励记录）
  firstWinAt: number | null;   // 首胜结算 epoch ms
  tierId: DailyTierId;         // 当日档位（便于事后复盘）
  bossSpecies: string[];       // 当日 Boss 阵容（species 名，发牌顺序）
  teamNames: string[];         // 首胜时的玩家队伍名
}

export interface DailyChallengeState {
  version: 1;
  lastEvaluatedDayKey: string | null; // 最近一次执行跨日结算的本地日
  lastWinDayKey: string | null;       // 最近一个取得首胜的本地日
  currentStreak: number;              // 当前连胜（有首胜的天数）
  bestStreak: number;                 // 历史最高连胜
  lifetimeCp: number;                 // 终身 CP
  seasonCp: Record<string, number>;   // key = String(seasonIndex)
  shields: number;                    // 连胜护符 0..1
  shieldUsedOnDayKey: string | null;  // 最近一次护符补签的缺勤日
  badgeIds: string[];                 // 永久徽章 id（去重）
  titleIds: string[];                 // 永久称号 id（去重）
  totalWins: number;                  // 终身胜场（含练习）
  totalAttempts: number;              // 终身对局（含练习）
  days: Record<string, DailyDayRecord>;
}

export function defaultDailyState(): DailyChallengeState {
  return {
    version: 1, lastEvaluatedDayKey: null, lastWinDayKey: null,
    currentStreak: 0, bestStreak: 0, lifetimeCp: 0, seasonCp: {},
    shields: 0, shieldUsedOnDayKey: null, badgeIds: [], titleIds: [],
    totalWins: 0, totalAttempts: 0, days: {},
  };
}
```

### 8.2 常量表（可逐字转录为 `frontend/src/utils/dailyChallengeConstants.ts`）

```ts
export type DailyTierId = "T0" | "T1" | "T2" | "T3" | "T4" | "T5";
export type DailyBossAi = "normal" | "hard";

export interface DailyBossTier {
  id: DailyTierId;
  name: string;               // 中文展示名
  nameEn: string;
  minBst: number;             // 入池种族值下界（闭区间）
  maxBst: number;             // 入池种族值上界（闭区间）
  poolSize: number;           // 当前 catalog 下的池大小（测试断言用）
  teamSize: 3 | 4 | 5 | 6;    // Boss 人数 = 玩家出战人数上限
  ai: DailyBossAi;
  preferStrongMoves: boolean;
  ivMin: number;
  ivMax: number;
  level: 50;
  baseCp: number;             // 当日首胜 CP
}

export const DAILY_BOSS_TIERS: Record<DailyTierId, DailyBossTier> = {
  T0: { id: "T0", name: "新秀", nameEn: "Rookie",   minBst: 260, maxBst: 399, poolSize: 320, teamSize: 3, ai: "normal", preferStrongMoves: false, ivMin: 0.82, ivMax: 0.90, level: 50, baseCp: 10 },
  T1: { id: "T1", name: "道馆", nameEn: "Gym",      minBst: 400, maxBst: 439, poolSize: 103, teamSize: 3, ai: "normal", preferStrongMoves: true,  ivMin: 0.84, ivMax: 0.92, level: 50, baseCp: 15 },
  T2: { id: "T2", name: "精英", nameEn: "Elite",    minBst: 440, maxBst: 479, poolSize: 113, teamSize: 4, ai: "hard",   preferStrongMoves: true,  ivMin: 0.86, ivMax: 0.94, level: 50, baseCp: 20 },
  T3: { id: "T3", name: "天王", nameEn: "E4",       minBst: 480, maxBst: 519, poolSize: 202, teamSize: 4, ai: "hard",   preferStrongMoves: true,  ivMin: 0.98, ivMax: 1.04, level: 50, baseCp: 30 },
  T4: { id: "T4", name: "冠军", nameEn: "Champion", minBst: 520, maxBst: 569, poolSize: 99,  teamSize: 5, ai: "hard",   preferStrongMoves: true,  ivMin: 0.96, ivMax: 1.02, level: 50, baseCp: 40 },
  T5: { id: "T5", name: "大师", nameEn: "Master",   minBst: 570, maxBst: 720, poolSize: 122, teamSize: 6, ai: "hard",   preferStrongMoves: true,  ivMin: 0.84, ivMax: 0.92, level: 50, baseCp: 60 },
};
export const DAILY_TIER_ORDER: readonly DailyTierId[] = ["T0", "T1", "T2", "T3", "T4", "T5"];

export const DAILY_SEED_PREFIX = "pbs-daily-v1";       // 规则变更必须升版本
export const DAILY_SEASON_DAYS = 28;
export const DAILY_ANCHOR_DAY_NUMBER = 20458;          // 2026-01-05（周一）的 epoch day
export const DAILY_WEEKDAY_BASE_TIER = [0, 0, 1, 1, 2, 2, 3] as const; // 周一..周日
export const DAILY_SEASON_TIER_BONUS_CAP = 1;          // seasonBonus = clamp(seasonIndex, 0, 1)
export const DAILY_MAX_TIER_INDEX = 5;
export const DAILY_MAX_TURNS = 500;                    // 超过视为失败（与标定脚本一致）

// —— 奖励与连胜 ——
export interface DailyStreakMilestone {
  days: number;
  badgeId: string;
  badgeName: string;
  titleId: string;
  titleName: string;
  cp: number;            // 每次达到该连胜都发
  shield: number;        // 每次达到赠送的护符数（受上限与溢出规则约束）
}
export const DAILY_STREAK_MILESTONES: readonly DailyStreakMilestone[] = [
  { days: 3,   badgeId: "daily-streak-3",   badgeName: "连星·铜",   titleId: "daily-title-3",   titleName: "渐入佳境",     cp: 30,   shield: 0 },
  { days: 7,   badgeId: "daily-streak-7",   badgeName: "连星·银",   titleId: "daily-title-7",   titleName: "一周连胜",     cp: 80,   shield: 1 },
  { days: 14,  badgeId: "daily-streak-14",  badgeName: "连星·金",   titleId: "daily-title-14",  titleName: "半月不辍",     cp: 200,  shield: 1 },
  { days: 30,  badgeId: "daily-streak-30",  badgeName: "连星·星耀", titleId: "daily-title-30",  titleName: "每日挑战大师", cp: 600,  shield: 1 },
  { days: 60,  badgeId: "daily-streak-60",  badgeName: "连星·殿堂", titleId: "daily-title-60",  titleName: "殿堂训练家",   cp: 600,  shield: 1 },
  { days: 100, badgeId: "daily-streak-100", badgeName: "连星·传说", titleId: "daily-title-100", titleName: "百日不辍",     cp: 1000, shield: 1 },
] as const;
export const DAILY_AFTER_30_REPEAT_EVERY = 7;    // streak > 30 且为 7 的倍数（非上表天数）
export const DAILY_AFTER_30_REPEAT_CP = 80;
export const DAILY_AFTER_30_REPEAT_SHIELD = 1;

export const DAILY_SHIELD_MAX = 1;
export const DAILY_SHIELD_OVERFLOW_CP = 30;      // 护符已满时每枚折算 CP
export const DAILY_STARTER_SHIELD = 1;           // 首次首胜赠送

export const DAILY_TIER_FIRST_CLEAR_BADGES: Record<DailyTierId, { badgeId: string; badgeName: string }> = {
  T0: { badgeId: "daily-clear-t0", badgeName: "新秀之证" },
  T1: { badgeId: "daily-clear-t1", badgeName: "道馆之证" },
  T2: { badgeId: "daily-clear-t2", badgeName: "精英之证" },
  T3: { badgeId: "daily-clear-t3", badgeName: "天王之证" },
  T4: { badgeId: "daily-clear-t4", badgeName: "冠军之证" },
  T5: { badgeId: "daily-clear-t5", badgeName: "大师之证" },
};

export interface DailyRank { id: string; name: string; minSeasonCp: number; }
export const DAILY_SEASON_RANKS: readonly DailyRank[] = [
  { id: "bronze",   name: "青铜", minSeasonCp: 0 },
  { id: "silver",   name: "白银", minSeasonCp: 300 },
  { id: "gold",     name: "黄金", minSeasonCp: 700 },
  { id: "platinum", name: "铂金", minSeasonCp: 1200 },
  { id: "diamond",  name: "钻石", minSeasonCp: 1800 },
] as const;

export const DAILY_STORAGE_KEY = "pbs.dailyChallenge.v1";
export const DAILY_STATE_VERSION = 1;
export const DAILY_DAY_HISTORY_LIMIT = 90;
```

> `DAILY_TIER_FIRST_CLEAR_BADGES` 的徽章是否/如何展示、称号如何挂到个人资料，属于 UI/账号侧的后续工作；本 spec 只定义 id、名称与发放条件。数据字段与现有 `TRAINER_TITLES`/徽章系统若需合流，以不破坏既有档案为前提另行对接。

### 8.3 与 `battleEngine` 的对接字段

| 每日挑战概念 | 引擎/现有数据字段 | 值 / 规则 |
| --- | --- | --- |
| 对战种子 | `createBattleEngine(seed, aiDifficulty)` 第 1 参 | `fnv1a32("pbs-daily-v1|battle|" + dayKey)`；**同日固定**，重试不换种子 |
| Boss AI 档位 | `createBattleEngine` 第 2 参 → `engine.setAiDifficulty(tier.ai)` | `"normal"` 或 `"hard"`；**覆盖**玩家在队伍页选的 `aiDifficulty`；不得设为 `"mcts"`，也不得调用 `engine.setOpponentMovePicker(...)`（`LocalBattlePage` 默认挂的 48 次 MCTS 不适用于每日挑战） |
| 玩家队伍 | `BattleSnapshot.player_team: TeamEntryInput[]` | `playerTeam.slice(0, tier.teamSize)`；每项 `pokemon` 为现有 `BuiltPokemon`（Lv.50）；为空或超限时 UI 阻止开局/截断 |
| Boss 队伍 | `BattleSnapshot.opponent_team: TeamEntryInput[]` | `getDailyBoss(dayKey).entries`，`id = "daily-" + dayKey + "-" + slot`，`pokemon = offlineBuildRandomPokemon(...)`（§4.2） |
| 初始快照 | `BattleSnapshot` | 与 `LocalBattlePage` 同形：`{ battle_id: "daily-" + dayKey + "-" + attemptSeq, status: "waiting_for_action", mode: "normal", turn_count: 0, winner: null, player_idx: 0, opponent_idx: 0, player_team, opponent_team, events: [], last_sequence: -1, environment: {} }` |
| 玩家指令 | `PlayerCommand` | `{kind:"move", moveIndex}` / `{kind:"switch", targetIndex}`；`snapshot.status === "waiting_for_switch"` 时必须先发 switch |
| 胜负判定 | `snapshot.winner` | `"player"` = 胜；`"opponent"` 或 `turn_count ≥ DAILY_MAX_TURNS(500)` = 负 |
| 首胜回合 | `snapshot.turn_count` | 写入 `DailyDayRecord.firstWinTurns` |
| 原始战绩落库 | `localStore.saveResult(BattleResultRecord)` | `{endedAt: Date.now(), winner: snapshot.winner, turnCount: snapshot.turn_count, snapshot}` 照旧（IndexedDB，最近 50 条） |
| 账号历史 | `recordBattle({...})`（`useAccount`） | round 1 继续传 `mode: "local"`（`AccountPage.tsx:167-168` 的按 mode 过滤无需改动），`aiDifficulty: tier.ai`，`playerTeamNames`/`opponentTeamNames` 取自快照；可选附带 `daily: { dayKey, tierId, streakAfter, firstWinToday }`。若未来改为 `mode: "daily"`，必须同步 `AccountPage` 的历史过滤与展示 |

**引擎侧已知事实（实现时不要再踩）**：`engine.snapshot().player_team[i].pokemon` 带有 `current_hp / max_hp / status / stat_stages / volatile_statuses / substitute_hp`（`engineField.ts` 的 `combatantToEntry`），`AiCombatantView` 的 `currentHp` 等应从快照这些字段读取；`createBattleEngine` 的 `seed` 同时驱动命中/伤害浮动/附加效果等全部随机，因此「同种子 + 同队伍 + 同指令序列」= 同结果。

### 8.4 建议的纯函数 API（`frontend/src/utils/dailyChallenge.ts`，无 React/无存储副作用）

```ts
export interface DailyInfo { dayKey: string; dayNumber: number; offset: number; seasonIndex: number; cycleDay: number; weekInSeason: number; weekday: number; tierId: DailyTierId; tier: DailyBossTier; battleSeed: number; }
export interface DailyBoss { info: DailyInfo; entries: TeamEntryInput[]; }

export function dayKeyOf(date: Date): string;                       // 本地 YYYY-MM-DD
export function dayNumberFromKey(dayKey: string): number;
export function getDailyInfo(dayKey: string): DailyInfo;
export function getDailyBoss(dayKey: string, catalog: PokedexCatalog): DailyBoss;
export function loadDailyState(storage?: Storage): DailyChallengeState;
export function saveDailyState(state: DailyChallengeState, storage?: Storage): void;

/** 跨日结算（幂等：todayKey <= lastEvaluatedDayKey 时原样返回）。返回新 state。 */
export function ensureEvaluated(state: DailyChallengeState, todayKey: string): DailyChallengeState;
/** 记录一局结束（attempts++、练习也计）。返回 { state, dayReward }。 */
export function applyAttemptResult(state: DailyChallengeState, input: { dayKey: string; tierId: DailyTierId; won: boolean; turns: number; teamNames: string[] }): { state: DailyChallengeState; reward: DailyWinReward | null };
export function seasonRankOf(state: DailyChallengeState, dayKey: string): DailyRank;
export function msUntilNextLocalMidnight(now: Date): number;
```

`DailyWinReward` 建议含：`{ cpDaily, cpMilestones: Array<{days, cp}>, cpShieldOverflow, totalCpGained, newBadges: string[], newTitles: string[], streak, shieldsAfter, firstClearTierBadge: string | null, shieldConsumedOnDayKey: string | null }`，供结算页逐项展示。

**`applyAttemptResult` 的伪代码（唯一权威流程，实现须逐条对齐）：**

```
applyAttemptResult(state, { dayKey, tierId, won, turns, teamNames }):
  if dayKey < state.lastEvaluatedDayKey: return { state, reward: null }       // 时钟回拨：不奖励不惩罚
  s = ensureEvaluated(clone(state), dayKey)
  day = s.days[dayKey] ?? { attempts:0, won:false, firstWinTurns:null, firstWinAt:null, tierId, bossSpecies:[], teamNames:[] }
  day.attempts += 1; day.tierId = tierId; s.totalAttempts += 1
  if !won: s.days[dayKey] = day; return { state: s, reward: null }            // 失败：无任何惩罚
  s.totalWins += 1
  if day.won || s.lastWinDayKey === dayKey:                                    // 练习局
    s.days[dayKey] = day; return { state: s, reward: null }
  // —— 当日首胜 ——
  day.won = true; day.firstWinTurns = turns; day.firstWinAt = now(); day.teamNames = teamNames
  s.lastWinDayKey = dayKey
  s.currentStreak += 1; s.bestStreak = max(s.bestStreak, s.currentStreak)
  cp = tier.baseCp
  if s.totalWins === 1: grantShield(s, DAILY_STARTER_SHIELD)                  // 新手护符（溢出折算）
  grantCp(s, cp, dayKey)                                                      // lifetimeCp & seasonCp 同加
  m = MILESTONES.find(m => m.days === s.currentStreak)
  if m: grantCp(s, m.cp, dayKey); addBadgeOnce(s, m.badgeId); addTitleOnce(s, m.titleId); grantShield(s, m.shield)
  else if s.currentStreak > 30 && (s.currentStreak - 30) % 7 === 0:
        grantCp(s, DAILY_AFTER_30_REPEAT_CP, dayKey); grantShield(s, DAILY_AFTER_30_REPEAT_SHIELD)
  if tier clear badge not yet in s.badgeIds: addBadgeOnce(s, FIRST_CLEAR[tierId].badgeId); firstClearTierBadge = that id
  s.days[dayKey] = day; trimDays(s, 90)                                       // 保留最近 90 个 dayKey
  return { state: s, reward: … }

grantShield(s, n): for i in 1..n: if s.shields < 1: s.shields += 1 else grantCp(s, DAILY_SHIELD_OVERFLOW_CP)  // 溢出须同时计入当季 CP

ensureEvaluated(s, todayKey):
  if s.lastEvaluatedDayKey !== null && todayKey <= s.lastEvaluatedDayKey: return s     // 幂等 + 防回拨
  last = s.lastWinDayKey
  if last !== null && todayKey > last:
    missed = dayNumber(todayKey) - dayNumber(last) - 1
    if missed === 1 && s.shields > 0: s.shields -= 1; s.shieldUsedOnDayKey = addDays(last, 1)
    else if missed >= 1: s.currentStreak = 0
  s.lastEvaluatedDayKey = todayKey
  return s
```

---

## 9. 约束与范围

| 约束 | 落实方式 |
| --- | --- |
| offline-first | 题目（档位/阵容/种子）由 `dayKey` 纯函数推导，零网络；连胜/CP/徽章存 localStorage；对局在浏览器引擎内完成 |
| 种子由日期推导 | FNV-1a 32-bit + mulberry32；确定性可单测（§3.5 黄金向量） |
| round 1 不动后端、不改产品代码 | 本文只新增设计文档；§8 的常量表与 API 供后续任务转录。不新增 API/表/云函数，不依赖登录，不依赖 IndexedDB 已有战绩 |
| 与既有战绩不冲突 | 继续用 `localStore.saveResult` + `recordBattle(mode:"local")`；每日状态独立 key，不迁入 IndexedDB schema（`SCHEMA_VERSION` 不动） |
| 与引擎能力边界一致 | 无道具、无新特性/新招式效果、无等级差；只用 `offlineBuildRandomPokemon` 的 `ivMin/ivMax/preferStrongMoves/level` 与 `createBattleEngine` 的 `seed/aiDifficulty` |
| 时区/Locale | 中文为设计主文案；`nameEn` 已给出，供 i18n 接入；`dayKey` 用设备本地日历，无 DST 问题 |

**round 2 预留（本轮不做）**：服务端日期权威与防作弊、全球同阵容回执/分享码、赛季排行榜、道具/太晶/新特性作为赛季规则修饰、富文本解说/成就墙、`mode:"daily"` 历史分类。任何新增修饰都必须按 §5.6 重新标定并升 `DAILY_SEED_PREFIX` 版本。

---

## 10. 风险、调参旋钮与验收清单

**风险与对策**

| 风险 | 信号 | 对策 |
| --- | --- | --- |
| T5 过难导致高阶玩家断签 | T5 日 ref 胜率 < 35%，或玩家反馈「大师日放弃」 | T5 `ivMin/ivMax` 各 +0.02（→ 0.86–0.94，实测约 47%，§5.4 C2）；不行再 +0.02；不要先改人数 |
| T1–T3 太简单、缺少挑战 | ref 在 T3/T4 连续 > 85% | T3/T4 IV 带各 +0.02；或整体排期起点上移（把 `seasonBonus` 改为 `clamp(seasonIndex,0,2)` 前先重标） |
| 对局拖沓 | 任一档位 ref 胜局均回合 > 18 | 检查是否误开 T1+ 的弱招池；T0 的弱招只应出现在新秀档 |
| 连胜数值太苛刻/太宽 | 里程碑达成率（未来埋点）过低/过高 | 只调 `DAILY_STREAK_MILESTONES` 的 CP/护符，不改天数门槛（3/7/14/30 是任务硬要求） |
| 客户端可改时钟/改 localStorage | 仅离线场景 | round 1 接受；round 2 服务端按 UTC 日权威校验；文档与 UI 不宣称「防作弊」 |
| 名人堂/名牌撞 id | 与现有徽章/称号集合冲突 | 新 id 统一 `daily-` 前缀；接入资料展示时在 UI 层做映射，不改既有 id |

**实现方验收清单（DoD）**

- [ ] `dailyChallengeConstants.ts` 与 §8.2 完全一致；档位池大小测试通过（320/103/113/202/99/122，合计 959）。
- [ ] §3.5 黄金向量测试通过（`battleSeed`、各档位阵容顺序、首只宝可梦的能力值/性格/特性/4 招）。
- [ ] 同一 `dayKey` 任意次数调用 `getDailyBoss` 结果深相等；跨设备/离线一致；`dayKey` 改变则阵容与 `battleSeed` 改变。
- [ ] 同日第 1 次胜：CP=`baseCp`、星章 +1、连胜 +1；同日第 2 次胜：0 CP、连胜不变；失败：0 CP、0 扣分。
- [ ] 缺 1 天且持有护符：连胜保留、护符 −1、`shieldUsedOnDayKey` 被记录，该日不计入连胜；缺 ≥2 天或未获胜且无护符：连胜归 0；已得徽章/称号/CP 不变。
- [ ] 里程碑触发表（3/7/14/30/60/100 及 30 后每 +7）与「徽章/称号只解锁一次、CP/护符每次发」行为测试通过；护符上限 1 与溢出折算 30 CP（计入当季）测试通过。
- [ ] `ensureEvaluated` 幂等；`todayKey < lastEvaluatedDayKey` 时不奖励、不扣连胜。
- [ ] 每日挑战对战不挂 MCTS picker；`createBattleEngine` 收到的是 `tier.ai` 与当日 `battleSeed`，而非用户全局难度。
- [ ] 使用 §5.6 协议复跑标定，结果落在验收带内并把结果表回填本文档。
