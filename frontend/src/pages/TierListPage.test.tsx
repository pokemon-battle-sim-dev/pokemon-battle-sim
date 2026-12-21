import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PokedexCatalog } from "../types";
import en from "../i18n/en";
import zh from "../i18n/zh";
import {
  DAILY_THEMES,
  getDailyTheme,
  themeSpecies,
} from "../components/tierList/tierListModel";
import { TierListPage } from "./TierListPage";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

const species = [...new Set(DAILY_THEMES.flatMap((theme) => theme.species))];
const catalog = {
  names: species,
  pokemon: Object.fromEntries(
    species.map((key, index) => [
      key,
      {
        id: index + 1,
        name: key,
        types: ["normal"],
        stats: {},
        abilities: [],
        hidden_abilities: [],
        move_names: [],
        level_up_moves: [],
      },
    ])
  ),
  moves: {},
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
} as unknown as PokedexCatalog;

const FIXED_NOW = new Date("2026-01-01T12:00:00.000Z");
const html = renderToStaticMarkup(
  createElement(TierListPage, { catalog, now: FIXED_NOW })
);

describe("TierListPage server render", () => {
  it("renders the daily theme, fixed pool and all five tier rows", () => {
    const theme = getDailyTheme(FIXED_NOW);
    const pool = themeSpecies(theme, catalog);

    expect(html).toContain('data-testid="tier-page-title"');
    expect(html).toContain("tierList.title");
    expect(html).toMatch(
      new RegExp(`data-testid="tier-theme-name"[^>]*>tierList\\.themeNames\\.${theme.id}<`)
    );
    expect(html).toContain(`data-testid="tier-pool-total"`);
    expect(html).toContain("tierList.dailyLabel");
    expect(html).toContain("tierList.freeLabel");
    expect(html).toContain('data-testid="tier-mode-daily"');
    expect(html).toContain('data-testid="tier-mode-free"');
    expect(html).not.toContain('data-testid="tier-free-count"');
    expect(html).not.toContain('data-testid="tier-picker"');

    for (const tier of ["S", "A", "B", "C", "D"]) {
      expect(html).toContain(`data-testid="tier-row-${tier}"`);
      expect(html).toContain(`data-testid="tier-empty-${tier}"`);
      expect(html).not.toContain(`data-testid="tier-place-${tier}"`);
    }
    expect(html.match(/data-testid="tier-card-[^"]+" data-key=/g)).toHaveLength(pool.length);
    for (const key of pool) {
      expect(html).toContain(`data-testid="tier-card-${key}"`);
    }
    expect(html).toContain("tierList.emptyBoardTitle");
    expect(html).toContain("tierList.emptyBoardHintDaily");
    expect(html).not.toContain("tierList.emptyBoardHintFree");
  });

  it("offers export, share and reset in the expected initial state", () => {
    expect(html).toContain('data-testid="tier-export"');
    expect(html).toContain('data-testid="tier-share"');
    const resetTag = html.match(/<button[^>]*data-testid="tier-reset"[^>]*>/)?.[0] ?? "";
    const exportTag = html.match(/<button[^>]*data-testid="tier-export"[^>]*>/)?.[0] ?? "";
    expect(resetTag).toMatch(/\sdisabled=""/);
    expect(exportTag).not.toMatch(/\sdisabled=""/);
    expect(html).not.toContain("tierList.exporting");
    expect(html).toContain('data-testid="tier-board-progress"');
    expect(html).toContain('data-testid="tier-live-region"');
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain('data-testid="tier-mobile-tray"');
    expect(html).not.toContain('data-testid="tier-share-dialog"');
  });

  it("does not show a remove button for fixed daily-pool cards", () => {
    expect(html).not.toMatch(/data-testid="tier-remove-/);
    expect(html).not.toMatch(/data-testid="tier-unrank-/);
  });
});

function flattenKeys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flattenKeys(child, prefix ? `${prefix}.${key}` : key)
  );
}

function placeholders(value: unknown, key: string): string[] {
  const raw = key.split(".").reduce<unknown>(
    (node, part) => (node as Record<string, unknown>)[part],
    value
  );
  return typeof raw === "string"
    ? [...raw.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort()
    : [];
}

describe("tier list translations", () => {
  it("keeps English and Chinese keys and interpolation variables in parity", () => {
    const englishKeys = flattenKeys(en.tierList).sort();
    const chineseKeys = flattenKeys(zh.tierList).sort();
    expect(chineseKeys).toEqual(englishKeys);

    for (const key of englishKeys) {
      const enRaw = key.split(".").reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        en.tierList
      );
      const zhRaw = key.split(".").reduce<unknown>(
        (node, part) => (node as Record<string, unknown>)[part],
        zh.tierList
      );
      expect(typeof zhRaw, `zh tierList.${key}`).toBe(typeof enRaw);
      if (typeof enRaw === "string") {
        expect(zhRaw, `zh tierList.${key}`).toBeTruthy();
        expect(placeholders(zh.tierList, key), `zh placeholders tierList.${key}`).toEqual(
          placeholders(en.tierList, key)
        );
      }
    }
  });

  it("names and describes every daily theme", () => {
    const keys = flattenKeys(en.tierList);
    for (const theme of DAILY_THEMES) {
      expect(keys).toContain(`themeNames.${theme.id}`);
      expect(keys).toContain(`themeHints.${theme.id}`);
    }
    for (const tier of ["S", "A", "B", "C", "D"]) {
      expect(keys).toContain(`tierNames.${tier}`);
      expect(keys).toContain(`tierSub.${tier}`);
    }
  });
});
