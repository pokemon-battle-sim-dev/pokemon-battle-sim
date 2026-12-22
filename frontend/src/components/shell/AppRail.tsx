import { useState, type ComponentType, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useAccount } from "../../store/account";
import { getPokemonImage } from "../../utils/pokemonAssets";
import {
  ActivityIcon,
  BarChartIcon,
  BookIcon,
  CompassIcon,
  GridIcon,
  HomeIcon,
  LayersIcon,
  PokeballIcon,
  ShieldIcon,
  SlidersIcon,
  SparklesIcon,
  SwordsIcon,
  TrophyIcon,
  TypeIcon,
} from "../Icons";
import {
  RAIL_GROUPS,
  RAIL_ITEMS,
  SUPPORT_URL,
  type RailIconName,
  type RailNavId,
} from "./nav";
import { AccountIcon, CoffeeIcon, PanelToggleIcon, SettingsIcon } from "./ShellIcons";

interface AppRailProps {
  active: RailNavId;
  collapsed: boolean;
  onToggle: () => void;
  onSelect: (id: RailNavId) => void;
  onAccount: () => void;
  onSettings: () => void;
}

const GLYPHS: Record<RailIconName, ComponentType<{ size?: number }>> = {
  home: HomeIcon,
  journeys: LayersIcon,
  team: LayersIcon,
  pokedex: BookIcon,
  forum: CompassIcon,
  myTeams: LayersIcon,
  meta: ActivityIcon,
  tools: SlidersIcon,
  guides: BookIcon,
  games: GridIcon,
  pokepuzzle: SparklesIcon,
  champion: TrophyIcon,
  tower: SwordsIcon,
  tierlist: BarChartIcon,
  quiz: SparklesIcon,
  battlesFriends: ShieldIcon,
  library: BookIcon,
  types: TypeIcon,
  gyms: TrophyIcon,
  pool: LayersIcon,
  battle: SwordsIcon,
  daily: SparklesIcon,
  pvp: ShieldIcon,
  account: AccountIcon,
};

export function RailGlyph({ name }: { name: RailIconName }) {
  const Glyph = GLYPHS[name];
  return <Glyph size={18} />;
}

interface TipState {
  label: string;
  top: number;
}

export function AppRail({ active, collapsed, onToggle, onSelect, onAccount, onSettings }: AppRailProps) {
  const { t } = useTranslation();
  const { account } = useAccount();
  const [tip, setTip] = useState<TipState | null>(null);
  const appName = t("common.appName");

  const showTip = (label: string, element: HTMLElement) => {
    if (!collapsed) return;
    const rect = element.getBoundingClientRect();
    setTip({ label, top: rect.top + rect.height / 2 });
  };

  const renderItem = (id: RailNavId) => {
    const item = RAIL_ITEMS[id];
    const label = t(item.labelKey);
    const isActive = active === id;
    return (
      <button
        key={id}
        type="button"
        className={`app-rail__item${isActive ? " is-active" : ""}`}
        style={{ "--rail-tone": item.tone } as CSSProperties}
        data-nav-id={id}
        aria-label={label}
        aria-current={isActive ? "page" : undefined}
        onClick={() => onSelect(id)}
        onMouseEnter={(event) => showTip(label, event.currentTarget)}
        onMouseLeave={() => setTip(null)}
        onFocus={(event) => showTip(label, event.currentTarget)}
        onBlur={() => setTip(null)}
      >
        <span className="app-rail__icon" aria-hidden="true">
          <RailGlyph name={item.icon} />
        </span>
        <span className="app-rail__label">{label}</span>
      </button>
    );
  };

  const accountLabel = t("nav.account");
  const accountName = account?.displayName || account?.username || "";
  const avatar = account?.avatarSpecies || "pikachu";
  const supportLabel = t("shell.support");
  const settingsLabel = t("shell.settings");

  return (
    <aside
      className={`app-rail${collapsed ? " is-collapsed" : ""}`}
      aria-label={t("shell.railLabel")}
      data-collapsed={collapsed ? "true" : "false"}
    >
      <div className="app-rail__brand">
        <div className="app-rail__brand-row">
          <button
            type="button"
            className="app-rail__brand-button"
            aria-label={appName}
            onClick={() => onSelect("landing")}
          >
            <span className="app-rail__brand-mark" aria-hidden="true">
              <PokeballIcon size={24} />
            </span>
            <span className="app-rail__brand-word" aria-hidden="true">
              <span className="app-rail__brand-main">Pokémon</span>
              <span className="app-rail__brand-sub">{t("shell.brandSub")}</span>
            </span>
          </button>
          <button
            type="button"
            className="app-rail__collapse"
            aria-label={collapsed ? t("shell.expandRail") : t("shell.collapseRail")}
            aria-expanded={!collapsed}
            onClick={() => {
              setTip(null);
              onToggle();
            }}
          >
            <PanelToggleIcon size={16} collapsed={collapsed} />
          </button>
        </div>
      </div>

      <nav className="app-rail__nav" aria-label={t("shell.navLabel")}>
        {RAIL_GROUPS.map((group) => (
          <div
            className={`app-rail__group${group.id === "primary" ? " app-rail__group--primary" : ""}`}
            key={group.id}
            data-rail-group={group.id}
          >
            {group.labelKey ? (
              <div className="app-rail__group-label">{t(group.labelKey)}</div>
            ) : null}
            {group.items.map(renderItem)}
          </div>
        ))}
      </nav>

      <div className="app-rail__footer">
        <a
          className="app-rail__support"
          href={SUPPORT_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={supportLabel}
          data-nav-id="support"
          onClick={() => setTip(null)}
          onMouseEnter={(event) => showTip(supportLabel, event.currentTarget)}
          onMouseLeave={() => setTip(null)}
          onFocus={(event) => showTip(supportLabel, event.currentTarget)}
          onBlur={() => setTip(null)}
        >
          <CoffeeIcon size={18} />
          <span className="app-rail__support-label">{supportLabel}</span>
        </a>
        <div className="app-rail__account-row">
          <button
            type="button"
            className={`app-rail__account${active === "account" ? " is-active" : ""}`}
            aria-label={account ? `${accountLabel} — ${accountName}` : accountLabel}
            aria-current={active === "account" ? "page" : undefined}
            data-nav-id="account"
            onClick={onAccount}
            onMouseEnter={(event) => showTip(accountLabel, event.currentTarget)}
            onMouseLeave={() => setTip(null)}
            onFocus={(event) => showTip(accountLabel, event.currentTarget)}
            onBlur={() => setTip(null)}
          >
            {account ? (
              <>
                <span className="app-rail__avatar" aria-hidden="true">
                  <img src={getPokemonImage(avatar, "thumb")} alt="" />
                </span>
                <span className="app-rail__account-text">
                  <span className="app-rail__account-name">{accountName}</span>
                </span>
              </>
            ) : (
              <>
                <span className="app-rail__icon" aria-hidden="true">
                  <AccountIcon size={18} />
                </span>
                <span className="app-rail__account-text">
                  <span className="app-rail__account-name">{accountLabel}</span>
                </span>
              </>
            )}
          </button>
          {!collapsed && (
            <button
              type="button"
              className="app-rail__settings"
              aria-label={settingsLabel}
              title={settingsLabel}
              data-nav-id="settings"
              onClick={() => {
                setTip(null);
                onSettings();
              }}
            >
              <SettingsIcon size={18} />
            </button>
          )}
        </div>
      </div>

      {collapsed && tip && typeof document !== "undefined"
        ? createPortal(
            <div className="app-rail__tooltip" role="tooltip" style={{ top: tip.top }}>
              {tip.label}
            </div>,
            document.body
          )
        : null}
    </aside>
  );
}
