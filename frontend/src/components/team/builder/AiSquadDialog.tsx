import { useEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CloseIcon } from "../../Icons";

/**
 * Modal host for the existing OpponentDifficultyStepPage and the opponent
 * SquadBuilderStepPage. Keeps the single-screen editor free of wizard steps
 * while preserving custom AI squad editing.
 */
export function AiSquadDialog({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="tb-dialog-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tb-ai-dialog-title"
        className="tb-dialog"
      >
        <header className="tb-dialog__head">
          <h2 id="tb-ai-dialog-title" className="tb-dialog__title">
            {t("builderUi.opponent.dialogTitle")}
          </h2>
          <button
            ref={closeRef}
            type="button"
            aria-label={t("builderUi.opponent.close")}
            title={t("builderUi.opponent.close")}
            onClick={onClose}
            className="tb-dialog__close"
          >
            <CloseIcon size={16} />
          </button>
        </header>
        <div className="tb-dialog__body">{children}</div>
      </div>
    </div>
  );
}
