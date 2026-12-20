import { useTranslation } from "react-i18next";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { useAccount } from "../store/account";
import { BookIcon, HomeIcon, LayersIcon, SwordsIcon } from "./Icons";

export type HeaderPage = "landing" | "team" | "pokedex" | "battle";

/**
 * Persistent frosted-glass top navigation bar with brand mark, primary
 * navigation tabs (Overview, Team Builder, Pokédex, Battle Arena), and
 * theme + language switches.
 */
export function AppHeader({
  currentPage,
  hasActiveBattle,
  onNavigate,
}: {
  currentPage: HeaderPage;
  hasActiveBattle?: boolean;
  onNavigate: (page: HeaderPage) => void;
}) {
  const { t } = useTranslation();
  const { account, openModal } = useAccount();
  const accountLabel = account ? `@${account.username}` : "Account";

  const navItems: { id: HeaderPage; label: string; icon: JSX.Element; badge?: boolean }[] = [
    { id: "landing", label: t("nav.home"), icon: <HomeIcon size={15} /> },
    { id: "team", label: t("nav.team"), icon: <LayersIcon size={15} /> },
    { id: "pokedex", label: t("nav.pokedex"), icon: <BookIcon size={15} /> },
    { id: "battle", label: t("nav.battle"), icon: <SwordsIcon size={15} />, badge: hasActiveBattle },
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
          <button
            type="button"
            className="acct-trigger-btn"
            aria-label={account ? `Trainer Account (${account.displayName})` : "Trainer Account"}
            title={account ? `Trainer Account · @${account.username}` : "Trainer Account"}
            onClick={openModal}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M5 20a7 7 0 0 1 14 0" />
            </svg>
            <span className="acct-trigger-label">{accountLabel}</span>
          </button>
          <ThemeToggle />
          <LanguageToggle />
        </div>
      </div>
    </header>
  );
}
