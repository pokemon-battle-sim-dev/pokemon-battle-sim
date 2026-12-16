import { useTranslation } from "react-i18next";
import { getLanguage, setLanguage, type Language } from "./index";
import { GlobeIcon } from "../components/Icons";

/**
 * Language switch toggling between English and Chinese, persisted to localStorage.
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
      <GlobeIcon size={15} />
      <span>{next === "zh" ? "中文" : "EN"}</span>
    </button>
  );
}
