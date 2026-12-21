import { getMasteryStages, type MasteryStage } from "./accountArtModel";
import { SparklesIcon } from "../Icons";
import { getPokemonImage } from "../../utils/pokemonAssets";

function stageName(stage: MasteryStage, isZh: boolean, revealed: boolean): string {
  if (!revealed) return isZh ? "它是谁？" : "Who's that?";
  return isZh ? stage.nameZh : stage.nameEn;
}

function stagePill(stage: MasteryStage, isZh: boolean): string {
  const range = `Lv ${stage.minLevel}–${stage.maxLevel}`;
  if (stage.state === "active") {
    return `${range} · ${isZh ? "当前" : "Active"}`;
  }
  if (stage.state === "next") {
    return `${stage.progressPct ?? 0}% · Lv ${stage.minLevel}`;
  }
  return range;
}

function stageAria(stage: MasteryStage, isZh: boolean): string {
  const range = `Lv ${stage.minLevel}–${stage.maxLevel}`;
  if (stage.state === "past") {
    return isZh ? `已解锁，${range}` : `Unlocked, ${range}`;
  }
  if (stage.state === "active") {
    return isZh ? `当前阶段，${range}` : `Current stage, ${range}`;
  }
  if (stage.state === "next") {
    return isZh
      ? `下一阶段，${stage.progressPct ?? 0}%，解锁等级 ${stage.minLevel}`
      : `Next stage, ${stage.progressPct ?? 0}% toward level ${stage.minLevel}`;
  }
  return isZh ? `尚未解锁，${range}` : `Locked, ${range}`;
}

export function MasteryEvolutionCard({
  points,
  isZh,
}: {
  points: number;
  isZh: boolean;
}) {
  const stages = getMasteryStages(points);
  return (
    <section
      className="acct-mastery-card"
      aria-labelledby="acct-mastery-title"
      data-testid="acct-mastery-card"
    >
      <header className="acct-mastery-head">
        <div>
          <h2 id="acct-mastery-title">
            {isZh ? "精通进化线" : "Mastery evolution line"}
          </h2>
          <p>
            {isZh
              ? "鬼斯 → 鬼斯通 → 耿鬼 · 随着训练家等级成长而进化"
              : "Gastly → Haunter → Gengar · evolves as your trainer level grows"}
          </p>
        </div>
        <span className="acct-mastery-points">
          <SparklesIcon size={13} />
          <span>{isZh ? `${points} 积分` : `${points} pts`}</span>
        </span>
      </header>
      <ol className="acct-evolution-track">
        {stages.map((stage) => {
          const revealed = stage.state === "past" || stage.state === "active";
          const name = stageName(stage, isZh, revealed);
          return (
            <li
              key={stage.id}
              className={`acct-evo-stage is-${stage.state}`}
              aria-label={`${name}, ${stageAria(stage, isZh)}`}
              data-state={stage.state}
            >
              <div className="acct-evo-node">
                <img
                  src={getPokemonImage(stage.species, "full")}
                  alt={revealed ? name : ""}
                  draggable={false}
                />
                {!revealed && (
                  <span className="acct-evo-question" aria-hidden="true">
                    ?
                  </span>
                )}
              </div>
              <strong className="acct-evo-name">{name}</strong>
              <span className="acct-evo-pill">{stagePill(stage, isZh)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
