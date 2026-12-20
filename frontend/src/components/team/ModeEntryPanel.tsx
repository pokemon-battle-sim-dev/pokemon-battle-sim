// PvE / PvP mode entry & opponent team difficulty selector rendered inside TeamBuilderPage.
//
// Guides players cleanly through:
//   1. Battle Mode: PvE Local (offline-ready) | PvE Online | PvP (Coming Soon)
//   2. AI Intelligence Tier: Easy | Normal | Hard | Expert | MCTS
//   3. Opponent Squad Difficulty (generated from both individual & team ratings)

import { useTranslation } from "react-i18next";
import type { AiDifficulty } from "../../battle/engine/ai";
import type { OpponentTeamTier } from "../../utils/teamRating";
import { titleCase } from "../../utils/format";
import { CpuIcon, ShieldIcon, SparklesIcon, SwordsIcon } from "../Icons";

export type PlayMode = "pve-local" | "pve-online";

const OPPONENT_TIERS: { id: OpponentTeamTier; labelKey: string; descKey: string }[] = [
  { id: "underdog", labelKey: "mode.oppUnderdog", descKey: "mode.oppUnderdogDesc" },
  { id: "balanced-match", labelKey: "mode.oppBalanced", descKey: "mode.oppBalancedDesc" },
  { id: "ace-carry", labelKey: "mode.oppAce", descKey: "mode.oppAceDesc" },
  { id: "elite", labelKey: "mode.oppElite", descKey: "mode.oppEliteDesc" },
  { id: "custom", labelKey: "mode.oppCustom", descKey: "mode.oppCustomDesc" },
];

export function ModeEntryPanel({
  playMode,
  backendOnline,
  aiDifficulty,
  opponentTier,
  onChangeMode,
  onChangeAiDifficulty,
  onChangeOpponentTier,
  onGenerateOpponent,
  generatingOpponent,
  onOpenPvp,
}: {
  playMode: PlayMode;
  backendOnline: boolean;
  aiDifficulty: AiDifficulty;
  opponentTier: OpponentTeamTier;
  onChangeMode: (m: PlayMode) => void;
  onChangeAiDifficulty: (d: AiDifficulty) => void;
  onChangeOpponentTier: (t: OpponentTeamTier) => void;
  onGenerateOpponent: (tier: Exclude<OpponentTeamTier, "custom">) => void;
  generatingOpponent: boolean;
  onOpenPvp?: () => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="mode-entry-panel" aria-label={t("mode.heading")}>
      <div className="mode-entry-row">
        <div className="mode-step-group">
          <span className="mode-step-label">1 · {t("mode.stepMode")}</span>
          <div className="mode-card-row">
            <button
              type="button"
              className={`mode-pill-card${playMode === "pve-local" ? " active" : ""}`}
              onClick={() => onChangeMode("pve-local")}
            >
              <CpuIcon size={15} />
              <span>
                <strong>{t("mode.pveLocal")}</strong>
                <small>{t("mode.pveLocalDesc")}</small>
              </span>
            </button>

            <button
              type="button"
              className={`mode-pill-card${playMode === "pve-online" ? " active" : ""}`}
              disabled={!backendOnline}
              title={!backendOnline ? t("team.onlineOfflineHint") : undefined}
              onClick={() => onChangeMode("pve-online")}
            >
              <SwordsIcon size={15} />
              <span>
                <strong>
                  {t("mode.pveOnline")}
                  {!backendOnline && <em className="mode-tag-off">{t("team.offlineTag")}</em>}
                </strong>
                <small>{t("mode.pveOnlineDesc")}</small>
              </span>
            </button>

            <button
              type="button"
              className={`mode-pill-card${onOpenPvp ? " mode-pill-card--pvp" : " disabled"}`}
              disabled={!onOpenPvp}
              aria-disabled={!onOpenPvp}
              onClick={() => onOpenPvp?.()}
            >
              <ShieldIcon size={15} />
              <span>
                <strong>
                  {t("mode.pvp")}
                  <em className={onOpenPvp ? "mode-tag-live" : "mode-tag-soon"}>
                    {onOpenPvp ? t("pvp.entryTag") : t("mode.comingSoon")}
                  </em>
                </strong>
                <small>{onOpenPvp ? t("pvp.entryDesc") : t("mode.pvpDesc")}</small>
              </span>
            </button>
          </div>
        </div>

        <div className="mode-step-group">
          <span className="mode-step-label">2 · {t("team.aiDifficulty")}</span>
          <div className="ai-tier-picker" role="group" aria-label={t("team.aiDifficulty")}>
            {(["easy", "normal", "hard", "expert", "mcts"] as AiDifficulty[]).map((tier) => (
              <button
                key={tier}
                type="button"
                className={`ai-tier-btn${aiDifficulty === tier ? " active" : ""}`}
                aria-pressed={aiDifficulty === tier}
                onClick={() => onChangeAiDifficulty(tier)}
              >
                {tier === "mcts" ? "MCTS" : titleCase(tier)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mode-entry-row mode-entry-row--opp">
        <span className="mode-step-label">3 · {t("mode.stepOpponent")}</span>
        <div className="opp-tier-row">
          {OPPONENT_TIERS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`opp-tier-chip${opponentTier === opt.id ? " active" : ""}`}
              title={t(opt.descKey)}
              onClick={() => {
                onChangeOpponentTier(opt.id);
                if (opt.id !== "custom") onGenerateOpponent(opt.id);
              }}
            >
              {opt.id !== "custom" && <SparklesIcon size={12} />}
              <span>{t(opt.labelKey)}</span>
            </button>
          ))}
          {generatingOpponent && <span className="muted" style={{ fontSize: "0.75rem" }}>…</span>}
        </div>
      </div>
    </section>
  );
}
