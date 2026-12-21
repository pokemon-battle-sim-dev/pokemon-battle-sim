import { useTranslation } from "react-i18next";
import { ThemeToggle } from "../theme/ThemeToggle";
import { LanguageToggle } from "../i18n/LanguageToggle";
import { AccountDropdown, type AccountHubTab } from "./account/AccountDropdown";

export type HeaderPage =
  | "landing"
  | "team"
  | "myTeams"
  | "pokedex"
  | "types"
  | "battle"
  | "games"
  | "champion"
  | "tower"
  | "daily"
  | "pvp"
  | "account";

export const HEADER_PAGE_KEYS: Record<HeaderPage, string> = {
  landing: "nav.home",
  team: "nav.team",
  myTeams: "nav.myTeams",
  pokedex: "nav.pokedex",
  types: "nav.types",
  battle: "nav.battle",
  games: "nav.games",
  champion: "nav.champion",
  tower: "nav.tower",
  daily: "nav.daily",
  pvp: "nav.pvp",
  account: "nav.account",
};

/**
 * In-content top band: the current destination's title on the left and the
 * compact theme / language / account controls on the right. The primary
 * navigation itself lives in the left rail (desktop) or the floating bottom
 * dock (phone).
 */
export function AppHeader({
  currentPage,
  hasActiveBattle,
  onOpenAccountHub,
}: {
  currentPage: HeaderPage;
  hasActiveBattle?: boolean;
  onOpenAccountHub?: (tab: AccountHubTab) => void;
}) {
  const { t } = useTranslation();

  return (
    <header className="app-header">
      <div className="app-header__title-wrap">
        <h1 className="app-header__title">{t(HEADER_PAGE_KEYS[currentPage])}</h1>
        {hasActiveBattle && currentPage === "battle" && (
          <span className="app-header__live-dot" aria-hidden="true" />
        )}
      </div>
      <div className="top-actions">
        <AccountDropdown onOpenHub={(tab) => onOpenAccountHub?.(tab)} />
        <ThemeToggle />
        <LanguageToggle />
      </div>
    </header>
  );
}
