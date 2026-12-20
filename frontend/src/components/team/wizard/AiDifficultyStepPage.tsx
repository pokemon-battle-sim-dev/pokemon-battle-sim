import { useTranslation } from "react-i18next";
import type { AiDifficulty } from "../../../battle/engine/ai";
import { titleCase } from "../../../utils/format";
import { CpuIcon, SparklesIcon, SwordsIcon } from "../../Icons";

interface TierInfo {
  id: AiDifficulty;
  stars: number;
  descKey: string;
  badge: string;
}

export const AI_TIERS: TierInfo[] = [
  { id: "easy", stars: 1, descKey: "wizard.aiEasyDesc", badge: "Casual" },
  { id: "normal", stars: 2, descKey: "wizard.aiNormalDesc", badge: "Balanced" },
  { id: "hard", stars: 3, descKey: "wizard.aiHardDesc", badge: "Tactical" },
  { id: "expert", stars: 4, descKey: "wizard.aiExpertDesc", badge: "Heuristic+" },
  // MCTS is an alternative search style, not a stronger tier above Expert
  // (docs/design/mcts.md §7-8). Keep its rating equal to Expert rather than
  // advertising it as the strongest opponent.
  { id: "mcts", stars: 4, descKey: "wizard.aiMctsDesc", badge: "PUCT · Experimental" },
];

export function AiDifficultyStepPage({
  aiDifficulty,
  onChangeAiDifficulty,
}: {
  aiDifficulty: AiDifficulty;
  onChangeAiDifficulty: (d: AiDifficulty) => void;
}) {
  const { t } = useTranslation();

  return (
    <section className="wizard-panel" aria-label={t("wizard.aiTitle")}>
      <div className="wizard-panel-head">
        <h2>{t("wizard.aiTitle")}</h2>
        <p>{t("wizard.aiSubtitle")}</p>
      </div>

      <div className="wizard-option-grid wizard-option-grid--five">
        {AI_TIERS.map((tier) => {
          const active = aiDifficulty === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              className={`wizard-choice-card${active ? " active" : ""}`}
              aria-pressed={active}
              onClick={() => onChangeAiDifficulty(tier.id)}
            >
              <span className="wizard-choice-icon">
                {tier.id === "mcts" ? (
                  <SparklesIcon size={19} />
                ) : tier.id === "expert" ? (
                  <SwordsIcon size={19} />
                ) : (
                  <CpuIcon size={19} />
                )}
              </span>
              <strong>{tier.id === "mcts" ? "MCTS" : titleCase(tier.id)}</strong>
              <span className="wizard-stars" aria-label={`${tier.stars} / 5`}>
                {"★".repeat(tier.stars)}{"☆".repeat(5 - tier.stars)}
              </span>
              <p>{t(tier.descKey)}</p>
              <div className="wizard-choice-meta">
                <span className="wizard-choice-tag">{tier.badge}</span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
