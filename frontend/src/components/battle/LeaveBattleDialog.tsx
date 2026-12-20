import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { LogOutIcon } from "../Icons";

/**
 * Lightweight guard shown when the player tries to leave a battle that is
 * still in progress. Staying is the primary action; leaving forfeits the match.
 */
export function LeaveBattleDialog({
  open,
  onStay,
  onLeave,
}: {
  open: boolean;
  onStay: () => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) dlg.showModal();
    else if (!open && dlg.open) dlg.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="leave-dialog"
      aria-labelledby="leave-battle-title"
      onCancel={(event) => {
        event.preventDefault();
        onStay();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onStay();
      }}
    >
      <div className="leave-dialog-shell">
        <div className="leave-dialog-icon" aria-hidden="true">
          <LogOutIcon size={20} />
        </div>
        <h2 id="leave-battle-title">{t("battle.leaveTitle")}</h2>
        <p>{t("battle.leaveBody")}</p>
        <div className="leave-dialog-actions">
          <button type="button" className="nav-btn nav-btn-primary" onClick={onStay} autoFocus>
            {t("battle.leaveStay")}
          </button>
          <button type="button" className="nav-btn leave-dialog-forfeit" onClick={onLeave}>
            {t("battle.leaveConfirm")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
