import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ChampionPage } from "./ChampionPage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const html = renderToStaticMarkup(createElement(ChampionPage));

describe("ChampionPage", () => {
  it("states plainly that the mode is not built yet", () => {
    expect(html).toContain("champion.statusTitle");
    expect(html).toContain("champion.statusBody");
    expect(html).toContain("champion.status");
    expect(html).toContain('data-testid="champion-status"');
  });

  it("offers no fake start button, only real destinations", () => {
    expect(html).not.toContain("<button");
    expect(html).not.toContain("champion.start");
    for (const href of [
      "#/daily-challenge",
      "#/local-battle",
      "#/teams",
      "#/games",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it("explains the planned mode in three steps", () => {
    for (let step = 1; step <= 3; step += 1) {
      expect(html).toContain(`champion.plan${step}Title`);
      expect(html).toContain(`champion.plan${step}Body`);
    }
  });
});
