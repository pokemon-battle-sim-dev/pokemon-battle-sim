import { useTranslation } from "react-i18next";
import { getLanguage, setLanguage, type Language } from "./index";

/**
 * Fixed-position language switch. Toggles between English and Chinese and
 * persists the choice for the next visit. Rendered once at the app root so it
 * is available on every page.
 */
export function LanguageToggle() {
  const { t } = useTranslation();
  const current = getLanguage();
  const next: Language = current === "en" ? "zh" : "en";

  return (
    <button
      className="header-toggle"
      onClick={() => setLanguage(next)}
      title={t("language.label")}
      aria-label={t("language.label")}
    >
      <span aria-hidden>🌐</span>
      {next === "zh" ? "中文" : "EN"}
    </button>
  );
}
