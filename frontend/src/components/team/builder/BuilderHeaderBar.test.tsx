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
    }),
  };
});

const noop = () => undefined;

function renderBar(overrides: Partial<Parameters<typeof BuilderHeaderBar>[0]> = {}): string {
  return renderToStaticMarkup(
    createElement(BuilderHeaderBar, {
      playMode: "pve-local",
      backendOnline: true,
      aiDifficulty: "normal",
      opponentTier: "balanced-match",
      opponentBusy: false,
      busy: false,
      teamEmpty: false,
      starterBusy: false,
      onPlayModeChange: noop,
      onOpenPvp: noop,
      onAiChange: noop,
      onOpponentTierChange: noop,
      onOpenCustomOpponent: noop,
      onStartBattle: noop,
      onOpenPokedex: noop,
      onSaveSquad: noop,
      onOpenVault: noop,
      onQuickStarter: noop,
      onClearSquad: noop,
      ...overrides,
    }),
  );
}

function buttons(html: string): { attrs: string; text: string }[] {
  return [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>/g)].map((match) => ({
    attrs: match[1],
    text: match[2].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
  }));
}

describe("BuilderHeaderBar", () => {
  it("renders the local mode as pressed and keeps the local start enabled for an empty squad", () => {
    const html = renderBar({ teamEmpty: true });
    const items = buttons(html);
    expect(items.find((item) => item.text === "builderUi.mode.local")?.attrs).toContain('aria-pressed="true"');
    const start = items.find((item) => item.text.includes("mode.startLocal"));
    expect(start).toBeDefined();
    expect(start?.attrs).not.toMatch(/\sdisabled(?:=""|\s|$)/);
    expect(html).toContain('role="group"');
  });

  it("disables online mode and online start when the backend is offline", () => {
    const html = renderBar({ playMode: "pve-online", backendOnline: false, teamEmpty: true });
    const items = buttons(html);
    const online = items.find((item) => item.text === "builderUi.mode.online");
    expect(online?.attrs).toMatch(/\sdisabled(?:=""|\s|$)/);
    const start = items.find((item) => item.text.includes("mode.startOnline"));
    expect(start?.attrs).toMatch(/\sdisabled(?:=""|\s|$)/);
  });

  it("shows the generating label and disables start while a battle is being prepared", () => {
    const items = buttons(renderBar({ busy: true }));
    const start = items.find((item) => item.text.includes("team.generating"));
    expect(start?.attrs).toContain("disabled");
  });

  it("renders AI and opponent selects with the current values and custom opponent entry", () => {
    const html = renderBar({ aiDifficulty: "mcts", opponentTier: "ace-carry" });
    expect(html).toMatch(/<select[^>]*aria-label="builderUi\.bar\.ai"[^>]*>/);
    expect(html).toContain('<option value="mcts" selected="">MCTS</option>');
    expect(html).toMatch(/<option value="ace-carry" selected="">mode\.oppAce<\/option>/);
    expect(html).toContain('<option value="custom">mode.oppCustom</option>');
    expect(html).toContain("builderUi.bar.customizeOpponent");
  });

  it("keeps the overflow actions closed until requested", () => {
    const html = renderBar();
    expect(html).not.toContain('role="menu"');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
  });
});
