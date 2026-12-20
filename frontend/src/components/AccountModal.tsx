import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAccount } from "../store/account";
import { titleCase } from "../utils/format";
import { CheckIcon, CloseIcon, TrashIcon } from "./Icons";
import "../styles/account.css";

type Tab = "profile" | "saved" | "history";

export function AccountModal() {
  const { t } = useTranslation();
  const {
    account,
    modalOpen,
    closeModal,
    register,
    login,
    logout,
    deletePokemon,
    deleteTeam,
  } = useAccount();

  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>("profile");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (modalOpen && !dlg.open) dlg.showModal();
    else if (!modalOpen && dlg.open) dlg.close();
  }, [modalOpen]);

  const submitAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (authMode === "register") {
        await register(username, password, displayName);
      } else {
        await login(username, password);
      }
      setPassword("");
      closeModal();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="acct-dialog"
      aria-label={t("accountModal.title")}
      onClose={closeModal}
      onClick={(e) => {
        if (e.target === dialogRef.current) closeModal();
      }}
    >
      <div className="acct-shell">
        <header className="acct-head">
          <h2>{account ? `Trainer · ${account.displayName}` : t("accountModal.title")}</h2>
          <button
            type="button"
            className="arena-icon-btn"
            onClick={closeModal}
            aria-label={t("accountModal.close")}
          >
            <CloseIcon size={16} />
          </button>
        </header>

        {account && (
          <div className="acct-tabs" role="tablist">
            {(
              [
                ["profile", "Profile"],
                ["saved", `Saved (${account.savedPokemon.length + account.savedTeams.length})`],
                ["history", `History (${account.battleHistory.length})`],
              ] as [Tab, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={tab === k}
                className={`acct-tab${tab === k ? " active" : ""}`}
                onClick={() => setTab(k)}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="acct-body">
          {!account ? (
            <form className="acct-form" onSubmit={submitAuth}>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  type="button"
                  className={`nav-btn ${authMode === "login" ? "nav-btn-primary" : "nav-btn-secondary"}`}
                  onClick={() => {
                    setAuthMode("login");
                    setError(null);
                  }}
                >
                  {t("accountModal.signIn")}
                </button>
                <button
                  type="button"
                  className={`nav-btn ${authMode === "register" ? "nav-btn-primary" : "nav-btn-secondary"}`}
                  onClick={() => {
                    setAuthMode("register");
                    setError(null);
                  }}
                >
                  {t("accountModal.createAccount")}
                </button>
              </div>
              <p className="acct-intro">{t("accountModal.intro")}</p>
              <div className="acct-benefits">
                <span>
                  <CheckIcon size={13} />
                  {t("accountModal.benefitTeams")}
                </span>
                <span>
                  <CheckIcon size={13} />
                  {t("accountModal.benefitHistory")}
                </span>
                <span>
                  <CheckIcon size={13} />
                  {t("accountModal.benefitTitles")}
                </span>
              </div>
              <label>
                {t("accountModal.username")}
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t("accountModal.usernamePlaceholder")}
                  required
                />
              </label>
              {authMode === "register" && (
                <label>
                  {t("accountModal.displayName")}
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={t("accountModal.displayNamePlaceholder")}
                  />
                </label>
              )}
              <label>
                {t("accountModal.password")}
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t("accountModal.passwordPlaceholder")}
                  required
                />
              </label>
              {error && <div className="error-banner">{error}</div>}
              <div className="acct-actions">
                <button type="submit" className="nav-btn nav-btn-primary" disabled={busy}>
                  {authMode === "register" ? t("accountModal.createAndSignIn") : t("accountModal.signIn")}
                </button>
                <button
                  type="button"
                  className="nav-btn nav-btn-secondary"
                  onClick={closeModal}
                >
                  {t("accountModal.maybeLater")}
                </button>
              </div>
            </form>
          ) : tab === "profile" ? (
            <div className="acct-form">
              <div className="acct-list-item">
                <div>
                  <strong>{account.displayName}</strong>
                  <div><small>@{account.username}</small></div>
                </div>
                <button type="button" className="nav-btn nav-btn-secondary" onClick={logout}>
                  Sign Out
                </button>
              </div>
              <div className="acct-list-item">
                <small>Saved Pokémon</small>
                <strong>{account.savedPokemon.length}</strong>
              </div>
              <div className="acct-list-item">
                <small>Saved Teams</small>
                <strong>{account.savedTeams.length}</strong>
              </div>
              <div className="acct-list-item">
                <small>Recorded Battles</small>
                <strong>{account.battleHistory.length}</strong>
              </div>
            </div>
          ) : tab === "saved" ? (
            <>
              <strong style={{ fontSize: "0.82rem" }}>Saved Teams ({account.savedTeams.length})</strong>
              {!account.savedTeams.length && <small className="muted">No saved teams yet.</small>}
              {account.savedTeams.map((t) => (
                <div key={t.id} className="acct-list-item">
                  <div>
                    <strong>{t.name}</strong>
                    <div>
                      <small>
                        {t.side.toUpperCase()} · {t.entries.map((e) => titleCase(e.pokemon.name)).join(", ")}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tiny-icon danger-btn"
                    aria-label={`Delete ${t.name}`}
                    onClick={() => void deleteTeam(t.id)}
                  >
                    <TrashIcon size={13} />
                  </button>
                </div>
              ))}
              <strong style={{ fontSize: "0.82rem", marginTop: 8 }}>
                Saved Pokémon ({account.savedPokemon.length})
              </strong>
              {!account.savedPokemon.length && <small className="muted">No saved Pokémon yet.</small>}
              {account.savedPokemon.map((m) => (
                <div key={m.id} className="acct-list-item">
                  <div>
                    <strong>{m.label}</strong>
                    <div>
                      <small>
                        {titleCase(m.pokemon.name)} · {titleCase(m.pokemon.ability)} · {m.pokemon.nature}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="tiny-icon danger-btn"
                    aria-label={`Delete ${m.label}`}
                    onClick={() => void deletePokemon(m.id)}
                  >
                    <TrashIcon size={13} />
                  </button>
                </div>
              ))}
            </>
          ) : (
            <>
              {!account.battleHistory.length && (
                <small className="muted">No battle records yet. Complete a battle to log it here.</small>
              )}
              {account.battleHistory.map((h) => {
                const cls = h.winner === "player" ? "win" : h.winner === "opponent" ? "lose" : "draw";
                return (
                  <div key={h.id} className="acct-list-item">
                    <div>
                      <strong>
                        {h.playerTeamNames.map(titleCase).join(", ")} vs{" "}
                        {h.opponentTeamNames.map(titleCase).join(", ")}
                      </strong>
                      <div>
                        <small>
                          {h.mode.toUpperCase()}
                          {h.aiDifficulty ? ` · AI ${h.aiDifficulty.toUpperCase()}` : ""} · {h.turnCount} turns ·{" "}
                          {new Date(h.endedAt).toLocaleString()}
                        </small>
                      </div>
                    </div>
                    <span className={`acct-history-badge ${cls}`}>{h.winner.toUpperCase()}</span>
                  </div>
                );
              })}
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}
