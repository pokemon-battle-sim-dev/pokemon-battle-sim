import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getTheme, setTheme, nextTheme, type Theme } from "./index";

/**
 * Compact theme cycler (classic → light → ocean → meadow). Rendered once at the
 * app root alongside the language switch. Shows the current theme's name.
 */
export function ThemeToggle() {
  const { t } = useTranslation();
  const [theme, setThemeState] = useState<Theme>(getTheme);

  const cycle = () => {
    const next = nextTheme(theme);
    setTheme(next);
    setThemeState(next);
  };

  return (
    <button
      className="header-toggle"
      onClick={cycle}
      title={t("theme.label")}
      aria-label={t("theme.label")}
    >
      <span aria-hidden>🎨</span>
      {t(`theme.${theme}`)}
    </button>
  );
}
