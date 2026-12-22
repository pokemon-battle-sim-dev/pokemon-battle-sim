import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BuilderHeaderBar } from "./BuilderHeaderBar";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, params?: Record<string, unknown>) =>
        key.replace(/\{\{(\w+)\}\}/g, (match, name: string) =>
          params && name in params ? String(params[name]) : match,
        ),
      i18n: { language: "en" },
    }),
  };
});

const noop = () => undefined;

function renderBar(overrides: Partial<Parameters<typeof BuilderHeaderBar>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(BuilderHeaderBar, {
      teamCount: 2,
      teamEmpty: false,
      starterBusy: false,
      onOpenPokedex: noop,
      onSaveSquad: noop,
      onOpenVault: noop,
      onQuickStarter: noop,
      onClearSquad: noop,
      onOpenBattle: noop,
      ...overrides,
    }),
  );
}

describe("BuilderHeaderBar", () => {
  it("renders pure team-building actions and squad counter without battle pickers", () => {
    const html = renderBar({ teamCount: 3 });
    expect(html).toContain("3 / 6");
    expect(html).toContain("builderUi.actions.save");
    expect(html).toContain("builderUi.actions.vault");
    expect(html).toContain("team.openPokedex");
    expect(html).toContain("Battle Arena");
    expect(html).not.toContain("builderUi.bar.ai");
    expect(html).not.toContain("builderUi.bar.opponent");
  });

  it("disables quick starter when the team is already populated", () => {
    const html = renderBar({ teamEmpty: false });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?team\.quickStarter/);
  });

  it("disables save and clear when the team is empty", () => {
    const html = renderBar({ teamCount: 0, teamEmpty: true });
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?builderUi\.actions\.save/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*aria-label="team\.clearTeam"/);
  });
});
