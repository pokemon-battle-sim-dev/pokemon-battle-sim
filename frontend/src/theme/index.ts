// Theme bootstrap: six CSS-variable themes in three paired palettes, persisted
// to localStorage and applied through `data-theme` on <html>. Palettes and raw
// colour values live only in styles/themes.css.

export type Theme = "dark" | "eclipse" | "midnight" | "daybreak" | "light" | "solar";
export type ThemeMode = "dark" | "light";

export interface ThemeMeta {
  id: Theme;
  mode: ThemeMode;
  /** i18n key for the visible name. */
  labelKey: string;
  /** i18n key for the short character note in the chooser. */
  hintKey: string;
  /** CSS custom property holding a two-tone preview, declared in themes.css. */
  swatch: string;
}

const STORAGE_KEY = "pokemon-battle:theme";

export const SUPPORTED_THEMES: Theme[] = [
  "dark",
  "eclipse",
  "midnight",
  "daybreak",
  "light",
  "solar",
];

/** Presentation order matches the reference: the three dark themes, then the three light ones. */
export const THEME_META: ThemeMeta[] = [
  { id: "dark", mode: "dark", labelKey: "theme.dark", hintKey: "theme.hintDark", swatch: "var(--theme-swatch-dark)" },
  { id: "eclipse", mode: "dark", labelKey: "theme.eclipse", hintKey: "theme.hintEclipse", swatch: "var(--theme-swatch-eclipse)" },
  { id: "midnight", mode: "dark", labelKey: "theme.midnight", hintKey: "theme.hintMidnight", swatch: "var(--theme-swatch-midnight)" },
  { id: "daybreak", mode: "light", labelKey: "theme.daybreak", hintKey: "theme.hintDaybreak", swatch: "var(--theme-swatch-daybreak)" },
  { id: "light", mode: "light", labelKey: "theme.light", hintKey: "theme.hintLight", swatch: "var(--theme-swatch-light)" },
  { id: "solar", mode: "light", labelKey: "theme.solar", hintKey: "theme.hintSolar", swatch: "var(--theme-swatch-solar)" },
];

export const THEME_MODE: Record<Theme, ThemeMode> = {
  dark: "dark",
  eclipse: "dark",
  midnight: "dark",
  daybreak: "light",
  light: "light",
  solar: "light",
};

/** The compact header toggle moves inside a pair; the full chooser picks any of the six. */
export const THEME_PAIRS: Record<Theme, Theme> = {
  dark: "light",
  light: "dark",
  eclipse: "solar",
  solar: "eclipse",
  midnight: "daybreak",
  daybreak: "midnight",
};

/** Storage values written by the previous four-theme build. */
export const LEGACY_THEME_ALIASES: Record<string, Theme> = {
  classic: "dark",
  ocean: "midnight",
  meadow: "solar",
};

export function themeModeOf(theme: Theme): ThemeMode {
  return THEME_MODE[theme];
}

export function pairedTheme(theme: Theme): Theme {
  return THEME_PAIRS[theme];
}

/** Accepts a stored or external value; returns null when it names no known theme. */
export function normalizeTheme(value: string | null | undefined): Theme | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  if ((SUPPORTED_THEMES as string[]).includes(key)) return key as Theme;
  return LEGACY_THEME_ALIASES[key] ?? null;
}

export function getTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    const theme = normalizeTheme(stored);
    if (theme) {
      if (stored !== theme) {
        try {
          localStorage.setItem(STORAGE_KEY, theme);
        } catch {
          // A read-only store still resolves to the migrated theme for this session.
        }
      }
      return theme;
    }
  } catch {
    // localStorage unavailable: fall through to the default.
  }
  return "dark";
}

const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setTheme(theme: Theme): void {
  const next = normalizeTheme(theme) ?? "dark";
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Non-fatal: the in-memory theme still updates.
  }
  applyTheme(next);
  emit();
}

/** Applies the palette and mirrors its ground colour into the browser chrome. */
export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.setAttribute("data-theme", theme);
  root.style.colorScheme = themeModeOf(theme);

  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta || typeof getComputedStyle !== "function") return;
  const syncMeta = (): boolean => {
    const bg = getComputedStyle(root).getPropertyValue("--color-bg").trim();
    if (!bg) return false;
    meta.content = bg;
    return true;
  };
  // At first import the stylesheets may still be loading; try again next frame.
  if (!syncMeta() && typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => void syncMeta());
  }
}

/** Keeps several open tabs on the same palette. */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next = normalizeTheme(event.newValue) ?? "dark";
    applyTheme(next);
    emit();
  });
}

// Apply the persisted theme as early as possible (imported by main.tsx).
applyTheme(getTheme());
