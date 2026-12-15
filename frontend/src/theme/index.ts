// Theme bootstrap: four CSS-variable themes, persisted to localStorage and
// applied via a `data-theme` attribute on <html> so it survives navigation.

export type Theme = "classic" | "light" | "ocean" | "meadow";

const STORAGE_KEY = "pokemon-battle:theme";

export const SUPPORTED_THEMES: Theme[] = ["classic", "light", "ocean", "meadow"];

export function getTheme(): Theme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && (SUPPORTED_THEMES as string[]).includes(stored)) {
      return stored as Theme;
    }
  } catch {
    // localStorage unavailable: fall through to the default.
  }
  return "classic";
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Non-fatal: the in-memory theme still updates.
  }
  applyTheme(theme);
}

export function applyTheme(theme: Theme): void {
  document.documentElement.setAttribute("data-theme", theme);
}

export function nextTheme(current: Theme): Theme {
  const idx = SUPPORTED_THEMES.indexOf(current);
  return SUPPORTED_THEMES[(idx + 1) % SUPPORTED_THEMES.length];
}

// Apply the persisted theme as early as possible (imported by main.tsx).
applyTheme(getTheme());
