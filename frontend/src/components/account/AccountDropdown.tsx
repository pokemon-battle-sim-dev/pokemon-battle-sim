import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useAccount } from "../../store/account";
import { getPokemonImage } from "../../utils/pokemonAssets";
import "../../styles/account-hub.css";

export type AccountHubTab = "overview" | "teams" | "pokemon" | "history";

export function AccountDropdown({
  onOpenHub,
}: {
  onOpenHub: (tab: AccountHubTab) => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const { account, trainerStats, openModal, logout } = useAccount();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!account) {
    return (
      <button
        type="button"
        className="acct-trigger-btn"
        aria-label={isZh ? "登录训练家账号" : "Sign in to Trainer Account"}
        onClick={openModal}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M5 20a7 7 0 0 1 14 0" />
        </svg>
        <span className="acct-trigger-label">{isZh ? "账号" : "Account"}</span>
      </button>
    );
  }

  const avatar = account.avatarSpecies || "pikachu";
  const activeTitle = trainerStats.activeTitle;

  const go = (tab: AccountHubTab) => {
    setOpen(false);
    onOpenHub(tab);
  };

  return (
    <div ref={wrapRef} className="acct-menu-wrap">
      <button
        type="button"
        className="acct-avatar-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${account.displayName} (@${account.username})`}
        onClick={() => setOpen((v) => !v)}
      >
        <img
          src={getPokemonImage(avatar, "thumb")}
          alt=""
          className="acct-mini-avatar"
        />
        <span className="acct-trigger-label">@{account.username}</span>
        <svg
          className="acct-trigger-caret"
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div className="acct-dropdown" role="menu">
          <div className="acct-dd-head">
            <img src={getPokemonImage(avatar, "thumb")} alt="" className="acct-dd-avatar" />
            <div className="acct-dd-identity">
              <strong>{account.displayName}</strong>
              <small>@{account.username}</small>
            </div>
          </div>

          <div className="acct-dd-stats">
            <span className={`title-badge tone-${activeTitle.tone}`}>
              {isZh ? activeTitle.nameZh : activeTitle.nameEn}
            </span>
            <span>{trainerStats.points} pts</span>
            <span>· {trainerStats.wins}W / {trainerStats.losses}L</span>
          </div>

          <div className="acct-dd-list">
            <button type="button" role="menuitem" className="acct-dd-item" onClick={() => go("overview")}>
              <span className="acct-dd-item-left">
                {isZh ? "个人主页与头衔" : "Your Profile"}
              </span>
            </button>
            <button type="button" role="menuitem" className="acct-dd-item" onClick={() => go("teams")}>
              <span className="acct-dd-item-left">
                {isZh ? "保存的队伍" : "Saved Teams"}
              </span>
              <span className="acct-dd-count">{account.savedTeams.length}</span>
            </button>
            <button type="button" role="menuitem" className="acct-dd-item" onClick={() => go("pokemon")}>
              <span className="acct-dd-item-left">
                {isZh ? "保存的宝可梦" : "Saved Pokémon"}
              </span>
              <span className="acct-dd-count">{account.savedPokemon.length}</span>
            </button>
            <button type="button" role="menuitem" className="acct-dd-item" onClick={() => go("history")}>
              <span className="acct-dd-item-left">
                {isZh ? "对战历史记录" : "Battle History"}
              </span>
              <span className="acct-dd-count">{account.battleHistory.length}</span>
            </button>

            <div className="acct-dd-sep" />

            <button
              type="button"
              role="menuitem"
              className="acct-dd-item danger"
              onClick={() => {
                setOpen(false);
                logout();
              }}
            >
              <span>{isZh ? "退出登录" : "Sign Out"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
