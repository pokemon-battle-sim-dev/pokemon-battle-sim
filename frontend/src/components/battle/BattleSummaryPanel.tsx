// Scrollable post-battle Summary / Results screen shared by Local and Online battles.
// Shows per-Pokémon total damage dealt, damage taken, highest single-hit damage,
// KOs, remaining HP, MVP spotlight, and the full filterable turn-by-turn record log.

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { BattleEvent, TeamMemberInfo } from "../../types";
import { computeBattleSummary, type PokemonBattleStats } from "../../utils/battleStats";
import { eventText, hpColor, titleCase } from "../../utils/format";
import { getPokemonImage } from "../../utils/pokemonAssets";
import { JOURNEYS, readJourneyFacts } from "../../utils/journeys";
import { ArrowRightIcon, BookIcon, CheckIcon, RefreshIcon, TrophyIcon } from "../Icons";

type LogFilter = "all" | "damage" | "status" | "switch";

function matchesFilter(ev: BattleEvent, filter: LogFilter): boolean {
  if (filter === "all") return true;
  if (filter === "damage") return ev.type === "damage" || ev.type === "status_damage" || ev.type === "faint";
  if (filter === "status") return ev.type === "status_apply" || ev.type === "stat_change" || ev.type === "heal";
  if (filter === "switch") return ev.type === "switch_in" || ev.type === "switch_out";
  return true;
}

function eventTone(type: string): string {
  switch (type) {
    case "damage":
    case "status_damage":
    case "faint":
      return "ev-damage";
    case "heal":
      return "ev-heal";
    case "stat_change":
      return "ev-stat";
    case "status_apply":
      return "ev-status";
    case "move_miss":
    case "move_failed":
      return "ev-dim";
    case "weather_change":
    case "field_change":
      return "ev-field";
    case "switch_in":
    case "switch_out":
      return "ev-switch";
    default:
      return "";
  }
}

function TeamStatsList({
  title,
  side,
  stats,
  mvpKey,
  overallMvpKey,
  maxDamage,
}: {
  title: string;
  side: "player" | "opponent";
  stats: PokemonBattleStats[];
  mvpKey: string | null;
  overallMvpKey: string | null;
  maxDamage: number;
}) {
  const { t } = useTranslation();
  return (
    <div className={`summary-team-block summary-team-${side}`}>
      <div className="summary-team-head">
        <h3>{title}</h3>
        <span className="summary-team-meta">
          {stats.filter((s) => !s.fainted).length} / {stats.length} {t("battle.standing", "Alive")}
        </span>
      </div>
      <div className="summary-mon-list">
        {stats.map((s) => {
          const hpPct = Math.max(0, Math.min(100, (s.currentHp / Math.max(1, s.maxHp)) * 100));
          const dmgPct = Math.max(0, Math.min(100, (s.damageDealt / Math.max(1, maxDamage)) * 100));
          const isSideMvp = mvpKey === s.key;
          const isOverallMvp = overallMvpKey === s.key;
          return (
            <article key={s.key} className={`summary-mon-row${s.fainted ? " fainted" : ""}`}>
              <img src={getPokemonImage(s.species, "thumb")} alt={s.name} />
              <div className="summary-mon-body">
                <div className="summary-mon-title">
                  <strong>{titleCase(s.name)}</strong>
                  {isSideMvp && (
                    <span
                      className={`summary-mvp-badge${side === "opponent" ? " opponent" : ""}${isOverallMvp ? " overall" : ""}`}
                    >
                      {side === "opponent" ? "ENEMY MVP" : "YOUR MVP"}
                    </span>
                  )}
                  {s.fainted && <span className="summary-ko-badge">KO</span>}
                </div>
                <div className="summary-mini-bar" aria-hidden="true">
                  <span style={{ width: `${dmgPct}%` }} />
                </div>
                <div className="summary-stat-chips">
                  <span>{t("summary.dealt", "Dealt")} <b>{s.damageDealt}</b></span>
                  <span>{t("summary.taken", "Taken")} <b>{s.damageTaken}</b></span>
                  <span>
                    {t("summary.maxHit", "Max Hit")} <b>{s.maxHit}</b>
                    {s.maxHitMove ? ` (${titleCase(s.maxHitMove)})` : ""}
                  </span>
                  <span>{t("summary.kos", "KOs")} <b>{s.kos}</b></span>
                </div>
              </div>
              <div className="summary-hp-col">
                <span className="tabular">
                  <b>{s.currentHp}</b>/{s.maxHp}
                </span>
                <div className="summary-hp-track">
                  <span
                    style={{
                      width: `${hpPct}%`,
                      background: s.fainted ? "var(--color-muted)" : hpColor(s.currentHp, s.maxHp),
                    }}
                  />
                </div>
              </div>
            </article>
          );
        })}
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
  aiBadge,
  isLocal = false,
  onPlayAgain,
  onReturn,
  newBattleBadge = false,
  showRewards = true,
}: {
  winner: string;
  turnCount: number;
  events: BattleEvent[];
  playerTeam: TeamMemberInfo[];
  opponentTeam: TeamMemberInfo[];
  aiBadge?: string | null;
  isLocal?: boolean;
  onPlayAgain?: () => void;
  onReturn: () => void;
  newBattleBadge?: boolean;
  showRewards?: boolean;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<LogFilter>("all");

  const summary = useMemo(
    () => computeBattleSummary(events, playerTeam, opponentTeam),
    [events, playerTeam, opponentTeam]
  );

  const allStats = [...summary.player, ...summary.opponent];
  const maxDamage = Math.max(1, ...allStats.map((s) => s.damageDealt));
  const totalPlayerDealt = summary.player.reduce((acc, s) => acc + s.damageDealt, 0);
  const totalOppDealt = summary.opponent.reduce((acc, s) => acc + s.damageDealt, 0);
  const playerMvp = summary.playerMvpKey
    ? summary.player.find((s) => s.key === summary.playerMvpKey)
    : null;
  const opponentMvp = summary.opponentMvpKey
    ? summary.opponent.find((s) => s.key === summary.opponentMvpKey)
    : null;

  const filteredEvents = useMemo(
    () => events.filter((ev) => matchesFilter(ev, filter)),
    [events, filter]
  );

  const logGroups = useMemo(() => {
    const out: { turn: number; lines: BattleEvent[] }[] = [];
    for (const e of filteredEvents) {
      const last = out[out.length - 1];
      if (last && last.turn === e.turn) last.lines.push(e);
      else out.push({ turn: e.turn, lines: [e] });
    }
    return out;
  }, [filteredEvents]);

  const rewardProgress = useMemo(() => {
    if (winner !== "player") return null;
    const facts = readJourneyFacts();
    return {
      badge: JOURNEYS.find((journey) => journey.id === "battler") ?? null,
      next: JOURNEYS.find((journey) => !journey.unlocked(facts)) ?? null,
    };
  }, [winner]);

  const outcomeCls = winner === "player" ? "win" : winner === "opponent" ? "lose" : "draw";
  const heading =
    winner === "player"
      ? t("battle.win")
      : winner === "opponent"
        ? t("battle.lose")
        : t("battle.draw");

  return (
    <section className="battle-summary-card" aria-label="Battle Summary">
      <div className={`summary-hero summary-hero-${outcomeCls}`}>
        <div className="summary-hero-left">
          <span className="summary-trophy">
            <TrophyIcon size={24} />
          </span>
          <div>
            <div className="summary-eyebrow">
              {isLocal ? "LOCAL BATTLE" : "ONLINE BATTLE"}
              {aiBadge ? ` · ${aiBadge}` : ""}
            </div>
            <h2>{heading}</h2>
            <p className="summary-subline">
              {turnCount || summary.totalTurns} turns · {events.length} events
              {playerMvp ? ` · Your MVP: ${titleCase(playerMvp.name)} (${playerMvp.damageDealt} dmg)` : ""}
              {opponentMvp ? ` · Enemy MVP: ${titleCase(opponentMvp.name)} (${opponentMvp.damageDealt} dmg)` : ""}
            </p>
          </div>
        </div>
        <div className="summary-hero-actions">
          {onPlayAgain && (
            <button type="button" className="nav-btn nav-btn-primary" onClick={onPlayAgain}>
              <RefreshIcon size={15} />
              <span>{t("battle.playAgain")}</span>
            </button>
          )}
          <button type="button" className="nav-btn nav-btn-secondary" onClick={onReturn}>
            <span>{t("battle.returnToBuilder")}</span>
          </button>
        </div>
      </div>

      {showRewards && rewardProgress?.badge && (
        <section className="summary-rewards" aria-label={t("summary.rewardsTitle")}>
          <div className="summary-reward-card summary-reward-earned">
            <span className="summary-reward-icon" aria-hidden="true">
              <CheckIcon size={16} />
            </span>
            <div>
              <small>{newBattleBadge ? t("summary.unlockedBadge") : t("summary.battleBadge")}</small>
              <strong>{t(`journeys.${rewardProgress.badge.titleKey}`)}</strong>
              <p>{t(`journeys.${rewardProgress.badge.descKey}`)}</p>
            </div>
          </div>
          <div className="summary-reward-card summary-reward-next">
            <div>
              <small>{t("summary.nextGoal")}</small>
              {rewardProgress.next ? (
                <>
                  <strong>{t(`journeys.${rewardProgress.next.titleKey}`)}</strong>
                  <p>{t(`journeys.${rewardProgress.next.descKey}`)}</p>
                </>
              ) : (
                <strong>{t("summary.allBadges")}</strong>
              )}
            </div>
            <button
              type="button"
              className="nav-btn nav-btn-primary summary-reward-cta"
              onClick={onReturn}
            >
              <span>{t("summary.rewardAction")}</span>
              <ArrowRightIcon size={15} />
            </button>
          </div>
        </section>
      )}

      <div className="summary-kpi-row">
        <div className="summary-kpi">
          <small>Your Total Damage</small>
          <strong className="tabular">{totalPlayerDealt}</strong>
        </div>
        <div className="summary-kpi">
          <small>Opponent Total Damage</small>
          <strong className="tabular">{totalOppDealt}</strong>
        </div>
        <div className="summary-kpi">
          <small>Your MVP</small>
          <strong className="summary-kpi-name">
            {playerMvp ? titleCase(playerMvp.name) : "—"}
          </strong>
          {playerMvp && (
            <span className="summary-kpi-sub tabular">
              {playerMvp.damageDealt} dmg · Max {playerMvp.maxHit}
            </span>
          )}
        </div>
        <div className="summary-kpi">
          <small>Enemy MVP</small>
          <strong className="summary-kpi-name summary-kpi-name--opp">
            {opponentMvp ? titleCase(opponentMvp.name) : "—"}
          </strong>
          {opponentMvp && (
            <span className="summary-kpi-sub tabular">
              {opponentMvp.damageDealt} dmg · Max {opponentMvp.maxHit}
            </span>
          )}
        </div>
      </div>

      <div className="summary-teams">
        <TeamStatsList
          title="Your Team"
          side="player"
          stats={summary.player}
          mvpKey={summary.playerMvpKey}
          overallMvpKey={summary.mvpKey}
          maxDamage={maxDamage}
        />
        <TeamStatsList
          title="Opponent Team"
          side="opponent"
          stats={summary.opponent}
          mvpKey={summary.opponentMvpKey}
          overallMvpKey={summary.mvpKey}
          maxDamage={maxDamage}
        />
      </div>

      <div className="summary-log-section">
        <div className="summary-log-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BookIcon size={16} />
            <h3>Full Battle Record ({filteredEvents.length} / {events.length})</h3>
          </div>
          <div className="summary-filter-row" role="tablist" aria-label="Filter battle records">
            {(
              [
                ["all", "All"],
                ["damage", "Damage & KOs"],
                ["status", "Status & Stats"],
                ["switch", "Switches"],
              ] as [LogFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                className={`summary-filter-chip${filter === key ? " active" : ""}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="summary-log-list">
          {!logGroups.length && <div className="muted">No events match this filter.</div>}
          {logGroups.map((g) => (
            <div key={g.turn} className="arena-log-group">
              <div className="log-turn-head">
                {g.turn === 0 ? t("battle.opening") : t("battle.turnLabel", { turn: g.turn })}
              </div>
              {g.lines.map((e) => (
                <div key={e.sequence} className={`log-line ${eventTone(e.type)} log-line-item`}>
                  {eventText(e)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
