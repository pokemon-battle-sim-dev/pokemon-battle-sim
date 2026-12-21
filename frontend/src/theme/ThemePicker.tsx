import type { CSSProperties, MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { THEME_META, type ThemeMode } from "./index";
import { chooseTheme } from "./actions";
import { originFromEvent } from "./themeTransition";
import { useTheme } from "./useTheme";
import "../styles/theme-picker.css";

const GROUPS: { mode: ThemeMode; labelKey: string }[] = [
  { mode: "dark", labelKey: "theme.darkGroup" },
  { mode: "light", labelKey: "theme.lightGroup" },
];

/**
 * The full six-palette chooser. Each button previews its own ground and
 * primary, and selecting one reveals the new theme from the pressed card.
 */
export function ThemePicker() {
  const { t } = useTranslation();
  const current = useTheme();

  return (
    <section className="theme-picker" aria-labelledby="theme-picker-title">
      <header className="theme-picker__header">
        <h2 id="theme-picker-title" className="theme-picker__title">
          {t("theme.chooseTitle")}
        </h2>
        <p className="theme-picker__description">{t("theme.chooseDescription")}</p>
      </header>

      <div className="theme-picker__groups">
        {GROUPS.map((group) => (
          <div
            key={group.mode}
            className="theme-picker__group"
            role="group"
            aria-label={t(group.labelKey)}
          >
            <h3 className="theme-picker__group-label">{t(group.labelKey)}</h3>
            <div className="theme-picker__grid">
              {THEME_META.filter((meta) => meta.mode === group.mode).map((meta) => {
                const selected = current === meta.id;
                const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
                  chooseTheme(meta.id, originFromEvent(event));
                };
                return (
                  <button
                    key={meta.id}
                    type="button"
                    className={`theme-picker__card${selected ? " is-selected" : ""}`}
                    aria-pressed={selected}
                    onClick={handleClick}
                    style={{ "--theme-swatch": meta.swatch } as CSSProperties}
                  >
                    <span className="theme-picker__swatch" aria-hidden="true" />
                    <span className="theme-picker__copy">
                      <span className="theme-picker__name">{t(meta.labelKey)}</span>
                      <span className="theme-picker__hint">{t(meta.hintKey)}</span>
                    </span>
                    {selected && (
                      <svg
                        className="theme-picker__check"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="m5 12 4 4 10-10" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
