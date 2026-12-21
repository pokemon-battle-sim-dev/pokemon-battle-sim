import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  MOBILE_TAB_IDS,
  RAIL_GROUPS,
  RAIL_ITEMS,
  type RailNavId,
} from "./nav";
import { RailGlyph } from "./AppRail";
import { AccountIcon, CloseIcon, MenuIcon } from "./ShellIcons";

interface MobileTabBarProps {
  active: RailNavId;
  onSelect: (id: RailNavId) => void;
  onAccount: () => void;
}

/**
 * Phone navigation: a floating pill dock (four destinations + More) and a
 * bottom-sheet More menu for everything else. Hidden from 1024px up.
 */
export function MobileTabBar({ active, onSelect, onAccount }: MobileTabBarProps) {
  const { t } = useTranslation();
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    if (!sheetOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheetOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen]);

  const selectFromSheet = (id: RailNavId) => {
    setSheetOpen(false);
    onSelect(id);
  };

  const playItems = RAIL_GROUPS.find((group) => group.id === "play")?.items ?? [];

  return (
    <>
      <nav className="app-dock" aria-label={t("shell.mobileNavLabel")}>
        {MOBILE_TAB_IDS.map((id) => {
          const item = RAIL_ITEMS[id];
          const label = t(item.shortLabelKey || item.labelKey);
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              className={`app-dock__tab${isActive ? " is-active" : ""}`}
              style={{ "--rail-tone": item.tone } as CSSProperties}
              aria-label={t(item.labelKey)}
              aria-current={isActive ? "page" : undefined}
              onClick={() => onSelect(id)}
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
          className={`app-dock__tab app-dock__tab--more${sheetOpen ? " is-active" : ""}`}
          aria-label={t("shell.more")}
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          onClick={() => setSheetOpen(true)}
        >
          <span className="app-dock__icon" aria-hidden="true">
            <MenuIcon size={19} />
          </span>
          <span className="app-dock__label">{t("shell.more")}</span>
        </button>
      </nav>

      {sheetOpen
        ? createPortal(
            <div
              className="app-sheet__scrim"
              role="presentation"
              onClick={(event) => {
                if (event.target === event.currentTarget) setSheetOpen(false);
              }}
            >
              <div
                className="app-sheet"
                role="dialog"
                aria-modal="true"
                aria-labelledby="app-sheet-title"
              >
                <div className="app-sheet__handle" aria-hidden="true" />
                <div className="app-sheet__head">
                  <h2 id="app-sheet-title" className="app-sheet__title">
                    {t("shell.more")}
                  </h2>
                  <button
                    type="button"
                    className="app-sheet__close"
                    aria-label={t("shell.closeMenu")}
                    onClick={() => setSheetOpen(false)}
                  >
                    <CloseIcon size={18} />
                  </button>
                </div>
                <p className="app-sheet__section-label">{t("shell.groupPlay")}</p>
                <div className="app-sheet__grid">
                  {playItems
                    .map((id) => {
                      const item = RAIL_ITEMS[id];
                      const isActive = active === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          className={`app-sheet__card${isActive ? " is-active" : ""}`}
                          style={{ "--rail-tone": item.tone } as CSSProperties}
                          aria-current={isActive ? "page" : undefined}
                          onClick={() => selectFromSheet(id)}
                        >
                          <span className="app-sheet__icon" aria-hidden="true">
                            <RailGlyph name={item.icon} />
                          </span>
                          <span className="app-sheet__card-label">{t(item.labelKey)}</span>
                        </button>
                      );
                    })}
                </div>
                <p className="app-sheet__section-label">{t("shell.groupLibrary")}</p>
                <div className="app-sheet__grid">
                  <button
                    type="button"
                    className={`app-sheet__card${active === "types" ? " is-active" : ""}`}
                    style={{ "--rail-tone": RAIL_ITEMS.types.tone } as CSSProperties}
                    aria-current={active === "types" ? "page" : undefined}
                    onClick={() => selectFromSheet("types")}
                  >
                    <span className="app-sheet__icon" aria-hidden="true">
                      <RailGlyph name="types" />
                    </span>
                    <span className="app-sheet__card-label">{t(RAIL_ITEMS.types.labelKey)}</span>
                  </button>
                  <button
                    type="button"
                    className={`app-sheet__card${active === "account" ? " is-active" : ""}`}
                    style={{ "--rail-tone": RAIL_ITEMS.account.tone } as CSSProperties}
                    aria-current={active === "account" ? "page" : undefined}
                    onClick={() => {
                      setSheetOpen(false);
                      onAccount();
                    }}
                  >
                    <span className="app-sheet__icon" aria-hidden="true">
                      <AccountIcon size={18} />
                    </span>
                    <span className="app-sheet__card-label">{t("nav.account")}</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
