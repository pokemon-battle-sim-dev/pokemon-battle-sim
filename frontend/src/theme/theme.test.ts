import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  LEGACY_THEME_ALIASES,
  SUPPORTED_THEMES,
  THEME_META,
  THEME_PAIRS,
  getTheme,
  normalizeTheme,
  pairedTheme,
  setTheme,
  subscribeTheme,
  themeModeOf,
  type Theme,
} from "./index";

const read = (relativePath: string): string =>
  readFileSync(fileURLToPath(new URL(relativePath, import.meta.url)), "utf8");

const themesCss = read("../styles/themes.css");
const indexCss = read("../index.css");
const pickerCss = read("../styles/theme-picker.css");
const indexHtml = read("../../index.html");
const themeSource = read("./index.ts");
const actionsSource = read("./actions.ts");
const transitionSource = read("./themeTransition.ts");
const useThemeSource = read("./useTheme.ts");
const pickerSource = read("./ThemePicker.tsx");
const toggleSource = read("./ThemeToggle.tsx");

const STORAGE_KEY = "pokemon-battle:theme";
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/;

/** Body of the first rule whose selector line contains the exact attribute selector. */
function paletteBlock(theme: Theme): string {
  const marker = `:root[data-theme="${theme}"]`;
  const start = themesCss.indexOf(marker);
  if (start < 0) return "";
  const open = themesCss.indexOf("{", start);
  const close = themesCss.indexOf("}", open);
  return themesCss.slice(open + 1, close);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("six free theme palettes", () => {
  it("declares the three dark themes, then the three light themes", () => {
    expect(SUPPORTED_THEMES).toEqual(["dark", "eclipse", "midnight", "daybreak", "light", "solar"]);
    expect(THEME_META.map((meta) => meta.id)).toEqual(SUPPORTED_THEMES);
    expect(SUPPORTED_THEMES.filter((theme) => themeModeOf(theme) === "dark")).toEqual([
      "dark",
      "eclipse",
      "midnight",
    ]);
    expect(SUPPORTED_THEMES.filter((theme) => themeModeOf(theme) === "light")).toEqual([
      "daybreak",
      "light",
      "solar",
    ]);
  });

  it("pairs every dark theme with one light partner, involutionally", () => {
    const seen = new Set<Theme>();
    for (const theme of SUPPORTED_THEMES) {
      const partner = pairedTheme(theme);
      expect(themeModeOf(partner)).not.toBe(themeModeOf(theme));
      expect(pairedTheme(partner)).toBe(theme);
      seen.add(theme);
      seen.add(partner);
    }
    expect(seen.size).toBe(6);
    expect(THEME_PAIRS.dark).toBe("light");
    expect(THEME_PAIRS.eclipse).toBe("solar");
    expect(THEME_PAIRS.midnight).toBe("daybreak");
  });

  it("resolves the previous storage values instead of dropping the trainer's choice", () => {
    expect(LEGACY_THEME_ALIASES).toEqual({ classic: "dark", ocean: "midnight", meadow: "solar" });
    expect(normalizeTheme("classic")).toBe("dark");
    expect(normalizeTheme("ocean")).toBe("midnight");
    expect(normalizeTheme("meadow")).toBe("solar");
    expect(normalizeTheme("  SOLAR ")).toBe("solar");
    expect(normalizeTheme("daybreak")).toBe("daybreak");
    expect(normalizeTheme("neon-unknown")).toBeNull();
    expect(normalizeTheme(null)).toBeNull();
    expect(normalizeTheme("")).toBeNull();
  });
});

describe("theme persistence", () => {
  it("migrates a legacy stored theme to its new id", () => {
    const store = new Map<string, string>([[STORAGE_KEY, "ocean"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });

    expect(getTheme()).toBe("midnight");
    expect(store.get(STORAGE_KEY)).toBe("midnight");
  });

  it("falls back to dark when storage is empty, unknown or unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => "not-a-theme",
      setItem: () => undefined,
    });
    expect(getTheme()).toBe("dark");

    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => undefined,
    });
    expect(getTheme()).toBe("dark");
  });

  it("persists a choice and wakes every subscriber", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
    });
    const first = vi.fn();
    const second = vi.fn();
    const unsubscribeFirst = subscribeTheme(first);
    const unsubscribeSecond = subscribeTheme(second);

    setTheme("eclipse");

    expect(store.get(STORAGE_KEY)).toBe("eclipse");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    unsubscribeFirst();
    setTheme("solar");
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    unsubscribeSecond();
  });
});

describe("theme token audit", () => {
  it("gives every theme a complete semantic role palette and elevation ladder", () => {
    const roles = [
      "--color-primary",
      "--color-primary-soft",
      "--color-on-primary",
      "--color-accent",
      "--color-accent-soft",
      "--color-bg",
      "--color-surface",
      "--color-surface-raised",
      "--color-fg",
      "--color-muted",
      "--color-border",
      "--color-border-strong",
      "--color-success",
      "--color-danger",
      "--color-warning",
      "--color-info",
      "--elevation-1",
      "--elevation-2",
      "--elevation-3",
      "--elevation-4",
    ];
    for (const theme of SUPPORTED_THEMES) {
      const block = paletteBlock(theme);
      expect(block, `missing palette block for ${theme}`).not.toBe("");
      for (const role of roles) {
        expect(block, `${theme} is missing ${role}`).toMatch(new RegExp(`${role}:`));
      }
    }
  });

  it("defines a two-tone preview for every chooser card", () => {
    for (const meta of THEME_META) {
      const match = meta.swatch.match(/^var\((--[a-z0-9-]+)\)$/);
      expect(match, `${meta.id} must point at a theme swatch token`).not.toBeNull();
      expect(themesCss).toContain(`${match![1]}:`);
    }
  });

  it("keeps raw colour values out of every component and theme source", () => {
    const files: Record<string, string> = {
      "index.css": indexCss,
      "theme-picker.css": pickerCss,
      "index.html": indexHtml,
      "theme/index.ts": themeSource,
      "theme/actions.ts": actionsSource,
      "theme/themeTransition.ts": transitionSource,
      "theme/useTheme.ts": useThemeSource,
      "theme/ThemePicker.tsx": pickerSource,
      "theme/ThemeToggle.tsx": toggleSource,
    };
    for (const [name, source] of Object.entries(files)) {
      expect(source, `${name} contains a raw colour`).not.toMatch(RAW_COLOUR);
    }
  });

  it("keeps the foundation token families in index.css", () => {
    expect(indexCss).toMatch(/--space-0_5:/);
    expect(indexCss).toMatch(/--space-16:/);
    expect(indexCss).toMatch(/--text-2xs:/);
    expect(indexCss).toMatch(/--text-3xl:/);
    expect(indexCss).toMatch(/--radius-sm:/);
    expect(indexCss).toMatch(/--radius-full:/);
    expect(indexCss).toMatch(/--color-primary-text:/);
    expect(indexCss).toMatch(/--ring-focus:/);
    expect(indexCss).toMatch(/--tracking-caps:/);
  });

  it("no longer exposes the four old theme ids as selectable themes", () => {
    for (const old of Object.keys(LEGACY_THEME_ALIASES)) {
      expect(SUPPORTED_THEMES as string[]).not.toContain(old);
      expect(themesCss).not.toContain(`data-theme="${old}"`);
    }
  });

  it("moves the theme toggle motion into the shared primitives sheet", () => {
    expect(pickerCss).not.toContain(".theme-toggle__icon");
    expect(pickerCss).not.toContain(".theme-toggle__rays");
    expect(toggleSource).toContain("clipPath={`url(#${clipId})`}");
    const clipGroup = toggleSource.match(/<g clipPath=\{`url\(\#\$\{clipId\}\)`\}>([\s\S]*?)<\/g>/);
    expect(clipGroup).not.toBeNull();
    expect(clipGroup?.[1]).not.toContain("theme-toggle__rays");
    expect(transitionSource).toContain("flushSync(apply)");
  });
});
