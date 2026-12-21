import { useId, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { themeModeOf } from "./index";
import { toggleThemeMode } from "./actions";
import { originFromEvent } from "./themeTransition";
import { useTheme } from "./useTheme";
import "../styles/theme-picker.css";

/**
 * Compact sun/moon switch. It flips inside the active pair (dark ↔ light,
 * eclipse ↔ solar, midnight ↔ daybreak); all six palettes live in the
 * Appearance picker on the account page.
 */
export function ThemeToggle() {
  const { t } = useTranslation();
  const clipId = `theme-toggle-bite-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const theme = useTheme();
  const isDark = themeModeOf(theme) === "dark";
  const label = t(isDark ? "theme.switchToLight" : "theme.switchToDark");

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    toggleThemeMode(originFromEvent(event));
  };

  return (
    <button
      type="button"
      className={`header-toggle theme-toggle${isDark ? " is-dark" : ""}`}
      onClick={handleClick}
      title={label}
      aria-label={label}
    >
      <svg
        className="theme-toggle__icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <clipPath id={clipId}>
            <path className="theme-toggle__bite" d="M0 0h25a10 10 0 0 0-10 10v14H0Z" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${clipId})`}>
          <circle className="theme-toggle__disc" cx="12" cy="12" r="5" fill="currentColor" />
        </g>
        <g
          className="theme-toggle__rays"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <path d="M12 1.4v2.4" />
          <path d="m20.3 3.7-2.5 2.5" />
          <path d="M22.6 12h-2.4" />
          <path d="m20.3 20.3-2.5-2.5" />
          <path d="M12 22.6v-2.4" />
          <path d="m3.7 20.3 2.5-2.5" />
          <path d="M1.4 12h2.4" />
          <path d="m3.7 3.7 2.5 2.5" />
        </g>
      </svg>
      <span className="toggle-label-text">{t(`theme.${theme}`)}</span>
    </button>
  );
}
