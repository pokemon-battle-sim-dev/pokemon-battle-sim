import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BattleStateResponse } from "../../types";
import type {
  CoachAction,
  MoveWinRateEvaluation,
  SwitchWinRateEvaluation,
} from "../../battle/engine/mcts";
import { titleCase } from "../../utils/format";
import { MoveSelector } from "./MoveSelector";
import { SwitchSelector } from "./SwitchSelector";
import { ArrowLeftIcon, ArrowUpRightIcon, BagIcon, LogOutIcon, SwapIcon, SwordsIcon } from "../Icons";

type View = "main" | "move" | "bag" | "pokemon";

export function ActionSelector({
  state,
  busy,
  typeChart,
  coachEvals,
  coachSwitchEvals,
  bestAction = null,
  bestMoveIndex,
  bestSwitchIndex = null,
  onMove,
  onSwitch,
  canSwitch = true,
}: {
  state: BattleStateResponse;
  busy: boolean;
  typeChart?: Record<string, Record<string, number>>;
  coachEvals?: MoveWinRateEvaluation[];
  coachSwitchEvals?: SwitchWinRateEvaluation[];
  bestAction?: CoachAction | null;
  bestMoveIndex?: number;
  bestSwitchIndex?: number | null;
  onMove: (index: number) => void;
  onSwitch: (index: number) => void;
  canSwitch?: boolean;
}) {
  const { t } = useTranslation();
  const [view, setView] = useState<View>("main");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setView("main");
    setNotice(null);
  }, [state.turn_count, state.needs_switch]);

  if (view === "move") {
    return (
      <MoveSelector
        moves={state.player_active.moves}
        opponentTypes={state.opponent_active.types}
        opponentAbility={state.opponent_active.ability}
        typeChart={typeChart}
        coachEvals={coachEvals}
        bestAction={bestAction}
        bestMoveIndex={bestMoveIndex}
        busy={busy}
        onBack={() => setView("main")}
        onUse={onMove}
      />
    );
  }

  if (view === "bag") {
    return (
      <div>
        <div className="command-head">
          <div>
            <div className="command-eyebrow">{t("battle.bagLabel")}</div>
            <h2>{t("battle.bag")}</h2>
          </div>
          <button
            type="button"
            className="nav-btn nav-btn-secondary"
            onClick={() => setView("main")}
            style={{ padding: "8px 14px" }}
          >
            <ArrowLeftIcon size={14} />
            <span>{t("common.back")}</span>
          </button>
        </div>
        <div className="muted">{t("battle.bagEmpty")}</div>
      </div>
    );
  }

  if (view === "pokemon") {
    return (
      <SwitchSelector
        team={state.player_team}
        activeIdx={state.player_idx}
        forced={false}
        busy={busy}
        coachSwitchEvals={coachSwitchEvals}
        bestSwitchIndex={bestSwitchIndex}
        onSwitch={onSwitch}
        onBack={() => setView("main")}
      />
    );
  }

  const bestMoveEval = coachEvals?.find((e) => e.moveIndex === bestMoveIndex);
  const bestSwitchEval =
    bestSwitchIndex != null
      ? coachSwitchEvals?.find((e) => e.targetIndex === bestSwitchIndex)
      : undefined;

  const items: {
    key: View;
    icon: JSX.Element;
    label: string;
    desc: string;
    cls: string;
    disabled?: boolean;
    coachTag?: string;
    coachTone?: "best" | "alt";
  }[] = [
    {
      key: "move",
      icon: <SwordsIcon size={18} />,
      label: t("battle.fight"),
      desc: t("battle.fightDesc"),
      cls: "command-fight",
      coachTag: bestMoveEval
        ? `${bestAction?.kind === "move" ? "★ " : ""}${Math.round(bestMoveEval.winRate * 100)}%`
        : undefined,
      coachTone: bestAction?.kind === "move" ? "best" : "alt",
    },
    {
      key: "pokemon",
      icon: <SwapIcon size={18} />,
      label: t("battle.pokemon"),
      desc: bestSwitchEval
        ? `Best: ${titleCase(bestSwitchEval.pokemonName)}`
        : t("battle.pokemonDesc"),
      cls: "command-switch",
      disabled: !canSwitch || state.player_team.length <= 1,
      coachTag: bestSwitchEval
        ? `${bestAction?.kind === "switch" ? "★ " : ""}${Math.round(bestSwitchEval.winRate * 100)}%`
        : undefined,
      coachTone: bestAction?.kind === "switch" ? "best" : "alt",
    },
    { key: "bag", icon: <BagIcon size={18} />, label: t("battle.bagLabel"), desc: t("battle.bagDesc"), cls: "command-bag" },
    { key: "main", icon: <LogOutIcon size={18} />, label: t("battle.run"), desc: t("battle.runDesc"), cls: "command-run" },
  ];

  return (
    <div>
      <div className="command-head">
        <div>
          <div className="command-eyebrow">{t("battle.commandEyebrow")}</div>
          <h2>{t("battle.commandPrompt", { name: titleCase(state.player_active.name) })}</h2>
        </div>
      </div>

      {notice && <div className="error-banner">{notice}</div>}

      <div className="command-grid-pro">
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            disabled={it.disabled}
            className={`command-card ${it.cls}${it.disabled ? " disabled" : ""}`}
            onClick={() => {
              if (it.key === "main") {
                setNotice(t("battle.noRun"));
              } else {
                setNotice(null);
                setView(it.key);
              }
            }}
          >
            <span className="command-icon">{it.icon}</span>
            <span className="command-copy">
              <strong>
                {it.label}
                {it.coachTag && (
                  <span
                    className={`coach-delta-pill ${it.coachTone === "best" ? "pos" : "flat"}`}
                    style={{ marginLeft: 6 }}
                  >
                    {it.coachTag}
                  </span>
                )}
              </strong>
              <small>{it.desc}</small>
            </span>
            <span className="command-arrow">
              <ArrowUpRightIcon size={15} />
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
