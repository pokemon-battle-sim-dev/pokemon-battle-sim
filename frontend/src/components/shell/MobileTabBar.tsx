import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useTranslation } from "react-i18next";
import { RAIL_ITEMS, RAIL_ROUTES, type RailNavId } from "./nav";
import { RailGlyph } from "./AppRail";
import { MenuIcon } from "./ShellIcons";
import { MoreSheet } from "./MoreSheet";

interface MobileTabBarProps {
  active: RailNavId;
  onSelect: (id: RailNavId) => void;
  onAccount: () => void;
  onSettings?: () => void;
}

/** Primary destinations on the phone dock, in visual order. More is appended as the fifth tab. */
export const MOBILE_DOCK_IDS = [
  "landing",
  "team",
  "pokedex",
  "games",
] as const satisfies readonly RailNavId[];

export function getMobileDockLabelKey(id: RailNavId): string {
  if (id === "games") return "shell.shortGames";
  const item = RAIL_ITEMS[id];
  return item.shortLabelKey || item.labelKey;
}

export function isMoreTabActive(active: RailNavId, sheetOpen: boolean): boolean {
  return sheetOpen || !(MOBILE_DOCK_IDS as readonly RailNavId[]).includes(active);
}

/**
 * Phone navigation: a floating pill dock (four primary destinations + More)
 * and a bottom-sheet menu exposing the complete rail. Hidden from 1024px up.
 */
export function MobileTabBar({ active, onSelect, onAccount, onSettings }: MobileTabBarProps) {
  const { t } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  // Browser back/forward or another shell link can change the route while the
  // sheet is open; never leave it covering the destination the user landed on.
  useEffect(() => {
    setSheetOpen(false);
  }, [active]);

  const selectFromSheet = (id: RailNavId) => {
    closeSheet();
    onSelect(id);
  };

  const selectAccountFromSheet = () => {
    closeSheet();
    onAccount();
  };

  const moreActive = isMoreTabActive(active, sheetOpen);

  return (
    <>
      <nav
        className={`app-dock${sheetOpen ? " app-dock--sheet-open" : ""}`}
        aria-label={t("shell.mobileNavLabel")}
      >
        {MOBILE_DOCK_IDS.map((id) => {
          const item = RAIL_ITEMS[id];
          const labelKey = getMobileDockLabelKey(id);
          const label = t(labelKey);
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              className={`app-dock__tab${isActive ? " is-active" : ""}`}
              style={{ "--rail-tone": item.tone } as CSSProperties}
              data-route={RAIL_ROUTES[id].path}
              aria-label={label}
              aria-current={isActive ? "page" : undefined}
              onClick={() => {
                closeSheet();
                onSelect(id);
              }}
            >
              <span className="app-dock__icon" aria-hidden="true">
                <RailGlyph name={item.icon} />
              </span>
              <span className="app-dock__label">{label}</span>
            </button>
          );
        })}
        <button
          type="button"
          className={`app-dock__tab app-dock__tab--more${moreActive ? " is-active" : ""}`}
          aria-label={t("shell.more")}
          aria-haspopup="dialog"
          aria-controls={sheetOpen ? "app-more-sheet" : undefined}
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen((open) => !open)}
        >
          <span className="app-dock__icon" aria-hidden="true">
            <MenuIcon size={19} />
          </span>
          <span className="app-dock__label">{t("shell.more")}</span>
        </button>
      </nav>

      <MoreSheet
        open={sheetOpen}
        active={active}
        onSelect={selectFromSheet}
        onAccount={selectAccountFromSheet}
        onSettings={onSettings}
        onClose={closeSheet}
        portal={false}
      />
    </>
  );
}
