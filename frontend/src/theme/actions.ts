// The only actions a theme control should call: they apply the palette, run
// the reveal, and persist the choice for the next visit.

import { getTheme, pairedTheme, setTheme, type Theme } from "./index";
import { runThemeTransition, type RevealOrigin } from "./themeTransition";

export function chooseTheme(theme: Theme, origin: RevealOrigin | null = null): void {
  if (theme === getTheme()) return;
  runThemeTransition(() => setTheme(theme), origin);
}

/** Header toggle: moves to the other half of the current pair. */
export function toggleThemeMode(origin: RevealOrigin | null = null): void {
  chooseTheme(pairedTheme(getTheme()), origin);
}
