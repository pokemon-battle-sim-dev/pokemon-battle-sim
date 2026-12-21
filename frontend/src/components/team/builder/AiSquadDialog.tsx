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
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tb-ai-dialog-title"
        className="flex max-h-[min(90vh,56rem)] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-border bg-surface-raised shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5 sm:px-5">
          <h2
            id="tb-ai-dialog-title"
            className="font-heading text-lg font-bold tracking-tight text-fg sm:text-xl"
          >
            {t("builderUi.opponent.dialogTitle")}
          </h2>
          <button
            ref={closeRef}
            type="button"
            aria-label={t("builderUi.opponent.close")}
            title={t("builderUi.opponent.close")}
            onClick={onClose}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface p-0 text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg"
          >
            <CloseIcon size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">{children}</div>
      </div>
    </div>
  );
}
