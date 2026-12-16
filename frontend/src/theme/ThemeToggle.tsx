import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getTheme, setTheme, nextTheme, type Theme } from "./index";
import { PaletteIcon } from "../components/Icons";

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
      <PaletteIcon size={15} />
      <span className="toggle-label-text">{t(`theme.${theme}`)}</span>
    </button>
  );
}
