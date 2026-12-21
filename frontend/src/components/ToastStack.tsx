import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type PointerEvent,
} from "react";
import { useTranslation } from "react-i18next";
import {
  dismissToast,
  toast as showToast,
  useToasts,
  type ToastEntry,
  type ToastKind,
} from "../store/toast";
import { AlertIcon, CheckIcon, CloseIcon, SparklesIcon } from "./Icons";

const KIND_ICON: Record<ToastKind, typeof CheckIcon> = {
  success: CheckIcon,
  error: AlertIcon,
  warning: AlertIcon,
  info: SparklesIcon,
};

function ToastItem({ entry }: { entry: ToastEntry }) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const [paused, setPaused] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const remainingRef = useRef(entry.duration);
  const startedAtRef = useRef(0);
  const dragRef = useRef<{ pointerId: number; startX: number } | null>(null);
  const Icon = KIND_ICON[entry.kind];

  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (entry.leaving || entry.duration <= 0 || paused) return;
    startedAtRef.current = Date.now();
    const timer = setTimeout(() => dismissToast(entry.id), remainingRef.current);
    return () => {
      clearTimeout(timer);
      if (!entry.leaving) {
        remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startedAtRef.current));
      }
    };
  }, [paused, entry.leaving, entry.id, entry.duration]);

  const pause = () => setPaused(true);
  const resume = (event?: FocusEvent<HTMLLIElement>) => {
    if (event && event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setPaused(false);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || (event.target as HTMLElement).closest("button, a")) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setDragX(event.clientX - drag.startX);
  };
  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    if (Math.abs(dragX) > 72) {
      dismissToast(entry.id);
    } else {
      setDragX(0);
    }
  };

  const itemClass = [
    "toast-item",
    shown ? "is-visible" : "is-entering",
    entry.leaving ? "is-leaving" : "",
  ]
    .filter(Boolean)
    .join(" ");
  const toastClass = `toast toast--${entry.kind}${paused ? " is-paused" : ""}${dragging ? " is-dragging" : ""}`;

  return (
    <li
      className={itemClass}
      onMouseEnter={pause}
      onMouseLeave={() => setPaused(false)}
      onFocus={pause}
      onBlur={resume}
    >
      <div
        className={toastClass}
        role={entry.kind === "error" || entry.kind === "warning" ? "alert" : "status"}
        aria-atomic="true"
        style={{ "--swipe-x": `${dragX}px` } as CSSProperties}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <span className="toast__icon" aria-hidden="true">
          <Icon size={17} />
        </span>
        <div className="toast__body">
          <p className="toast__title">{entry.title}</p>
          {entry.description ? <p className="toast__desc">{entry.description}</p> : null}
          {entry.actions.length > 0 ? (
            <div className="toast__actions">
              {entry.actions.map((action, index) => (
                <button
                  key={`${entry.id}-action-${index}`}
                  type="button"
                  className={`toast__action ${action.tone === "primary" ? "primary" : "ghost"}`}
                  onClick={() => {
                    action.onClick?.();
                    if (!action.keepOpen) dismissToast(entry.id);
                  }}
                >
                  {action.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="toast__close"
          aria-label={t("common.dismiss")}
          onClick={() => dismissToast(entry.id)}
        >
          <CloseIcon size={14} />
        </button>
        {entry.duration > 0 ? (
          <span
            className="toast__timer"
            aria-hidden="true"
            style={{ animationDuration: `${entry.duration}ms` }}
          />
        ) : null}
      </div>
    </li>
  );
}

/** Top-right on desktop, above the mobile dock; the one place toasts are rendered. */
export function ToastStack() {
  const { t } = useTranslation();
  const toasts = useToasts();
  if (toasts.length === 0) return null;
  return (
    <ul className="toast-stack" aria-label={t("common.notifications")}>
      {toasts.map((entry) => (
        <ToastItem key={entry.id} entry={entry} />
      ))}
    </ul>
  );
}

/** Re-export so feature modules can import both the store and the host from one place. */
export { showToast };
