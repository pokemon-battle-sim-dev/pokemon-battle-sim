import {
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { settleConfirm, useConfirmState } from "../store/confirm";

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const DRAG_DISMISS_PX = 72;

/**
 * The single confirmation dialog. Scrim, focus trap, Escape, and phone
 * drag-to-dismiss all resolve the promise opened by confirmAction().
 */
export function ConfirmHost() {
  const { t } = useTranslation();
  const state = useConfirmState();
  const titleId = useId();
  const messageId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ pointerId: number; startY: number; startedAt: number } | null>(null);
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);

  const openKey = state?.phase === "open" ? state.key : null;
  const danger = state?.options.tone === "danger";

  useEffect(() => {
    if (openKey === null) return;
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDragY(0);
    setDragging(false);
    const target = danger ? cancelRef.current : confirmRef.current;
    target?.focus();
    return () => {
      const restore = restoreFocusRef.current;
      if (restore && document.contains(restore)) restore.focus();
    };
  }, [openKey, danger]);

  if (!state) return null;
  const { options, phase } = state;

  const onPanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      settleConfirm(false);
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

  const onScrimMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) settleConfirm(false);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || !window.matchMedia("(max-width: 639px)").matches) return;
    if ((event.target as HTMLElement).closest("button, a, input, textarea, select")) return;
    dragRef.current = { pointerId: event.pointerId, startY: event.clientY, startedAt: Date.now() };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setDragY(Math.max(0, event.clientY - drag.startY));
  };
  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    const distance = Math.max(0, event.clientY - drag.startY);
    const velocity = distance / Math.max(1, Date.now() - drag.startedAt);
    if (distance > DRAG_DISMISS_PX || (velocity > 0.65 && distance > 28)) {
      settleConfirm(false);
    } else {
      setDragY(0);
    }
  };
  const onBlurPanel = (event: FocusEvent<HTMLDivElement>) => {
    if (phase !== "open") return;
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) {
      (event.currentTarget.querySelector<HTMLElement>(FOCUSABLE) ?? event.currentTarget).focus();
    }
  };

  return createPortal(
    <div
      className={`modal-scrim confirm-scrim${phase === "leaving" ? " is-exiting" : ""}`}
      onMouseDown={onScrimMouseDown}
    >
      <div
        ref={panelRef}
        className={`modal-panel modal-panel--sm confirm-panel${dragging ? " is-dragging" : ""}`}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={options.message ? messageId : undefined}
        tabIndex={-1}
        style={{ ["--confirm-drag" as string]: `${dragY}px` } as React.CSSProperties}
        onKeyDown={onPanelKeyDown}
        onBlur={onBlurPanel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <span className="confirm-sheet-handle" aria-hidden="true" />
        <div className="confirm-panel__body">
          <h2 id={titleId} className="confirm-title">
            {options.title}
          </h2>
          {options.message ? (
            <p id={messageId} className="confirm-message">
              {options.message}
            </p>
          ) : null}
        </div>
        <div className="confirm-panel__actions">
          <button
            ref={cancelRef}
            type="button"
            className="confirm-btn confirm-btn--ghost"
            onClick={() => settleConfirm(false)}
          >
            {options.cancelLabel ?? t("common.cancel")}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`confirm-btn confirm-btn--primary${danger ? " confirm-btn--danger" : ""}`}
            onClick={() => settleConfirm(true)}
          >
            {options.confirmLabel ?? t("common.confirm")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
