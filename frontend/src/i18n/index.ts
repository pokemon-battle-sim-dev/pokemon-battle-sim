// i18n bootstrap: initializes i18next with English as the default language and
// persists the user's choice to localStorage.

import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en";
import zh from "./zh";

export type Language = "en" | "zh";

const STORAGE_KEY = "pokemon-battle:lang";

export const SUPPORTED_LANGUAGES: Language[] = ["en", "zh"];

export function getLanguage(): Language {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "en" || stored === "zh") return stored;
  } catch {
    // localStorage unavailable: fall through to the default.
  }
  return "en";
}

export function setLanguage(lang: Language): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Non-fatal: the in-memory language still updates.
  }
  void i18n.changeLanguage(lang);
}

void i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    zh: { translation: zh },
  },
  lng: getLanguage(),
  fallbackLng: "en",
  interpolation: {
    escapeValue: false,
  },
});

/** Keep <html lang> and <title> in sync with the active language. */
function syncDocumentMeta(): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = getLanguage() === "zh" ? "zh-CN" : "en";
  document.title = i18n.t("common.docTitle");
}

i18n.on("languageChanged", syncDocumentMeta);
syncDocumentMeta();

export default i18n;
