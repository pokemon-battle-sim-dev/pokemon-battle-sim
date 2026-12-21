// Unified Battle Arena Shell shared identically by Online (`BattlePage`) and
// Local (`LocalBattlePage`) modes.
//
// Guarantees:
//   - Single-screen zero-scroll viewport (`100dvh`) during active battle on BOTH
//     Desktop (>= 960px) and Mobile (< 960px).
//   - Dedicated 2x2 CSS Grid battlefield (`opp-hud | opp-mon` / `ply-mon | ply-hud`)
//     so HUD cards and Pok茅mon sprites can mathematically never overlap.
//   - Full Battle Log opens in an in-page drawer (`Log (N)`) instead of pushing
//     content below the fold.
//   - Only the post-battle Summary screen (`.arena-shell--summary`) scrolls,
//     showing complete per-Pok茅mon damage/hit/KO stats and all battle records.

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { BattleEvent, BattleStateResponse, TeamMemberInfo } from "../../types";
import type {
  CoachAction,
  MoveWinRateEvaluation,
  SwitchWinRateEvaluation,
} from "../../battle/engine/mcts";
import { eventText, titleCase } from "../../utils/format";
import { BattleEnvironment } from "./BattleEnvironment";
import { PokemonSprite } from "./PokemonSprite";
import { PokemonBattleCard } from "./PokemonBattleCard";
import { ActionSelector } from "./ActionSelector";
import { SwitchSelector } from "./SwitchSelector";
import { RecentBattle } from "./RecentBattle";
import { BattleSummaryPanel } from "./BattleSummaryPanel";
import {
  BookIcon,
  ClockIcon,
  CloseIcon,
  LogOutIcon,
  RefreshIcon,
  ZapIcon,
} from "../Icons";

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

export interface BattleArenaShellProps {
  id: "battle" | "local-battle";
  isLocal: boolean;
  mode: "fast" | "normal";
  onModeChange: (m: "fast" | "normal") => void;
  onExit: () => void;
  onReset?: () => void;
  state: BattleStateResponse;
  playerMember: TeamMemberInfo;
  opponentMember: TeamMemberInfo;
  events: BattleEvent[];
  recent: BattleEvent[];
  playing: boolean;
  busy: boolean;
  finished: boolean;
  needsSwitch: boolean;
  error?: string | null;
  typeChart?: Record<string, Record<string, number>>;
  coachEvals?: MoveWinRateEvaluation[];
  coachSwitchEvals?: SwitchWinRateEvaluation[];
  bestAction?: CoachAction | null;
  bestMoveIndex?: number;
  bestSwitchIndex?: number | null;
  coachWinPct?: number | null;
  aiBadge?: string | null;
  toolbarExtras?: ReactNode;
  activeEvent?: BattleEvent | null;
  enemySpriteRef: RefObject<HTMLDivElement>;
  playerSpriteRef: RefObject<HTMLDivElement>;
  arenaRef: RefObject<HTMLElement>;
  onMove: (idx: number) => void;
  onSwitch: (idx: number) => void;
  onPlayAgain?: () => void;
  newBattleBadge?: boolean;
  returnLabel?: string;
  showRewards?: boolean;
  /** Short tag on the opponent HUD card; defaults to "NPC". */
  opponentTag?: string;
}

export function BattleArenaShell({
  id,
  isLocal,
  mode,
  onModeChange,
  onExit,
  onReset,
  state,
  playerMember,
  opponentMember,
  events,
  recent,
  playing,
  busy,
  finished,
  needsSwitch,
  error,
  typeChart,
  coachEvals,
  coachSwitchEvals,
  bestAction = null,
  bestMoveIndex,
  bestSwitchIndex = null,
  coachWinPct = null,
  aiBadge = null,
  toolbarExtras,
  activeEvent,
  enemySpriteRef,
  playerSpriteRef,
  arenaRef,
  onMove,
  onSwitch,
  onPlayAgain,
  newBattleBadge = false,
  returnLabel,
  showRewards = true,
  opponentTag,
}: BattleArenaShellProps) {
  const { t } = useTranslation();
  const [logOpen, setLogOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (logOpen && !dlg.open) {
      dlg.showModal();
    } else if (!logOpen && dlg.open) {
      dlg.close();
    }
  }, [logOpen]);

  const weatherObj = state.environment?.weather as { name?: string } | undefined;
  const weatherCls = weatherObj?.name ? ` weather-${weatherObj.name}` : "";
  const showCallout =
    activeEvent &&
    (activeEvent.type === "damage" ||
      activeEvent.type === "status_damage" ||
      activeEvent.type === "heal") &&
    activeEvent.amount != null &&
    activeEvent.amount > 0;
  const calloutSide = activeEvent?.target === "player" ? "player" : "enemy";

  const latestEvent = recent[recent.length - 1] ?? events[events.length - 1] ?? null;

  const logGroups = useMemo(() => {
    const out: { turn: number; lines: BattleEvent[] }[] = [];
    for (const e of events) {
      const last = out[out.length - 1];
      if (last && last.turn === e.turn) last.lines.push(e);
      else out.push({ turn: e.turn, lines: [e] });
    }
    return out;
  }, [events]);

  if (finished && state.winner) {
    return (
      <main id={id} className="arena-shell arena-shell--summary">
        <div className="arena-strip arena-strip--summary">
          <div className="arena-strip-left">
            <span className="arena-mode-chip">
              {isLocal ? "LOCAL" : "ONLINE"}
            </span>
            {aiBadge && <span className="ai-tier-badge">{aiBadge}</span>}
            <span className="arena-turn-chip">
              {t("battle.turnBadge")} <b>{state.turn_count}</b>
            </span>
          </div>
          <div className="arena-strip-actions">
            {onReset && (
              <button type="button" className="arena-icon-btn" onClick={onReset} title={t("battle.reset")}>
                <RefreshIcon size={14} />
                <span className="hide-mobile">{t("battle.reset")}</span>
              </button>
            )}
            <button type="button" className="arena-icon-btn arena-icon-btn--exit" onClick={onExit}>
              <LogOutIcon size={14} />
              <span>{t("battle.exit")}</span>
            </button>
          </div>
        </div>

        <BattleSummaryPanel
          winner={state.winner}
          turnCount={state.turn_count}
          events={events}
          playerTeam={state.player_team}
          opponentTeam={state.opponent_team}
          aiBadge={aiBadge}
          isLocal={isLocal}
          onPlayAgain={onPlayAgain}
          onReturn={onExit}
          newBattleBadge={newBattleBadge}
          returnLabel={returnLabel}
          showRewards={showRewards}
        />
      </main>
    );
  }

  return (
    <main id={id} className="arena-shell">
      {/* Match card: toolbar and battlefield share one rounded chrome. */}
      <div className="arena-main">
        {/* Row 1: Compact Match Toolbar */}
        <header className="arena-strip">
          <div className="arena-strip-left">
            <span className={`arena-mode-chip${isLocal ? " local" : " online"}`}>
              <i aria-hidden="true" />
              <span>{isLocal ? "LOCAL" : "ONLINE"}</span>
            </span>
            {aiBadge && <span className="ai-tier-badge">{aiBadge}</span>}
            <div className="arena-env-slot">
              <BattleEnvironment environment={state.environment} />
            </div>
          </div>

          <div className="arena-strip-actions">
            {toolbarExtras}

            <div className="arena-speed-toggle" role="group" aria-label="Battle speed">
              <button
                type="button"
                className={mode === "fast" ? "active" : ""}
                onClick={() => onModeChange("fast")}
                title={t("battle.fast")}
              >
                <ZapIcon size={13} />
                <span className="hide-mobile">{t("battle.fast")}</span>
              </button>
              <button
                type="button"
                className={mode === "normal" ? "active" : ""}
                onClick={() => onModeChange("normal")}
                title={t("battle.normal")}
              >
                <ClockIcon size={13} />
                <span className="hide-mobile">{t("battle.normal")}</span>
              </button>
            </div>

            <button
              type="button"
              className="arena-icon-btn"
              onClick={() => setLogOpen(true)}
              title={t("battle.logToggle", { count: events.length })}
            >
              <BookIcon size={13} />
              <span>{events.length}</span>
            </button>

            {onReset && (
              <button
                type="button"
                className="arena-icon-btn"
                onClick={onReset}
                aria-label={t("battle.reset")}
                title={t("battle.reset")}
              >
                <RefreshIcon size={13} />
              </button>
            )}

            <button
              type="button"
              className="arena-icon-btn arena-icon-btn--exit"
              onClick={onExit}
              aria-label={t("battle.exit")}
              title={t("battle.exit")}
            >
              <LogOutIcon size={13} />
              <span className="hide-mobile">{t("battle.exit")}</span>
            </button>

            <span className="arena-turn-chip" aria-label="Current turn">
              <small>T</small>
              <b>{state.turn_count}</b>
            </span>
          </div>
        </header>

        {error && <div className="arena-error-strip">{error}</div>}

        {coachWinPct !== null && (
          <div className="coach-winrate-bar arena-coach-strip" role="status" aria-live="polite">
            <span className="coach-side player">YOU {coachWinPct}%</span>
            <div className="coach-track">
              <div className="coach-fill" style={{ width: `${coachWinPct}%` }} />
            </div>
            {bestAction && (
              <span
                className={`coach-call-pill${bestAction.kind === "switch" ? " switch" : ""}`}
              >
                {bestAction.kind === "switch"
                  ? `Best: Switch 鈫?${titleCase(bestAction.label)} (${Math.round(bestAction.winRate * 100)}%)`
                  : `Best: ${titleCase(bestAction.label)} (${Math.round(bestAction.winRate * 100)}%)`}
              </span>
            )}
            <span className="coach-side opp">FOE {100 - coachWinPct}%</span>
          </div>
        )}

        {/* Row 2: Mathematically Overlap-Free 2x2 Battlefield Stage */}
        <section ref={arenaRef} className={`battlefield-stage${weatherCls}`} aria-label="Battlefield">
          <div className="bf-backdrop" aria-hidden="true">
            <div className="bf-glow bf-glow-opp" />
            <div className="bf-glow bf-glow-ply" />
            <div className="bf-horizon" />
            <div className="bf-ring bf-ring-inner" />
            <div className="bf-ring bf-ring-outer" />
            <span className="bf-vs">VS</span>
          </div>

          <div className="battlefield-grid">
            <div className="bf-cell bf-opp-hud">
              <PokemonBattleCard
                member={opponentMember}
                side="opponent"
                team={state.opponent_team}
                activeName={opponentMember.name}
                opponentTag={opponentTag}
              />
            </div>

            <div className="bf-cell bf-opp-mon">
              <div className="bf-platform bf-platform-opp" aria-hidden="true" />
              <PokemonSprite member={opponentMember} side="opponent" spriteRef={enemySpriteRef} />
              {showCallout && activeEvent && calloutSide === "enemy" && (
                <div
                  key={activeEvent.sequence}
                  className={`bf-callout ${activeEvent.type === "heal" ? "heal" : "damage"}`}
                >
                  {activeEvent.type === "heal" ? `+${activeEvent.amount}` : `-${activeEvent.amount}`}
                </div>
              )}
            </div>

            <div className="bf-cell bf-ply-mon">
              <div className="bf-platform bf-platform-ply" aria-hidden="true" />
              <PokemonSprite member={playerMember} side="player" spriteRef={playerSpriteRef} />
              {showCallout && activeEvent && calloutSide === "player" && (
                <div
                  key={activeEvent.sequence}
                  className={`bf-callout ${activeEvent.type === "heal" ? "heal" : "damage"}`}
                >
                  {activeEvent.type === "heal" ? `+${activeEvent.amount}` : `-${activeEvent.amount}`}
                </div>
              )}
            </div>

            <div className="bf-cell bf-ply-hud">
              <PokemonBattleCard
                member={playerMember}
                side="player"
                team={state.player_team}
                activeName={playerMember.name}
                opponentTag={opponentTag}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Row 3: Zero-Scroll Command Dock + Activity Feed (desktop) / Ticker (mobile) */}
      <section className="arena-dock" aria-label="Battle controls">
        <button
          type="button"
          className="mobile-ticker"
          onClick={() => setLogOpen(true)}
        >
          <span className={`feed-pulse${playing ? " live" : ""}`} aria-hidden="true" />
          <span className="mobile-ticker-text">
            {latestEvent
              ? eventText(latestEvent)
              : needsSwitch
                ? t("battle.selectSub")
                : t("battle.commandPrompt", { name: titleCase(playerMember.name) })}
          </span>
          <span className="mobile-ticker-badge">Log {events.length}</span>
        </button>

        <div className="arena-command-box">
          {needsSwitch ? (
            <SwitchSelector
              team={state.player_team}
              activeIdx={state.player_idx}
              forced
              busy={busy}
              coachSwitchEvals={coachSwitchEvals}
              bestSwitchIndex={bestSwitchIndex}
              onSwitch={onSwitch}
            />
          ) : (
            <ActionSelector
              state={state}
              busy={busy}
              typeChart={typeChart}
              coachEvals={coachEvals}
              coachSwitchEvals={coachSwitchEvals}
              bestAction={bestAction}
              bestMoveIndex={bestMoveIndex}
              bestSwitchIndex={bestSwitchIndex}
              canSwitch={state.available_actions.switch}
              onMove={onMove}
              onSwitch={onSwitch}
            />
          )}
        </div>

        <aside className="arena-feed-box">
          <RecentBattle recent={recent} turn={state.turn_count} playing={playing} />
        </aside>
      </section>

      {/* Slide-over full battle log dialog (never pushes page height) */}
      <dialog
        ref={dialogRef}
        className="arena-log-dialog"
        aria-label={t("battle.logToggle", { count: events.length })}
        onClose={() => setLogOpen(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setLogOpen(false);
        }}
      >
        <div className="arena-log-sheet">
          <div className="arena-log-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <BookIcon size={16} />
              <strong>{t("battle.logToggle", { count: events.length })}</strong>
            </div>
            <button
              type="button"
              className="arena-icon-btn"
              onClick={() => setLogOpen(false)}
              aria-label="Close battle log"
            >
              <CloseIcon size={16} />
            </button>
          </div>
          <div className="arena-log-body">
            {!events.length && <div className="muted">{t("battle.logEmpty")}</div>}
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
      </dialog>
    </main>
  );
}
