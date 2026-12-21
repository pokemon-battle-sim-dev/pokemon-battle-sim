import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { KANTO_GYMS, KANTO_LEADERS, KANTO_LEAGUE } from "../data/gyms";
import type { PokedexCatalog } from "../types";
import { GymsPage } from "./GymsPage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string) => key,
      i18n: { language: "en" },
    }),
  };
});

// Only `pokemon[species].types` is read by the page, so a tiny fake catalog
// is enough to exercise the super-effective "what to bring" counters.
const catalog = {
  pokemon: {
    geodude: { types: ["rock", "ground"] },
    onix: { types: ["rock", "ground"] },
  },
} as unknown as PokedexCatalog;

const html = renderToStaticMarkup(createElement(GymsPage, { catalog: null }));
const catalogHtml = renderToStaticMarkup(createElement(GymsPage, { catalog }));

function cardIdsIn(fragment: string): string[] {
  return [...fragment.matchAll(/data-testid="gym-card-([a-z0-9-]+)"/g)].map((match) => match[1]);
}

describe("GymsPage", () => {
  it("renders the ladder as cards: eight gyms, then the Elite Four and the Champion", () => {
    expect(html).toContain('data-testid="gyms-page"');
    expect(html).toContain('href="#/"');
    expect(html).toContain('id="gyms-title"');
    expect(html).toContain('id="league-title"');
    expect(cardIdsIn(html)).toEqual(KANTO_LEADERS.map((leader) => leader.id));

    const leagueIndex = html.indexOf('id="league-title"');
    expect(cardIdsIn(html.slice(leagueIndex))).toEqual(KANTO_LEAGUE.map((leader) => leader.id));
    expect(KANTO_GYMS).toHaveLength(8);
    expect(KANTO_LEAGUE).toHaveLength(5);
  });

  it("shows every leader's name, team and type-coloured sprite, plus a dialog trigger", () => {
    for (const leader of KANTO_LEADERS) {
      expect(html).toContain(leader.name);
      for (const member of leader.team) {
        expect(html).toContain(`/pokemon_sprites/front/${member.species}.png`);
        expect(html).toContain(`Lv ${member.level}`);
      }
    }
    expect(html).toContain("gymsPage.memberAlt");
    expect((html.match(/aria-haspopup="dialog"/g) ?? []).length).toBe(13);
    // SSR starts from a clean device record: nothing beaten, nothing applied.
    expect(html).not.toContain('data-beaten="true"');
    expect(html).not.toContain('data-applied="true"');
    expect((html.match(/data-beaten="false"/g) ?? []).length).toBe(13);
    expect(html).toContain("gymsPage.applyAria");
    expect(html).toContain("gymsPage.apply");
  });

  it("is honest about being a guided preview with device-local records", () => {
    expect(html).toContain("gymsPage.note");
    expect(html).toContain("gymsPage.badgesEarned");
    expect(html).toContain("gymsPage.reward");
    expect(html).toContain("gymsPage.nextUp");
    // No dialog is mounted until a card is activated.
    expect(html).not.toContain('data-testid="gym-dialog"');
  });

  it("lists counter types from the catalogue when it resolves, and a type fallback before that", () => {
    // Without the catalogue, Brock falls back to the types that beat Rock:
    // no counts are shown because no team member could be resolved.
    expect(html).toContain("gymsPage.whatToBring");
    expect(html).not.toContain("gymsPage.bringCount");
    // With the catalogue, Grass and Water hit both Geodude and Onix for 2×.
    expect(catalogHtml).toContain("gymsPage.bringCount");
    // The cards themselves do not hard-code a count without the catalogue.
    expect((catalogHtml.match(/gymsPage\.bringCount/g) ?? []).length).toBeGreaterThan(0);
  });
});
