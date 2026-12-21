import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { PlayMode } from "../ModeEntryPanel";
import type { AiDifficulty } from "../../../battle/engine/ai";
import type { OpponentTeamTier } from "../../../utils/teamRating";
import { titleCase } from "../../../utils/format";
import {
  ArrowRightIcon,
  BookIcon,
  LayersIcon,
  SparklesIcon,
  SwordsIcon,
  TrashIcon,
} from "../../Icons";

const AI_OPTIONS: AiDifficulty[] = ["easy", "normal", "hard", "expert", "mcts"];
const OPPONENT_TIERS: Exclude<OpponentTeamTier, "custom">[] = [
  "underdog",
  "balanced-match",
  "ace-carry",
  "elite",
];
const OPPONENT_LABEL_KEYS: Record<Exclude<OpponentTeamTier, "custom">, string> = {
  underdog: "mode.oppUnderdog",
  "balanced-match": "mode.oppBalanced",
  "ace-carry": "mode.oppAce",
  elite: "mode.oppElite",
};

/**
 * Compact single-screen control bar replacing the 4-step wizard header.
 * Every control delegates to the existing battle/AI/opponent handlers.
 */
export function BuilderHeaderBar({
  playMode,
  backendOnline,
  aiDifficulty,
  opponentTier,
  opponentBusy,
  busy,
  teamEmpty,
  starterBusy,
  onPlayModeChange,
  onOpenPvp,
  onAiChange,
  onOpponentTierChange,
  onOpenCustomOpponent,
  onStartBattle,
  onOpenPokedex,
  onSaveSquad,
  onOpenVault,
  onQuickStarter,
  onClearSquad,
}: {
  playMode: PlayMode;
  backendOnline: boolean;
  aiDifficulty: AiDifficulty;
  opponentTier: OpponentTeamTier;
  opponentBusy: boolean;
  busy: boolean;
  teamEmpty: boolean;
  starterBusy: boolean;
  onPlayModeChange: (mode: PlayMode) => void;
  onOpenPvp?: () => void;
  onAiChange: (difficulty: AiDifficulty) => void;
  onOpponentTierChange: (tier: Exclude<OpponentTeamTier, "custom">) => void;
  onOpenCustomOpponent: () => void;
  onStartBattle: () => void;
  onOpenPokedex: () => void;
  onSaveSquad: () => void;
  onOpenVault: () => void;
  onQuickStarter: () => void;
  onClearSquad: () => void;
}) {
  const { t } = useTranslation();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const startDisabled =
    playMode === "pve-online" && (teamEmpty || busy || !backendOnline);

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

  const modeClass = (active: boolean) =>
    `inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border-0 px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
      active
        ? "bg-primary text-on-primary shadow-sm"
        : "bg-transparent text-fg-secondary hover:bg-surface-hover hover:text-fg disabled:cursor-not-allowed disabled:opacity-45"
    }`;

  const ghostButton =
    "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-45";
  const labelClass =
    "mb-1 block text-[10px] font-bold uppercase tracking-[0.14em] text-fg-secondary";
  const selectClass =
    "h-10 w-full rounded-xl border border-border bg-surface px-2.5 text-xs font-semibold text-fg outline-none transition focus:border-primary/60 focus:ring-2 focus:ring-primary/20";

  return (
    <header className="tb-header rounded-3xl border border-border bg-surface-raised p-3 shadow-lg sm:p-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-end">
            <div className="min-w-0 lg:shrink-0">
              <span className={labelClass}>{t("builderUi.bar.mode")}</span>
              <div
                role="group"
                aria-label={t("builderUi.bar.mode")}
                className="grid w-full grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1 lg:w-auto"
              >
                <button
                  type="button"
                  aria-pressed={playMode === "pve-local"}
                  className={modeClass(playMode === "pve-local")}
                  onClick={() => onPlayModeChange("pve-local")}
                >
                  {t("builderUi.mode.local")}
                </button>
                <button
                  type="button"
                  aria-pressed={playMode === "pve-online"}
                  disabled={!backendOnline}
                  title={!backendOnline ? t("builderUi.bar.onlineUnavailable") : undefined}
                  className={modeClass(playMode === "pve-online")}
                  onClick={() => onPlayModeChange("pve-online")}
                >
                  {t("builderUi.mode.online")}
                </button>
                <button
                  type="button"
                  aria-pressed={false}
                  disabled={!onOpenPvp}
                  className={modeClass(false)}
                  onClick={onOpenPvp}
                >
                  {t("builderUi.mode.pvp")}
                </button>
              </div>
            </div>

            <div className="grid min-w-0 grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] gap-2 sm:flex sm:items-end">
              <label className="block min-w-0 sm:w-[7.25rem]">
                <span className={labelClass}>{t("builderUi.bar.ai")}</span>
                <select
                  value={aiDifficulty}
                  aria-label={t("builderUi.bar.ai")}
                  onChange={(event) => onAiChange(event.target.value as AiDifficulty)}
                  className={selectClass}
                >
                  {AI_OPTIONS.map((tier) => (
                    <option key={tier} value={tier}>
                      {tier === "mcts" ? "MCTS" : titleCase(tier)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block min-w-0 sm:w-[11.75rem]">
                <span className={labelClass}>{t("builderUi.bar.opponent")}</span>
                <select
                  value={opponentTier}
                  aria-label={t("builderUi.bar.opponent")}
                  disabled={opponentBusy}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "custom") onOpenCustomOpponent();
                    else onOpponentTierChange(value as Exclude<OpponentTeamTier, "custom">);
                  }}
                  className={selectClass}
                >
                  {OPPONENT_TIERS.map((tier) => (
                    <option key={tier} value={tier}>
                      {t(OPPONENT_LABEL_KEYS[tier])}
                    </option>
                  ))}
                  <option value="custom">{t("mode.oppCustom")}</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={onOpenCustomOpponent}
              disabled={opponentBusy}
              className={`${ghostButton} w-full sm:w-auto`}
            >
              <LayersIcon size={14} />
              <span>{t("builderUi.bar.customizeOpponent")}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 xl:justify-end">
            <button
              type="button"
              onClick={onSaveSquad}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-primary-soft px-3 text-xs font-semibold text-primary-text transition-colors hover:border-primary hover:bg-primary hover:text-on-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <SparklesIcon size={14} />
              <span>{t("builderUi.actions.save")}</span>
            </button>
            <button type="button" onClick={onOpenVault} className={ghostButton}>
              <LayersIcon size={14} />
              <span>{t("builderUi.actions.vault")}</span>
            </button>
            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-label={t("builderUi.bar.more")}
                title={t("builderUi.bar.more")}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((value) => !value)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-surface p-0 text-base font-bold tracking-widest text-fg-secondary transition-colors hover:bg-surface-hover hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <span aria-hidden="true" className="relative -top-1.5 leading-none">...</span>
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  aria-label={t("builderUi.bar.more")}
                  className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-border bg-surface-raised p-1.5 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={starterBusy || !teamEmpty}
                    onClick={() => {
                      setMenuOpen(false);
                      onQuickStarter();
                    }}
                    className="flex h-10 w-full items-center gap-2 rounded-xl border-0 bg-transparent px-3 text-left text-xs font-semibold text-fg transition-colors hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <SparklesIcon size={14} className="text-primary-text" />
                    <span>{t("team.quickStarter")}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={teamEmpty}
                    onClick={() => {
                      setMenuOpen(false);
                      onClearSquad();
                    }}
                    className="flex h-10 w-full items-center gap-2 rounded-xl border-0 bg-transparent px-3 text-left text-xs font-semibold text-danger transition-colors hover:bg-danger/10 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <TrashIcon size={14} />
                    <span>{t("team.clearTeam")}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
          <button type="button" onClick={onOpenPokedex} className={`${ghostButton} w-full sm:w-auto`}>
            <BookIcon size={15} />
            <span>{t("team.openPokedex")}</span>
          </button>
          <button
            type="button"
            disabled={startDisabled}
            onClick={onStartBattle}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border-0 bg-primary px-5 text-sm font-bold text-on-primary shadow-lg shadow-primary/20 transition-[filter,background-color] hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
          >
            <SwordsIcon size={17} />
            <span>
              {busy
                ? t("team.generating")
                : playMode === "pve-online"
                  ? t("mode.startOnline")
                  : t("mode.startLocal")}
            </span>
            {!busy && <ArrowRightIcon size={15} />}
          </button>
        </div>
      </div>
    </header>
  );
}
