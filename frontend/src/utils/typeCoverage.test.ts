import { describe, expect, it, vi } from "vitest";
import {
  analyzeTeam,
  computeTeamCoverage,
  rateTeam,
  type TeamAnalysis,
} from "./typeCoverage";
import type { BuiltPokemon, PokemonProfile } from "../types";

// typeCoverage -> format -> i18n 的加载链在 node 环境下会因缺少 `document`
// 而崩溃，这里用一个轻量 mock 短路掉 i18n 的 DOM 副作用。
vi.mock("../i18n", () => ({
  default: { t: (k: string) => k, changeLanguage: () => {} },
}));

// 完整的 18 属性相克表（Gen 6+ 标准，attack -> defense 倍率）。
// 这是宝可梦官方规则的事实数据，独立于任何参考实现。
const CHART: Record<string, Record<string, number>> = {
  normal: { rock: 0.5, ghost: 0, steel: 0.5 },
  fire: { fire: 0.5, water: 0.5, grass: 2, ice: 2, bug: 2, rock: 0.5, dragon: 0.5, steel: 2 },
  water: { fire: 2, water: 0.5, grass: 0.5, ground: 2, rock: 2, dragon: 0.5 },
  electric: { water: 2, electric: 0.5, grass: 0.5, ground: 0, flying: 2, dragon: 0.5 },
  grass: { fire: 0.5, water: 2, grass: 0.5, poison: 0.5, ground: 2, flying: 0.5, bug: 0.5, rock: 2, dragon: 0.5, steel: 0.5 },
  ice: { fire: 0.5, water: 0.5, grass: 2, ice: 0.5, ground: 2, flying: 2, dragon: 2, steel: 0.5 },
  fighting: { normal: 2, ice: 2, poison: 0.5, flying: 0.5, psychic: 0.5, bug: 0.5, rock: 2, ghost: 0, dark: 2, steel: 2, fairy: 0.5 },
  poison: { grass: 2, poison: 0.5, ground: 0.5, rock: 0.5, ghost: 0.5, steel: 0, fairy: 2 },
  ground: { fire: 2, electric: 2, grass: 0.5, poison: 2, flying: 0, bug: 0.5, rock: 2, steel: 2 },
  flying: { electric: 0.5, grass: 2, fighting: 2, bug: 2, rock: 0.5, steel: 0.5 },
  psychic: { fighting: 2, poison: 2, psychic: 0.5, dark: 0, steel: 0.5 },
  bug: { fire: 0.5, grass: 2, fighting: 0.5, poison: 0.5, flying: 0.5, psychic: 2, ghost: 0.5, dark: 2, steel: 0.5, fairy: 0.5 },
  rock: { fire: 2, ice: 2, fighting: 0.5, ground: 0.5, flying: 2, bug: 2, steel: 0.5 },
  ghost: { normal: 0, psychic: 2, ghost: 2, dark: 0.5 },
  dragon: { dragon: 2, steel: 0.5, fairy: 0 },
  dark: { fighting: 0.5, psychic: 2, ghost: 2, dark: 0.5, fairy: 0.5 },
  steel: { fire: 0.5, water: 0.5, electric: 0.5, ice: 2, rock: 2, steel: 0.5, fairy: 2 },
  fairy: { fire: 0.5, fighting: 2, poison: 0.5, dragon: 2, dark: 2, steel: 0.5 },
};

// analyzeTeam 只读取 member.pokemon.name / .types，构造最小形状即可。
function member(name: string, types: string[]): { pokemon: { name: string; types: string[] } } {
  return { pokemon: { name, types } };
}

// computeTeamCoverage 的参数类型要求 BuiltPokemon，用断言构造最小形状。
function built(name: string, types: string[]): { pokemon: BuiltPokemon } {
  return { pokemon: { name, types } as unknown as BuiltPokemon };
}

describe("analyzeTeam", () => {
  it("单火系：进攻覆盖 / 共享弱点 / 防御抵抗", () => {
    const a = analyzeTeam([member("charmander", ["fire"])], CHART);
    // fire 对 grass/ice/bug/steel 为 2×
    expect([...a.strengths].sort()).toEqual(["bug", "grass", "ice", "steel"]);
    // 被 water/ground/rock 克制
    expect(a.weaknesses).toEqual({ water: 1, ground: 1, rock: 1 });
    // 抵抗 fire/grass/ice/bug/steel/fairy
    expect(a.defensiveCoverage).toEqual({ fire: 1, grass: 1, ice: 1, bug: 1, steel: 1, fairy: 1 });
  });

  it("双属性相乘：火+飞行被岩石 4× 克制、被地面免疫", () => {
    const a = analyzeTeam([member("charizard", ["fire", "flying"])], CHART);
    // rock 对 fire 2×、对 flying 2× → 4×，判定为弱点
    expect(a.weaknesses.rock).toBe(1);
    // electric 对 flying 2× → 弱点
    expect(a.weaknesses.electric).toBe(1);
    // ground 对 flying 0× → 免疫，归入抵抗而非弱点
    expect(a.weaknesses.ground).toBeUndefined();
    expect(a.defensiveCoverage.ground).toBe(1);
  });

  it("免疫（×0）归入防御抵抗", () => {
    const a = analyzeTeam([member("bird", ["flying"])], CHART);
    expect(a.defensiveCoverage.ground).toBe(1);
    expect(a.weaknesses.ground).toBeUndefined();
  });

  it("共享弱点：弱者须多于抵抗者才计入", () => {
    // 两只火系都弱水 → water 是共享弱点，count=2
    const bothFire = analyzeTeam([member("a", ["fire"]), member("b", ["fire"])], CHART);
    expect(bothFire.weaknesses.water).toBe(2);
    // 火 + 水：水被 1 只弱、1 只抵抗 → 不计为共享弱点
    const mixed = analyzeTeam([member("a", ["fire"]), member("b", ["water"])], CHART);
    expect(mixed.weaknesses.water).toBeUndefined();
  });
});

describe("rateTeam", () => {
  it("公式：50 + 进攻*2 + 抵抗*1.5 - 弱点*7.5", () => {
    const a = analyzeTeam([member("charmander", ["fire"])], CHART);
    // offense=4, resist=6, weak=3 → 50+8+9-22.5 = 44.5 → 45
    expect(rateTeam(a, 1)).toEqual({ score: 45, grade: "fair" });
  });

  it("空队 building", () => {
    expect(rateTeam(analyzeTeam([], CHART), 0)).toEqual({ score: 0, grade: "building" });
  });

  it("满员 +5 加成", () => {
    const analysis: TeamAnalysis = {
      strengths: new Set(["grass", "ice", "bug", "steel"]),
      weaknesses: { water: 1, ground: 1, rock: 1 },
      defensiveCoverage: { fire: 1, grass: 1, ice: 1, bug: 1, steel: 1, fairy: 1 },
    };
    expect(rateTeam(analysis, 5).score).toBe(45);
    expect(rateTeam(analysis, 6).score).toBe(50);
  });

  it("grade 边界：82→excellent / 66→solid / 44→fair / 43→weak", () => {
    const strengthSet = (n: number) => new Set(Array.from({ length: n }, (_, i) => `t${i}`));
    expect(rateTeam({ strengths: strengthSet(16), weaknesses: {}, defensiveCoverage: {} }, 1).grade).toBe("excellent");
    expect(rateTeam({ strengths: strengthSet(8), weaknesses: {}, defensiveCoverage: {} }, 1).grade).toBe("solid");
    expect(rateTeam({ strengths: new Set(), weaknesses: { a: 1 }, defensiveCoverage: { x: 1 } }, 1).grade).toBe("fair");
    expect(rateTeam({ strengths: new Set(), weaknesses: { a: 1 }, defensiveCoverage: {} }, 1).grade).toBe("weak");
  });

  it("clamp 5..100", () => {
    const weakMany: Record<string, number> = {};
    for (let i = 0; i < 10; i++) weakMany[`w${i}`] = 1;
    expect(rateTeam({ strengths: new Set(), weaknesses: weakMany, defensiveCoverage: {} }, 1).score).toBe(5);

    const strongMany = new Set(Array.from({ length: 40 }, (_, i) => `s${i}`));
    expect(rateTeam({ strengths: strongMany, weaknesses: {}, defensiveCoverage: {} }, 1).score).toBe(100);
  });
});

describe("computeTeamCoverage", () => {
  it("空队返回 building 与空结果", () => {
    const c = computeTeamCoverage([], CHART);
    expect(c.score).toBe(0);
    expect(c.grade).toBe("building");
    expect(c.grid).toEqual({});
    expect(c.segments).toEqual([]);
    expect(c.suggestions).toEqual([]);
    expect(c.topWeak).toBeNull();
    expect(c.topResist).toBeNull();
    expect(c.topUnresisted).toBeNull();
    expect(c.suggestedType).toBeNull();
  });

  it("单火系：grid 分段与 insight", () => {
    const c = computeTeamCoverage([built("charmander", ["fire"])], CHART);
    // 共享弱点 → critical
    expect(c.grid.water).toBe("critical");
    expect(c.grid.ground).toBe("critical");
    expect(c.grid.rock).toBe("critical");
    // 有防御抵抗 → resisted
    expect(c.grid.fire).toBe("resisted");
    // 无抵抗、无进攻覆盖 → unresisted
    expect(c.grid.normal).toBe("unresisted");
    // 最严重共享弱点（count 并列时按字母序）
    expect(c.topWeak).toEqual(["ground", 1]);
    // 最佳防御覆盖类型
    expect(c.topResist).toEqual(["bug", 1]);
    // 最该补的未抵抗类型
    expect(c.topUnresisted).toBe("fighting");
    // 推荐反制属性
    expect(c.suggestedType).toBe("grass");
  });

  it("covered/total 计数", () => {
    const c = computeTeamCoverage([built("charmander", ["fire"])], CHART);
    expect(c.total).toBe(18);
    // resisted(6) + neutral(0) = 6
    expect(c.covered).toBe(6);
  });

  it("带 pokemonIndex 时给出按增益降序的建议", () => {
    const index: Record<string, PokemonProfile> = {
      bulbasaur: { id: 1, name: "bulbasaur", types: ["grass", "poison"] } as unknown as PokemonProfile,
      squirtle: { id: 7, name: "squirtle", types: ["water"] } as unknown as PokemonProfile,
      charmander: { id: 4, name: "charmander", types: ["fire"] } as unknown as PokemonProfile,
      geodude: { id: 74, name: "geodude", types: ["rock", "ground"] } as unknown as PokemonProfile,
    };
    const c = computeTeamCoverage([built("charmander", ["fire"])], CHART, index);
    expect(c.suggestions.length).toBeGreaterThan(0);
    // 建议不含已在队内的宝可梦
    expect(c.suggestions.map((s) => s.name)).not.toContain("charmander");
    // 按增益降序
    for (let i = 1; i < c.suggestions.length; i++) {
      expect(c.suggestions[i - 1].gain).toBeGreaterThanOrEqual(c.suggestions[i].gain);
    }
    // 每条建议的增益为正
    expect(c.suggestions.every((s) => s.gain > 0)).toBe(true);
  });
});

describe("边界场景补充", () => {
  it("多属性多成员混合队伍：综合评分与覆盖统计", () => {
    const team = [
      member("a", ["fire"]),
      member("b", ["water"]),
      member("c", ["grass"]),
    ];
    const a = analyzeTeam(team, CHART);
    // 进攻覆盖：fire(4) ∪ water(3) ∪ grass(3) = 8 个属性
    expect(a.strengths.size).toBe(8);
    // 火/水/草是经典互补核，没有 ≥2 名成员被同一属性 2× 克制
    expect(a.weaknesses).toEqual({});
    // 防御覆盖：9 种攻击属性至少被一名成员抵抗
    expect(Object.keys(a.defensiveCoverage).length).toBe(9);
    // 50 + 8*2 + 9*1.5 - 0 = 79.5 → 80，评级 solid
    expect(rateTeam(a, 3)).toEqual({ score: 80, grade: "solid" });
  });

  it("满员 +5 与共享弱点并存：6 人比 5 人多 5 分", () => {
    const five = Array.from({ length: 5 }, (_, i) => member(`f${i}`, ["fire"]));
    const six = Array.from({ length: 6 }, (_, i) => member(`f${i}`, ["fire"]));
    const a5 = analyzeTeam(five, CHART);
    const a6 = analyzeTeam(six, CHART);
    // 共享弱点计数随成员数增长
    expect(a5.weaknesses.water).toBe(5);
    expect(a6.weaknesses.water).toBe(6);
    // 除满员 +5 外其它维度一致：45 vs 50
    expect(rateTeam(a5, 5).score).toBe(45);
    expect(rateTeam(a6, 6).score).toBe(50);
  });

  it("多个未抵抗属性并列时按 THREAT_ORDER 而非字母序", () => {
    const c = computeTeamCoverage([built("squirtle", ["water"])], CHART);
    // 单水系：fairy 与 bug 均为"未抵抗"；按字母序会选 bug，
    // 但 THREAT_ORDER 中 fairy 排最前，应返回 fairy。
    expect(c.grid.fairy).toBe("unresisted");
    expect(c.grid.bug).toBe("unresisted");
    expect(c.topUnresisted).toBe("fairy");
  });

  it("推荐增益相同时按 id 升序（次级排序）", () => {
    const index = {
      venusaur: { id: 3, name: "venusaur", types: ["grass", "poison"] },
      bulbasaur: { id: 1, name: "bulbasaur", types: ["grass", "poison"] },
      ivysaur: { id: 2, name: "ivysaur", types: ["grass", "poison"] },
    } as unknown as Record<string, PokemonProfile>;
    const c = computeTeamCoverage([built("charmander", ["fire"])], CHART, index);
    // 三个同属性宝可梦增益一致 → 按 id 升序
    expect(c.suggestions.map((s) => s.id)).toEqual([1, 2, 3]);
    expect(new Set(c.suggestions.map((s) => s.gain)).size).toBe(1);
  });

  it("无正向增益候选时返回空数组", () => {
    const index = {
      "charmander-clone": { id: 99, name: "charmander-clone", types: ["fire"] },
    } as unknown as Record<string, PokemonProfile>;
    const c = computeTeamCoverage([built("charmander", ["fire"])], CHART, index);
    // 冗余同属性宝可梦不提升分数 → 无推荐
    expect(c.suggestions).toEqual([]);
  });

  it("18 属性分段统计始终满足总数一致性", () => {
    const teams = [
      [built("a", ["fire"])],
      [built("a", ["fire"]), built("b", ["water"]), built("c", ["grass"])],
      [built("a", ["ghost"]), built("b", ["steel"])],
      [
        built("a", ["fire"]),
        built("b", ["flying"]),
        built("c", ["electric"]),
        built("d", ["dragon"]),
        built("e", ["dark"]),
        built("f", ["normal"]),
      ],
    ];
    for (const team of teams) {
      const c = computeTeamCoverage(team, CHART);
      expect(c.total).toBe(18);
      expect(Object.keys(c.grid).length).toBe(18);
      const seg: Record<string, number> = {
        resisted: 0,
        neutral: 0,
        unresisted: 0,
        critical: 0,
      };
      for (const v of Object.values(c.grid)) seg[v]++;
      expect(seg.resisted + seg.neutral + seg.unresisted + seg.critical).toBe(18);
      expect(c.covered).toBe(seg.resisted + seg.neutral);
    }
  });
});
