import {
  useEffect,
  useId,
  useRef,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { RAIL_GROUPS, RAIL_ITEMS, type RailNavId } from "./nav";
import { RailGlyph } from "./AppRail";
import { AccountIcon, CloseIcon, SettingsIcon } from "./ShellIcons";

/** Legacy play destinations stay reachable from the phone sheet. */
export const MORE_SHEET_PLAY_IDS = ["daily"] as const satisfies readonly RailNavId[];

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface MoreSheetProps {
  open: boolean;
  active: RailNavId;
  onSelect: (id: RailNavId) => void;
  onAccount: () => void;
  onSettings?: () => void;
  onClose: () => void;
  /** Disable only when rendering the sheet inline (for example in unit tests). */
  portal?: boolean;
}

/**
 * The full phone navigation sheet. Every rail group is rendered in manifest
 * order, followed by legacy Play entries and Account. Focus stays inside the
 * dialog while it is open and returns to the More trigger when it closes.
 */
export function MoreSheet({
  open,
  active,
  onSelect,
  onAccount,
  onSettings,
  onClose,
  portal = true,
}: MoreSheetProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const restoreFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      if (restoreFocus && document.contains(restoreFocus)) restoreFocus.focus();
    };
  }, [open]);

  if (!open) return null;

  const handleScrimClick = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const panel = panelRef.current;
    if (!panel) return;
    const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (item) => item.offsetParent !== null
    );
    if (items.length === 0) {
      event.preventDefault();
      panel.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const handlePanelBlur = (event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget;
    if (next && !event.currentTarget.contains(next as Node)) {
      closeRef.current?.focus();
    }
  };

  const renderItem = (id: RailNavId) => {
    const item = RAIL_ITEMS[id];
    const isActive = active === id;
    return (
      <button
        key={id}
        type="button"
        className={`app-sheet__card${isActive ? " is-active" : ""}`}
        style={{ "--rail-tone": item.tone } as CSSProperties}
        data-nav-id={id}
        aria-current={isActive ? "page" : undefined}
        onClick={() => {
          onClose();
          onSelect(id);
        }}
      >
        <span className="app-sheet__icon" aria-hidden="true">
          <RailGlyph name={item.icon} />
        </span>
        <span className="app-sheet__card-label">{t(item.labelKey)}</span>
      </button>
    );
  };

  const sheet = (
    <div className="app-sheet__scrim" role="presentation" onClick={handleScrimClick}>
      <div
        ref={panelRef}
        id="app-more-sheet"
        className="app-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={handlePanelKeyDown}
        onBlur={handlePanelBlur}
      >
        <div className="app-sheet__handle" aria-hidden="true" />
        <div className="app-sheet__head">
          <h2 id={titleId} className="app-sheet__title">
            {t("shell.more")}
          </h2>
          <button
            ref={closeRef}
            type="button"
            className="app-sheet__close"
            aria-label={t("shell.closeMenu")}
            onClick={onClose}
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <p className="app-sheet__section-label">{t("shell.groupPlay")}</p>
        <div className="app-sheet__grid">{MORE_SHEET_PLAY_IDS.map(renderItem)}</div>
        {RAIL_GROUPS.map((group) => (
          <section key={group.id} className="app-sheet__group" aria-labelledby={`${titleId}-${group.id}`}>
            <h3 id={`${titleId}-${group.id}`} className="app-sheet__section-label">
              {t(group.labelKey || "shell.groupPrimary")}
            </h3>
            <div className="app-sheet__grid">{group.items.map(renderItem)}</div>
          </section>
        ))}

        <p className="app-sheet__section-label">{t("shell.accountSection")}</p>
        <div className="app-sheet__grid">
          <button
            type="button"
            className={`app-sheet__card${active === "account" ? " is-active" : ""}`}
            style={{ "--rail-tone": RAIL_ITEMS.account.tone } as CSSProperties}
            data-nav-id="account"
            aria-current={active === "account" ? "page" : undefined}
            onClick={() => {
              onClose();
              onAccount();
            }}
          >
            <span className="app-sheet__icon" aria-hidden="true">
              <AccountIcon size={18} />
            </span>
            <span className="app-sheet__card-label">{t("nav.account")}</span>
          </button>
          {onSettings && (
            <button
              type="button"
              className="app-sheet__card"
              style={{ "--rail-tone": "var(--color-info)" } as CSSProperties}
              data-nav-id="settings"
              onClick={() => {
                onClose();
                onSettings();
              }}
            >
              <span className="app-sheet__icon" aria-hidden="true">
                <SettingsIcon size={18} />
              </span>
              <span className="app-sheet__card-label">{t("shell.settings")}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return portal ? createPortal(sheet, document.body) : sheet;
}
