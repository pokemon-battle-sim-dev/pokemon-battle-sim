import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PokedexCatalog, PokemonProfile } from "../../../types";
import { TeamPoolGrid } from "./TeamPoolGrid";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

function profile(id: number, name: string, types: string[]): PokemonProfile {
  return {
    id,
    name,
    weight: 60,
    height: 10,
    base_experience: 60,
    types,
    stats: { hp: 45, attack: 50, defense: 50 },
    abilities: ["Overgrow"],
    hidden_abilities: [],
    move_names: [],
    level_up_moves: [],
  };
}

const catalog = {
  names: ["bulbasaur", "charmander"],
  pokemon: {
    bulbasaur: profile(1, "bulbasaur", ["grass"]),
    charmander: profile(4, "charmander", ["fire"]),
  },
  moves: {},
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
} as unknown as PokedexCatalog;

const noop = () => undefined;

function renderPool(teamLength: number): string {
  return renderToStaticMarkup(
    createElement(TeamPoolGrid, {
      catalog,
      teamLength,
      onAddRecommended: noop,
      onOpenBuilder: noop,
    }),
  );
}

describe("TeamPoolGrid", () => {
  it("renders the always-visible searchable pool with both species and enabled quick adds", () => {
    const html = renderPool(0);
    expect(html).toContain('type="search"');
    expect(html).toContain('aria-label="pokedex.searchPlaceholder"');
    expect(html).toContain("bulbasaur");
    expect(html).toContain("charmander");
    expect(html.match(/aria-label="builderUi\.pool\.quickAddAria"/g)).toHaveLength(2);
    expect(html).not.toContain('role="status"');
    expect(html).toContain('aria-pressed="false"');
  });

  it("disables quick add at six members and shows the team-full notice", () => {
    const html = renderPool(6);
    expect(html).toContain("team.teamFull");
    expect(html).toContain('role="status"');
    const quickAdds = [...html.matchAll(/<button([^>]*)aria-label="builderUi\.pool\.quickAddAria"([^>]*)>/g)];
    expect(quickAdds).toHaveLength(2);
    for (const match of quickAdds) {
      expect(`${match[1]} ${match[2]}`).toMatch(/\sdisabled(?:=""|\s|$)/);
    }
  });

  it("keeps the customize button available at full capacity so a member can be replaced", () => {
    const html = renderPool(6);
    expect(html.match(/aria-label="builderUi\.pool\.customizeAria"/g)).toHaveLength(2);
    const quickAdds = [...html.matchAll(/<button([^>]*)aria-label="builderUi\.pool\.quickAddAria"([^>]*)>/g)];
    expect(quickAdds).toHaveLength(2);
  });
});
