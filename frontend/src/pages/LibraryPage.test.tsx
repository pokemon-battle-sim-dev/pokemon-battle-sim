import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { MoveProfile, PokedexCatalog, PokemonProfile } from "../types";
import { HEADER_PAGE_KEYS } from "../components/AppHeader";
import {
  buildAbilityRows,
  buildMoveRows,
  filterAbilityRows,
  filterMoveRows,
  LibraryPage,
} from "./LibraryPage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: { count?: number }) =>
        typeof options?.count === "number" ? `${key}:${options.count}` : key,
    }),
  };
});

function makeMove(
  name: string,
  moveType: string,
  damageClass: string,
  power: number
): MoveProfile {
  return {
    name,
    power,
    accuracy: 100,
    pp: 15,
    current_pp: 15,
    move_type: moveType,
    damage_class: damageClass,
    effect_chance: null,
    effect_entries: [`${name} description`],
  };
}

function makePokemon(
  id: number,
  name: string,
  types: string[],
  abilities: string[],
  hiddenAbilities: string[]
): PokemonProfile {
  return {
    id,
    name,
    weight: 1,
    height: 1,
    base_experience: 1,
    types,
    stats: {},
    abilities,
    hidden_abilities: hiddenAbilities,
    move_names: [],
    level_up_moves: [],
  };
}

const catalog: PokedexCatalog = {
  names: ["pikachu", "charizard"],
  pokemon: {
    pikachu: makePokemon(25, "pikachu", ["electric"], ["static"], ["lightning-rod"]),
    charizard: makePokemon(6, "charizard", ["fire", "flying"], ["blaze"], ["solar-power"]),
  },
  moves: {
    "thunder-punch": makeMove("thunder-punch", "electric", "physical", 75),
    "shadow-force": makeMove("shadow-force", "shadow", "special", 120),
    "swords-dance": makeMove("swords-dance", "normal", "status", 0),
    ...Object.fromEntries(
      Array.from({ length: 42 }, (_, index) => [
        `move-${index}`,
        makeMove(`move-${index}`, "normal", "physical", 40 + index),
      ])
    ),
  },
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
};

const html = renderToStaticMarkup(createElement(LibraryPage, { catalog }));
const smallHtml = renderToStaticMarkup(
  createElement(LibraryPage, {
    catalog: {
      ...catalog,
      moves: {
        "thunder-punch": catalog.moves["thunder-punch"],
        "shadow-force": catalog.moves["shadow-force"],
        "swords-dance": catalog.moves["swords-dance"],
      },
    },
  })
);

describe("LibraryPage", () => {
  it("renders catalog counts and an honest zero-item tab", () => {
    expect(html).toMatch(/data-testid="library-count-moves"[^>]*>library\.counts\.moves:45</);
    expect(html).toMatch(/data-testid="library-count-abilities"[^>]*>library\.counts\.abilities:4</);
    expect(html).toMatch(/data-testid="library-count-items"[^>]*>library\.counts\.items:0</);
    expect(html).toMatch(/data-testid="library-tab-count-items"[^>]*>0</);
    expect(html).toContain("library.catalogNote");
  });

  it("paginates the move table and cards to 40 rows by default", () => {
    expect((html.match(/<tr\b/g) ?? []).length).toBe(41);
    const cards = html.match(
      /data-testid="library-moves-cards"[\s\S]*?<\/ul>/
    )?.[0] ?? "";
    expect((cards.match(/<li\b/g) ?? []).length).toBe(40);
    expect(html).toContain("library.showMore");
  });

  it("offers canonical type filters plus discovered extras such as shadow", () => {
    expect(html).toContain('data-testid="library-type-all"');
    expect(html).toContain('data-testid="library-type-fire"');
    expect(html).toContain('data-testid="library-type-shadow"');
  });

  it("maps the Library shell header to the Library label", () => {
    expect(HEADER_PAGE_KEYS.library).toBe("nav.library");
  });

  it("filters moves by type, category and case-insensitive query", () => {
    const moves = buildMoveRows(catalog);
    expect(filterMoveRows(moves, "", "shadow", "all").map((move) => move.key)).toEqual([
      "shadow-force",
    ]);
    expect(
      filterMoveRows(moves, "", "electric", "physical").map((move) => move.key)
    ).toEqual(["thunder-punch"]);
    expect(filterMoveRows(moves, "SWORDS", null, "all").map((move) => move.key)).toEqual([
      "swords-dance",
    ]);
    expect(
      filterMoveRows(moves, "shadow-force description", null, "all").map(
        (move) => move.key
      )
    ).toEqual(["shadow-force"]);
  });

  it("filters abilities by availability, holder type and holder name", () => {
    const abilities = buildAbilityRows(catalog);
    expect(
      filterAbilityRows(abilities, "", null, "hidden")
        .map((ability) => ability.key)
        .sort()
    ).toEqual(["lightning-rod", "solar-power"]);
    expect(
      filterAbilityRows(abilities, "pikachu", "electric", "all").map(
        (ability) => ability.key
      )
    ).toEqual(["lightning-rod", "static"]);
  });

  it("shows move numbers and effect text from the catalog", () => {
    expect(smallHtml).toContain("Thunder Punch");
    expect(smallHtml).toContain("thunder-punch description");
    expect(smallHtml).toContain("library.moveCategories.physical");
    expect(smallHtml).toContain("library.moveCategories.special");
    expect(smallHtml).toContain("library.moveCategories.status");
  });

  it("renders a loading state before the catalog is available", () => {
    const loading = renderToStaticMarkup(
      createElement(LibraryPage, { catalog: null })
    );
    expect(loading).toContain('data-testid="library-loading"');
    expect(loading).toContain("library.loadingTitle");
    expect(loading).not.toContain('data-testid="library-moves-table"');
  });
});
