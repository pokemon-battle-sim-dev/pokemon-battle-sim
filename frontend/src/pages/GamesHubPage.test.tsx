import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  FEATURED_GAME_IDS,
  GamesHubPage,
  getGamesHubCards,
} from "./GamesHubPage";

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

function cardMarkup(html: string, id: string): string {
  const match = html.match(new RegExp(`<a[^>]*data-game-id="${id}"[\\s\\S]*?<\\/a>`));
  if (!match) throw new Error(`Missing card "${id}"`);
  return match[0];
}

const onlineHtml = renderToStaticMarkup(createElement(GamesHubPage, { online: true }));
const offlineHtml = renderToStaticMarkup(createElement(GamesHubPage, { online: false }));

describe("GamesHubPage", () => {
  it("leads with Tower, Champion and Daily in that order", () => {
    const featured = onlineHtml.match(/<section class="gh-featured"[\s\S]*?<\/section>/)?.[0] ?? "";
    const ids = [...featured.matchAll(/data-game-id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toEqual([...FEATURED_GAME_IDS]);
    expect(ids).toEqual(["tower", "champion", "daily"]);
  });

  it("points every card at a real route instead of a dead ends", () => {
    const cards = getGamesHubCards(true);
    expect(cards.map((card) => card.id)).toEqual([
      "tower",
      "champion",
      "daily",
      "pvp",
      "local",
      "quiz",
      "tierlist",
      "pokepuzzle",
      "battlesFriends",
    ]);
    expect(cards.map((card) => card.href)).toEqual([
      "#/tower",
      "#/champion",
      "#/daily-challenge",
      "#/pvp",
      "#/local-battle",
      "#/quiz",
      "#/ref/tierlist",
      "#/pokepuzzle",
      "#/ref/battles-friends",
    ]);
    for (const card of cards) {
      expect(onlineHtml).toContain(`href="${card.href}"`);
    }
    expect(onlineHtml).toContain('href="#/team"');
    expect(onlineHtml).toContain('href="#/types"');
  });

  it("separates the featured three from the six secondary entries", () => {
    expect(getGamesHubCards(true).filter((card) => card.featured)).toHaveLength(3);
    expect(getGamesHubCards(true).filter((card) => !card.featured)).toHaveLength(6);
  });

  it("shows Tower as open while keeping other unbuilt modes honest", () => {
    for (const id of ["champion"]) {
      const markup = cardMarkup(onlineHtml, id);
      expect(markup).toContain("gamesHub.status.soon");
      expect(markup).not.toContain("gamesHub.status.open");
    }
    expect(cardMarkup(onlineHtml, "tower")).toContain("gamesHub.status.open");
    expect(cardMarkup(onlineHtml, "daily")).toContain("gamesHub.status.open");
    expect(cardMarkup(onlineHtml, "local")).toContain("gamesHub.status.open");
    expect(cardMarkup(onlineHtml, "quiz")).toContain("gamesHub.status.open");
    expect(cardMarkup(onlineHtml, "pokepuzzle")).toContain("gamesHub.status.open");
    expect(cardMarkup(onlineHtml, "tierlist")).toContain("gamesHub.status.preview");
  });

  it("reports PvP as server-offline when the backend is unavailable", () => {
    expect(getGamesHubCards(true).find((card) => card.id === "pvp")?.status).toBe("open");
    expect(getGamesHubCards(false).find((card) => card.id === "pvp")?.status).toBe("offline");
    expect(cardMarkup(offlineHtml, "pvp")).toContain("gamesHub.status.offline");
    expect(cardMarkup(offlineHtml, "pvp")).not.toContain("gamesHub.status.open");
    // The offline flag must not pretend the other open modes are down.
    expect(cardMarkup(offlineHtml, "daily")).toContain("gamesHub.status.open");
  });
});
