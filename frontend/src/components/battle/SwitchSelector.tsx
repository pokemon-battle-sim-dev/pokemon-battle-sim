// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import type { TeamMemberInfo } from "../../types";
import { titleCase } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { StatusChips } from "../StatusChips";
import { HealthBar } from "./HealthBar";

export function SwitchSelector({
  team,
  activeIdx,
  forced,
  onSwitch,
  onBack,
  busy,
}: {
  team: TeamMemberInfo[];
  activeIdx: number;
  forced: boolean;
  onSwitch: (index: number) => void;
  onBack?: () => void;
  busy: boolean;
}) {
  return (
    <div className="card">
      <h4>{forced ? "🔄 选择替补宝可梦" : "替换宝可梦"}</h4>
      {forced && (
        <div className="error-banner">你的宝可梦倒下了！请选择一只存活的宝可梦替换上场。</div>
      )}
      {!forced && (
        <div className="muted">选择一只存活的队友替换上场（会消耗本回合行动）。</div>
      )}
      {team.map((member, idx) => {
        const fainted = member.fainted;
        const active = idx === activeIdx;
        const selectable = !fainted && !active;
        return (
          <div key={member.id ?? idx} className="pokemon-card">
            <img
              className="thumb"
              src={getPokemonImage(member.name, "full")}
              alt={member.name}
              onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")}
            />
            <div className="info">
              <div style={{ fontWeight: 700 }}>
                {titleCase(member.name)} · Lv.{member.level}{" "}
                {active ? "⚔️ 在场" : fainted ? "💀 濒死" : ""}
              </div>
              <HealthBar current={member.current_hp} max={member.max_hp} />
              <StatusChips
                status={member.status}
                volatileStatuses={member.volatile_statuses}
                substituteHp={member.substitute_hp}
              />
            </div>
            <div className="actions">
              {active ? (
                <span className="muted">当前在场</span>
              ) : fainted ? (
                <span className="muted">无法上场</span>
              ) : (
                <button className="primary" disabled={busy} onClick={() => onSwitch(idx)}>
                  替换上场
                </button>
              )}
            </div>
          </div>
        );
      })}
      {!forced && onBack && (
        <button onClick={onBack}>← 返回</button>
      )}
    </div>
  );
}
