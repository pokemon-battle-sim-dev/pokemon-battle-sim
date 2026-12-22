import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRightIcon,
  BookIcon,
  LayersIcon,
  SparklesIcon,
  SwordsIcon,
  TrashIcon,
} from "../../Icons";

/**
 * Pure Team Builder control bar (battle mode, AI difficulty & opponent setup
 * live inside the dedicated Battle Arena lobby).
 */
export function BuilderHeaderBar({
  teamEmpty,
  starterBusy,
  onOpenPokedex,
  onSaveSquad,
  onOpenVault,
  onQuickStarter,
  onClearSquad,
  onOpenBattle,
}: {
  teamEmpty: boolean;
  starterBusy: boolean;
  onOpenPokedex: () => void;
  onSaveSquad: () => void;
  onOpenVault: () => void;
  onQuickStarter: () => void;
  onClearSquad: () => void;
  onOpenBattle?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target && menuRef.current && !menuRef.current.contains(target)) setMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [menuOpen]);

  const ghostButton = "tb-btn tb-btn--ghost";

  return (
    <header className="tb-header">
      <div className="tb-header__row">
        <div className="tb-header__actions">
          <button type="button" onClick={onSaveSquad} className="tb-btn tb-btn--save">
            <SparklesIcon size={14} />
            <span>{t("builderUi.actions.save")}</span>
          </button>
          <button type="button" onClick={onOpenVault} className={ghostButton}>
            <LayersIcon size={14} />
            <span>{t("builderUi.actions.vault")}</span>
          </button>
          <button
            type="button"
            disabled={starterBusy || !teamEmpty}
            onClick={onQuickStarter}
            className={ghostButton}
          >
            <SparklesIcon size={14} />
            <span>{starterBusy ? t("team.buildingStarter") : t("team.quickStarter")}</span>
          </button>
          <div ref={menuRef} className="relative">
            <button
              type="button"
              aria-label={t("builderUi.bar.more")}
              title={t("builderUi.bar.more")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((value) => !value)}
              className="tb-btn tb-btn--icon"
            >
              <span aria-hidden="true" className="relative -top-1.5 leading-none">...</span>
            </button>
            {menuOpen && (
              <div role="menu" aria-label={t("builderUi.bar.more")} className="tb-menu">
                <button
                  type="button"
                  role="menuitem"
                  disabled={teamEmpty}
                  onClick={() => {
                    setMenuOpen(false);
                    onClearSquad();
                  }}
                  className="tb-menu__item tb-menu__item--danger"
                >
                  <TrashIcon size={14} />
                  <span>{t("team.clearTeam")}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="tb-header__run">
        <button type="button" onClick={onOpenPokedex} className={`${ghostButton} tb-header__start`}>
          <BookIcon size={15} />
          <span>{t("team.openPokedex")}</span>
        </button>
        {onOpenBattle && (
          <button
            type="button"
            onClick={onOpenBattle}
            className="tb-btn tb-btn--primary tb-header__start"
          >
            <SwordsIcon size={17} />
            <span>{isZh ? "前往对战竞技场" : "Battle Arena"}</span>
            <ArrowRightIcon size={15} />
          </button>
        )}
      </div>
    </header>
  );
}
