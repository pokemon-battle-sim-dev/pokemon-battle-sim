import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AccountProvider } from "../store/account";
import { TeamBuilderProvider } from "../store/teamBuilder";
import { ChampionPage, LEAGUE_CHAMPIONS } from "./ChampionPage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en" } }),
  };
});

const html = renderToStaticMarkup(
  createElement(
    AccountProvider,
    null,
    createElement(TeamBuilderProvider, null, createElement(ChampionPage))
  )
);

describe("ChampionPage", () => {
  it("renders the live Champion Challenge gauntlet and all 5 champions", () => {
    expect(html).toContain('data-testid="champion-challenge-page"');
    expect(html).toContain("nav.champion");
    for (const champ of LEAGUE_CHAMPIONS) {
      expect(html).toContain(`data-champion-id="${champ.id}"`);
      expect(html).toContain(champ.nameEn);
    }
  });
});
