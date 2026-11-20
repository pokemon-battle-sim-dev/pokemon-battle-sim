# 招式精准性审计报告

> 生成日期：2026-11-21
> 审计范围：本地 PokéAPI 全部 **937** 个招式（注意：非 947——本地数据源共 937 条，已含 36 个 Z-Move 与 19 个 Max Move；与官方在线 PokéAPI 938 条仅差 `nihil-light` 一个 Gen 9 新招式）

---

## 0. 结论摘要

现有验证（`scripts/verify_all_moves.py`）只证明「每个招式都**产生了某种可观察效果**、无运行时异常、无静默回退到 not-implemented」。**但它不保证效果「精准」**。

本次审计发现三类**精准性缺口**：

| 类别 | 数量 | 严重度 | 说明 |
|------|------|--------|------|
| ① 条件触发招式被简化为固定威力 | **~27 个** | 高 | 威力翻倍/先制/失败条件等关键机制缺失 |
| ② 未支持的异常状态（ailment） | **8 个招式** | 中 | 异常被静默丢弃（其中 7 个已由名字单独实现，1 个真缺失） |
| ③ 数据解析层隐患 | **若干** | 低 | 威力/几率/命中次数基本正确，个别待核实 |

**核心结论**：937 个招式「全部能跑、全部有动作」，但 **约 27 个招式的战斗规则（威力翻倍条件、先制、失败条件）被简化**，与官方规则不符。这是本次要解决的重点。

---

## 1. 条件触发招式（高优先级，精准性核心缺口）

以下招式在官方规则中，其**威力/优先级/是否生效取决于某个条件**，但当前引擎只按固定威力处理，条件完全未实现：

| 招式 | 官方规则 | 当前状态 |
|------|----------|----------|
| `acrobatics`（杂技） | 使用者**未携带道具**时威力 55→**110 翻倍** | 固定 55 |
| `assurance`（连打） | 目标**本回合已受伤害**时威力 60→**120** | 固定 60 |
| `avalanche`（雪崩） | 使用者**本回合已受伤害**时威力 60→**120** | 固定 60 |
| `bolt-beak`（电喙） | **先手**时威力 85→**170** | 固定 85 |
| `fishious-rend`（鱼跃冲顶） | **先手**时威力 85→**170** | 固定 85 |
| `knock-off`（拍落） | 目标**持道具**时威力 65→**97.5（×1.5）** | 固定 65，且不拍落道具 |
| `payback`（报复） | 目标**本回合已行动**时威力 50→**100** | 固定 50 |
| `revenge`（报复） | 使用者**本回合已受伤害**时威力 60→**120** | 固定 60 |
| `lash-out`（逆鳞·恶） | 使用者**能力本回合被降低**时威力 75→**150** | 固定 75 |
| `stored-power`（辅助力量） | 威力 = **20 + 20×能力提升总阶数**（上限 860） | 固定 20 |
| `power-trip`（恶意追击） | 同上（恶系版） | 固定 20 |
| `rising-voltage`（上升电压） | **电场**下威力 70→**140** | 固定 70 |
| `grassy-glide`（草滑梯） | **草地下先制 +1** | 无先制 |
| `smelling-salts`（破麻） | 目标**麻痹**时威力翻倍 70→**140** 并解除麻痹 | 固定 70 |
| `wake-up-slap`（破睡） | 目标**睡眠**时威力翻倍 70→**140** 并唤醒 | 固定 70 |
| `stomping-tantrum`（跺脚） | **上回合招式失败**时威力 75→**150** | 固定 75 |
| `fake-out`（击掌奇袭） | 仅**出场首回合**可用，命中后必畏缩 | 无回合限制、无畏缩 |
| `first-impression`（迎头一击） | 仅**出场首回合**可用 | 无限制 |
| `feint`（佯攻） | 可**破除保护**并造成伤害 | 无破保护 |
| `sucker-punch`（突袭） | 目标**用攻击招式**才生效且先手，否则失败 | 无条件、无失败 |
| `focus-punch`（真气拳） | 使用前**若受伤害则失败**（先制 -3） | 无条件、不失败 |
| `upper-hand`（先手反击） | 目标**用先制招式**时先手并使其畏缩 | 无触发 |
| `throat-chop`（封喉） | 命中后目标 **2 回合无法用声音招式** | 仅伤害，无 silence 状态 |
| `smack-down`（击落） | 击落飞行/飘浮目标（使其被地面招式命中） | 仅伤害 |
| `thousand-arrows`（千箭齐发） | 击落飞行目标 | 仅伤害 |
| `tri-attack`（三重攻击） | 20% 概率随机烧伤/麻痹/冰冻 | 无异常（PokéAPI 标注 unknown） |
| `pursuit`（追击） | 目标**本回合换人**时威力翻倍并先手 | 无实现 |

> 说明：`facade`、`hex`、`venoshock`、`brine` 四个条件招式**已正确实现**（`src/damage.py` 有对应 ×2 逻辑），不在缺口清单内。

---

## 2. 未支持的异常状态（中优先级）

8 个招式的 `meta.ailment` 不在 `SUPPORTED_AILMENTS` 集合内，`maybe_apply_ailment` 会静默跳过：

| ailment | 招式 | 实际处理情况 |
|---------|------|--------------|
| `silence` | `throat-chop` | **真缺失**（见上表） |
| `disable` | `disable` | ✅ 已由招式名单独实现（禁用目标上次招式 4 回合） |
| `embargo` | `embargo` | ✅ 已单独实现（5 回合禁止道具） |
| `heal-block` | `heal-block` | ✅ 已单独实现（5 回合禁止回复） |
| `ingrain` | `ingrain` | ✅ 已单独实现（扎根，每回合回血 1/16） |
| `torment` | `torment` | ✅ 已单独实现（禁止连续使用同一招式） |
| `tar-shot` | `tar-shot` | ✅ 已单独实现（降速 + 火系翻倍） |
| `no-type-immunity` | `foresight`/`miracle-eye`/`odor-sleuth` | ✅ 已单独实现（识破，忽略幽灵/恶免疫） |

**结论**：8 个里只有 `throat-chop` 的 `silence` 是真正缺失的，其余 7 个已通过招式名单独实现，`SUPPORTED_AILMENTS` 未收录它们但功能正常。

---

## 3. 数据解析层（低优先级，基本精准）

- **特殊威力/固定伤害招式**（35 个）：`dragon-rage`、`sonic-boom`、`seismic-toss`、`night-shade`、`super-fang`、`natures-madness`、`guardian-of-alola`、`endeavor`、`final-gambit`、`counter`、`mirror-coat`、`metal-burst`、`bide`、`present`、OHKO 四件套、以及重量/速度/HP 相关（`grass-knot`/`low-kick`/`heat-crash`/`heavy-slam`/`electro-ball`/`gyro-ball`/`flail`/`reversal`/`crush-grip`/`wring-out`/`hard-press` 等）**均已实现**，数值符合官方公式。
- **伤害+异常招式的异常几率**（86 个）：`ailment_chance` 从 PokéAPI 正确读取（如 `poison-sting` 30%、`poison-fang` 50%、`dynamic-punch` 100%、`body-slam` 30%），应用逻辑正确。
- **优先级**（priority）：全部正确读取（`protect` 系 +4、`fake-out` +3、`extreme-speed` +2、`trick-room` -7 等）。
- **多段命中**（min_hits/max_hits）：2-5 段分布权重（3/3/1/1）、`triple-axel`/`triple-kick` 每段递增、`population-bomb` 逐段命中判定均已实现。
- **蓄力招式**（bounce/dig/dive/fly 等）：两段式蓄力 + 半无敌 + 特定招式克制已实现。

---

## 4. 建议修复优先级

1. **第一批（高）**：实现 27 个条件触发招式的条件判定。其中大部分是「威力翻倍」类，可在 `calculate_damage` 里加条件分支（模式类似已有的 `facade`/`hex`/`brine`）；少数需要新状态（`throat-chop` 的 silence、`fake-out`/`first-impression` 的首回合、`feint` 的破保护、`sucker-punch`/`focus-punch` 的失败条件）。
2. **第二批（中）**：`throat-chop` 补 `silence` 易变状态（2 回合禁声音）。
3. **第三批（低）**：`tri-attack`、`smack-down`、`thousand-arrows` 的 PokéAPI `unknown` ailment 按官方规则补特殊处理。

---

## 附：审计脚本

- `scripts/audit_move_accuracy.py`：本报告的数据来源，可重复运行。
- 运行方式：`RUN_LOCAL_POKEAPI_TESTS=1 python scripts/audit_move_accuracy.py`
