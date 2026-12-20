import { useTranslation } from "react-i18next";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { AccountDropdown, type AccountHubTab } from "./account/AccountDropdown";
import { BookIcon, HomeIcon, LayersIcon, ShieldIcon, SwordsIcon, TypeIcon } from "./Icons";

export type HeaderPage = "landing" | "team" | "pokedex" | "types" | "battle" | "pvp" | "account";

/**
 * Persistent frosted-glass top navigation bar with brand mark, primary
 * navigation tabs (Overview, Team Builder, Pokédex, Battle Arena), and
 * theme + language switches.
 */
export function AppHeader({
  currentPage,
  hasActiveBattle,
  onNavigate,
  onOpenAccountHub,
}: {
  currentPage: HeaderPage;
  hasActiveBattle?: boolean;
  onNavigate: (page: HeaderPage) => void;
  onOpenAccountHub?: (tab: AccountHubTab) => void;
}) {
  const { t } = useTranslation();

  const navItems: { id: HeaderPage; label: string; icon: JSX.Element; badge?: boolean }[] = [
    { id: "landing", label: t("nav.home"), icon: <HomeIcon size={15} /> },
    { id: "team", label: t("nav.team"), icon: <LayersIcon size={15} /> },
    { id: "pokedex", label: t("nav.pokedex"), icon: <BookIcon size={15} /> },
    { id: "types", label: t("nav.types"), icon: <TypeIcon size={15} /> },
    { id: "battle", label: t("nav.battle"), icon: <SwordsIcon size={15} />, badge: hasActiveBattle },
    { id: "pvp", label: t("nav.pvp"), icon: <ShieldIcon size={15} /> },
  ];

  return (
    <header className="topbar naval-topbar">
      <div className="topbar-inner">
        <button type="button" className="brand" onClick={() => onNavigate("landing")}>
          <span className="brand-mark" aria-hidden="true" />
          <span>{t("common.appName")}</span>
        </button>

        <nav className="nav" aria-label="Main navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              title={item.label}
              className={currentPage === item.id ? "active" : ""}
              onClick={() => onNavigate(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
              {item.badge && <span className="nav-live-dot" aria-hidden="true" />}
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <AccountDropdown onOpenHub={(tab) => onOpenAccountHub?.(tab)} />
          <ThemeToggle />
          <LanguageToggle />
        </div>
      </div>
    </header>
  );
}
