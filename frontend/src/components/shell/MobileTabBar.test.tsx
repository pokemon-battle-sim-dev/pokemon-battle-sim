import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../../i18n/en";
import zh from "../../i18n/zh";
import {
  MOBILE_DOCK_IDS,
  MobileTabBar,
  getMobileDockLabelKey,
  isMoreTabActive,
} from "./MobileTabBar";
import { MoreSheet, MORE_SHEET_PLAY_IDS } from "./MoreSheet";
import { RAIL_GROUPS, RAIL_ITEMS, RAIL_ROUTES, type RailNavId } from "./nav";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const noop = () => undefined;
const allIds = Object.keys(RAIL_ITEMS) as RailNavId[];

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
}

function buttons(html: string): string[] {
  return html.match(/<button\b[^>]*>/g) ?? [];
}

function navCard(html: string, id: RailNavId): string {
  const card = buttons(html).find((tag) => attr(tag, "data-nav-id") === id);
  if (!card) throw new Error(`Missing sheet card for ${id}`);
  return card;
}

function keyPaths(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return [prefix];
  return Object.keys(value as Record<string, unknown>).flatMap((key) =>
    keyPaths((value as Record<string, unknown>)[key], prefix ? `${prefix}.${key}` : key)
  );
}

function renderDock(active: RailNavId): string {
  return renderToStaticMarkup(
    createElement(MobileTabBar, { active, onSelect: noop, onAccount: noop })
  );
}

function renderSheet(active: RailNavId, open = true): string {
  return renderToStaticMarkup(
    createElement(MoreSheet, {
      open,
      active,
      onSelect: noop,
      onAccount: noop,
      onClose: noop,
      portal: false,
    })
  );
}

describe("mobile dock manifest", () => {
  it("pins exactly five tabs: Home, Builder, Pokédex, Games, More", () => {
    const html = renderDock("landing");
    const dock = html.match(/<nav class="app-dock"[\s\S]*?<\/nav>/)?.[0] ?? "";
    const tabs = buttons(dock);
    expect(tabs).toHaveLength(5);
    expect(MOBILE_DOCK_IDS).toEqual(["landing", "team", "pokedex", "games"]);
    expect(tabs.map((tag) => attr(tag, "aria-label"))).toEqual([
      "shell.shortHome",
      "shell.shortTeam",
      "shell.shortPokedex",
      "shell.shortGames",
      "shell.more",
    ]);
    expect(tabs.slice(0, 4).map((tag) => attr(tag, "data-route"))).toEqual([
      RAIL_ROUTES.landing.path,
      RAIL_ROUTES.team.path,
      RAIL_ROUTES.pokedex.path,
      RAIL_ROUTES.games.path,
    ]);
  });

  it("uses the dedicated Games short label instead of the nav group title", () => {
    expect(getMobileDockLabelKey("landing")).toBe("shell.shortHome");
    expect(getMobileDockLabelKey("team")).toBe("shell.shortTeam");
    expect(getMobileDockLabelKey("pokedex")).toBe("shell.shortPokedex");
    expect(getMobileDockLabelKey("games")).toBe("shell.shortGames");
    expect(getMobileDockLabelKey("tower")).toBe(RAIL_ITEMS.tower.labelKey);
  });

  it("marks the active primary destination, including the new Games tab", () => {
    for (const active of MOBILE_DOCK_IDS) {
      const html = renderDock(active);
      const tabs = buttons(html);
      const activeTab = tabs.find((tag) => attr(tag, "aria-current") === "page");
      expect(activeTab).toBeDefined();
      expect(attr(activeTab!, "data-route")).toBe(RAIL_ROUTES[active].path);
      expect(attr(activeTab!, "class")).toContain("is-active");
      expect(attr(tabs[4], "class")).not.toContain("is-active");
    }
  });

  it("lights More for destinations outside the dock and for the open sheet", () => {
    expect(isMoreTabActive("account", false)).toBe(true);
    expect(isMoreTabActive("journeys", false)).toBe(true);
    expect(isMoreTabActive("tower", false)).toBe(true);
    expect(isMoreTabActive("battle", false)).toBe(true);
    expect(isMoreTabActive("landing", false)).toBe(false);
    expect(isMoreTabActive("games", false)).toBe(false);
    expect(isMoreTabActive("landing", true)).toBe(true);

    const secondary = buttons(renderDock("account"));
    expect(secondary.slice(0, 4).some((tag) => attr(tag, "class")?.includes("is-active"))).toBe(false);
    expect(attr(secondary[4], "class")).toContain("is-active");
    expect(attr(secondary[4], "aria-haspopup")).toBe("dialog");
    expect(attr(secondary[4], "aria-expanded")).toBe("false");
    expect(attr(secondary[4], "aria-controls")).toBeUndefined();
  });
});

describe("full More sheet", () => {
  it("renders nothing while closed", () => {
    expect(renderSheet("landing", false)).toBe("");
  });

  it("is an accessible modal dialog labelled by its heading", () => {
    const html = renderSheet("landing");
    const dialog = html.match(/<div[^>]*role="dialog"[^>]*>/)?.[0] ?? "";
    expect(dialog).toContain('id="app-more-sheet"');
    expect(dialog).toContain('aria-modal="true"');
    expect(dialog).toContain('tabindex="-1"');
    const labelledBy = attr(dialog, "aria-labelledby");
    expect(labelledBy).toBeTruthy();
    expect(html).toContain(`id="${labelledBy}"`);
    expect(html).toContain(">shell.more</h2>");
    expect(html).toContain('class="app-sheet__scrim"');
    expect(html).toContain('aria-label="shell.closeMenu"');
    expect(html).toContain("app-sheet__handle");
  });

  it("exposes every RailNavId exactly once in manifest order, plus Play and Account", () => {
    const html = renderSheet("landing");
    const ids = buttons(html)
      .map((tag) => attr(tag, "data-nav-id"))
      .filter((id): id is RailNavId => Boolean(id));
    expect(ids).toEqual([
      ...MORE_SHEET_PLAY_IDS,
      ...RAIL_GROUPS.flatMap((group) => group.items),
      "account",
    ]);
    expect(new Set(ids).size).toBe(allIds.length);
    expect([...ids].sort()).toEqual([...allIds].sort());
    expect(ids).toHaveLength(24);
  });

  it("renders the four RAIL_GROUPS in order with their headings and group labels", () => {
    const html = renderSheet("landing");
    const sections = html.match(/<section\b[^>]*>/g) ?? [];
    expect(sections).toHaveLength(RAIL_GROUPS.length);
    RAIL_GROUPS.forEach((group, index) => {
      const labelKey = group.labelKey || "shell.groupPrimary";
      const section = sections[index];
      const labelledBy = attr(section, "aria-labelledby");
      expect(labelledBy).toBeTruthy();
      expect(html).toContain(`id="${labelledBy}"`);
      expect(html).toContain(`>${labelKey}</h3>`);
    });
    const order = [
      "shell.groupPlay",
      ...RAIL_GROUPS.map((group) => group.labelKey || "shell.groupPrimary"),
      "shell.accountSection",
    ].map((label) => html.indexOf(`>${label}<`));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("marks the current destination inside the sheet", () => {
    const html = renderSheet("tower");
    const activeCards = buttons(html).filter((tag) => attr(tag, "aria-current") === "page");
    expect(activeCards).toHaveLength(1);
    expect(attr(activeCards[0], "data-nav-id")).toBe("tower");
    expect(attr(activeCards[0], "class")).toContain("is-active");
    expect(attr(navCard(html, "journeys"), "aria-current")).toBeUndefined();
  });
});

describe("mobile shell translations", () => {
  it("defines the Games tab label in English and Chinese", () => {
    expect(en.shell.shortGames).toBe("Games");
    expect(zh.shell.shortGames).toBe("游戏");
  });

  it("keeps the English and Chinese catalogs aligned on every key", () => {
    expect(keyPaths(zh).sort()).toEqual(keyPaths(en).sort());
  });
});
