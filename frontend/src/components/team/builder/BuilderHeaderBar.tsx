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

  const modeClass = (active: boolean) => `tb-mode-btn${active ? " is-active" : ""}`;

  const ghostButton = "tb-btn tb-btn--ghost";
  const labelClass = "tb-field-label";
  const selectClass = "tb-select";

  return (
    <header className="tb-header">
      <div className="tb-header__row">
          <div className="tb-header__controls">
            <div className="min-w-0">
              <span className={labelClass}>{t("builderUi.bar.mode")}</span>
              <div
                role="group"
                aria-label={t("builderUi.bar.mode")}
                className="tb-mode-group"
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

            <div className="tb-header__pickers">
              <label className="tb-field tb-field--ai">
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
              <label className="tb-field tb-field--opponent">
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
              className={`${ghostButton} tb-header__customize`}
            >
              <LayersIcon size={14} />
              <span>{t("builderUi.bar.customizeOpponent")}</span>
            </button>
          </div>

          <div className="tb-header__actions">
            <button
              type="button"
              onClick={onSaveSquad}
              className="tb-btn tb-btn--save"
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
                className="tb-btn tb-btn--icon"
              >
                <span aria-hidden="true" className="relative -top-1.5 leading-none">...</span>
              </button>
              {menuOpen && (
                <div
                  role="menu"
                  aria-label={t("builderUi.bar.more")}
                  className="tb-menu"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={starterBusy || !teamEmpty}
                    onClick={() => {
                      setMenuOpen(false);
                      onQuickStarter();
                    }}
                    className="tb-menu__item"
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
          <button
            type="button"
            disabled={startDisabled}
            onClick={onStartBattle}
            className="tb-btn tb-btn--primary tb-header__start disabled:cursor-not-allowed"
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
    </header>
  );
}
