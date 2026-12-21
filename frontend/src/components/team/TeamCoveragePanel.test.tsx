import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { BuiltPokemon } from "../../types";
import { TeamCoveragePanel } from "./TeamCoveragePanel";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

// Full Gen 6+ defensive chart, same factual matrix used by typeCoverage.test.ts.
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

function built(id: number, name: string, types: string[]): { pokemon: BuiltPokemon } {
  return { pokemon: { id, name, types, level: 50 } as unknown as BuiltPokemon };
}

function renderPanel(team: { pokemon: BuiltPokemon }[]): string {
  return renderToStaticMarkup(createElement(TeamCoveragePanel, { team, chart: CHART }));
}

describe("TeamCoveragePanel", () => {
  it("renders the insight block before the score with all four KPI chips", () => {
    const html = renderPanel([built(4, "charmander", ["fire"])]);
    const insightAt = html.indexOf("tb-insight");
    const scoreAt = html.indexOf('class="tb-score"');
    const kpisAt = html.indexOf("rating-breakdown-grid");
    expect(insightAt).toBeGreaterThan(-1);
    expect(scoreAt).toBeGreaterThan(insightAt);
    expect(kpisAt).toBeGreaterThan(scoreAt);
    for (const key of ["coverage.kpiCoverage", "coverage.kpiAvgMon", "coverage.kpiSpread", "coverage.kpiArchetype"]) {
      expect(html).toContain(key);
    }
    expect(html).toContain("tb-insight__rows");
  });

  it("keeps the three-row insight summary when the squad has no shared weakness", () => {
    const html = renderPanel([
      built(589, "escavalier", ["bug", "steel"]),
      built(445, "garchomp", ["dragon", "ground"]),
      built(580, "ducklett", ["water", "flying"]),
    ]);
    expect(html.match(/class="tb-insight__row"/g)).toHaveLength(3);
    expect(html).toContain("coverage.wellBalanced");
  });

  it("always renders the 18-cell defensive matrix with severity tones", () => {
    const html = renderPanel([built(4, "charmander", ["fire"])]);
    expect(html.match(/class="tb-type-cell tb-type-cell--/g)).toHaveLength(18);
    expect(html).toContain("tb-type-cell--critical");
    expect(html).toContain("tb-type-cell--resisted");
    expect(html).toContain("coverage.title");
  });
});
