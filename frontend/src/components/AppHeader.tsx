import { useTranslation } from "react-i18next";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "../i18n/LanguageToggle";

export type HeaderPage = "landing" | "team" | "battle";

/**
 * Persistent top navigation bar in the unified-preview design language: a
 * frosted-glass sticky bar with the brand mark on the left, primary nav pills
 * in the middle, and theme + language controls on the right.
 */
export function AppHeader({
  currentPage,
  onNavigate,
}: {
  currentPage: HeaderPage;
  onNavigate: (page: HeaderPage) => void;
}) {
  const { t } = useTranslation();

  const navItems: { id: HeaderPage; label: string }[] = [
    { id: "landing", label: "Home" },
    { id: "team", label: "Team Builder" },
    { id: "battle", label: "Battle" },
  ];

  return (
    <header className="topbar naval-topbar">
      <div className="topbar-inner">
        <div className="brand">
          <span className="brand-mark" aria-hidden />
          <span>{t("common.appName")}</span>
        </div>

        <nav className="nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              className={currentPage === item.id ? "active" : ""}
              onClick={() => onNavigate(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <ThemeToggle />
          <LanguageToggle />
        </div>
      </div>
    </header>
  );
}
