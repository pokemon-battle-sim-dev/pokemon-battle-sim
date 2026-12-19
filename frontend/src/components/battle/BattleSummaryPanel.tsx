import { useMemo } from "react";
import type { BattleEvent, TeamMemberInfo } from "../../types";
import { computeBattleSummary, type PokemonBattleStats } from "../../utils/battleStats";
import { titleCase } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";

function TeamStatsList({
  title,
  stats,
  mvpKey,
}: {
  title: string;
  stats: PokemonBattleStats[];
  mvpKey: string | null;
}) {
  return (
    <div className="summary-team-block">
      <h3>{title}</h3>
      <div className="summary-mon-list">
        {stats.map((s) => (
          <div key={s.key} className={`summary-mon-row${s.fainted ? " fainted" : ""}`}>
            <img src={getPokemonImage(s.species, "thumb")} alt={s.name} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: "0.9rem" }}>
                {titleCase(s.name)}
                {mvpKey === s.key && <span className="summary-mvp-badge">MVP</span>}
              </div>
              <div className="summary-stat-chips">
                <span>输出 <b>{s.damageDealt}</b></span>
                <span>承伤 <b>{s.damageTaken}</b></span>
                <span>
                  最高 <b>{s.maxHit}</b>
                  {s.maxHitMove ? ` (${titleCase(s.maxHitMove)})` : ""}
                </span>
                <span>击倒 <b>{s.kos}</b></span>
              </div>
            </div>
            <div style={{ textAlign: "right", fontSize: "0.78rem", fontVariantNumeric: "tabular-nums" }}>
              <b>{s.currentHp}</b> / {s.maxHp}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BattleSummaryPanel({
  winner,
  turnCount,
  events,
  playerTeam,
  opponentTeam,
  onPlayAgain,
  onReturn,
}: {
  winner: string;
  turnCount: number;
  events: BattleEvent[];
  playerTeam: TeamMemberInfo[];
  opponentTeam: TeamMemberInfo[];
  onPlayAgain?: () => void;
  onReturn: () => void;
}) {
  const summary = useMemo(
    () => computeBattleSummary(events, playerTeam, opponentTeam),
    [events, playerTeam, opponentTeam]
  );

  const heading =
    winner === "player"
      ? "🏆 Victory — Battle Summary"
      : winner === "opponent"
        ? "Defeat — Battle Summary"
        : "Draw — Battle Summary";

  return (
    <section className="battle-summary-card" aria-label="Battle Summary">
      <div className="summary-hero">
        <div>
          <h2>{heading}</h2>
          <div className="muted" style={{ fontSize: "0.82rem" }}>
            {turnCount || summary.totalTurns} turns · {events.length} recorded events
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {onPlayAgain && (
            <button type="button" className="nav-btn nav-btn-primary" onClick={onPlayAgain}>
              Play Again
            </button>
          )}
          <button type="button" className="nav-btn nav-btn-secondary" onClick={onReturn}>
            Return to Team Builder
          </button>
        </div>
      </div>

      <div className="summary-teams">
        <TeamStatsList title="Your Team" stats={summary.player} mvpKey={summary.mvpKey} />
        <TeamStatsList title="Opponent Team" stats={summary.opponent} mvpKey={summary.mvpKey} />
      </div>
    </section>
  );
}
