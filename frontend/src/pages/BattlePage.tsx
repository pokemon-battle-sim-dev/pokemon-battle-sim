// Online Battle Arena (FastAPI-backed).
// Renders the exact same <BattleArenaShell /> as LocalBattlePage so online and
// local battles share identical desktop & mobile zero-scroll UI and summary screen.

import { useTranslation } from "react-i18next";
import { useEffect, useRef, useState } from "react";
import { useBattle } from "../hooks/useBattle";
import { useBattleAnimations } from "../hooks/useBattleAnimations";
import { useAccount } from "../store/account";
import { mergeActive } from "../utils/presentation";
import { BattleArenaShell } from "../components/battle/BattleArenaShell";
import { markBattlePlayed } from "../utils/journeys";

export function BattlePage({
  battleId,
  typeChart,
  onExit,
  onProgressChange,
}: {
  battleId: string;
  typeChart?: Record<string, Record<string, number>>;
  onExit: () => void;
  onProgressChange?: (inProgress: boolean) => void;
}) {
  const { t } = useTranslation();
  const {
    state,
    presentation,
    events,
    recent,
    playing,
    loading,
    busy,
    error,
    activeEvent,
    doMove,
    doSwitch,
    setMode,
  } = useBattle(battleId);

  const enemySpriteRef = useRef<HTMLDivElement>(null);
  const playerSpriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);
  const { recordBattle } = useAccount();
  const recordedBattleIds = useRef<Set<string>>(new Set());
  const [newBattleBadge, setNewBattleBadge] = useState(false);
  const inProgress = Boolean(
    state && state.turn_count > 0 && (playing || state.winner == null)
  );

  useEffect(() => {
    setNewBattleBadge(markBattlePlayed());
  }, []);

  useEffect(() => {
    onProgressChange?.(inProgress);
    return () => onProgressChange?.(false);
  }, [inProgress, onProgressChange]);

  useEffect(() => {
    if (!state || !state.winner || playing) return;
    if (recordedBattleIds.current.has(state.battle_id)) return;
    recordedBattleIds.current.add(state.battle_id);
    const winner =
      state.winner === "player" || state.winner === "opponent" || state.winner === "draw"
        ? state.winner
        : "draw";
    void recordBattle({
      mode: "online",
      category: "online",
      endedAt: Date.now(),
      winner,
      turnCount: state.turn_count,
      playerTeamNames: state.player_team.map((m) => m.name),
      opponentTeamNames: state.opponent_team.map((m) => m.name),
      summarySnapshot: {
        events,
        playerTeam: state.player_team,
        opponentTeam: state.opponent_team,
        aiBadge: "Online PvE",
      },
    });
  }, [state, playing, events, recordBattle]);

  const opponentMember =
    presentation && state
      ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
      : state?.opponent_active;
  const playerMember =
    presentation && state
      ? mergeActive(state.player_active, state.player_team, presentation.player)
      : state?.player_active;

  useBattleAnimations(
    activeEvent,
    { enemy: enemySpriteRef, player: playerSpriteRef },
    {
      player: playerMember?.moves ?? [],
      opponent: opponentMember?.moves ?? [],
    }
  );

  const prevShakeSeq = useRef<number | null>(null);
  useEffect(() => {
    const ev = activeEvent;
    if (!ev || (ev.type !== "damage" && ev.type !== "move_hit")) return;
    if (prevShakeSeq.current === ev.sequence) return;
    prevShakeSeq.current = ev.sequence;
    const el = arenaRef.current;
    if (!el) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    el.animate(
      [
        { transform: "translate(0, 0)" },
        { transform: "translate(-4px, 2px)", offset: 0.2 },
        { transform: "translate(4px, -2px)", offset: 0.4 },
        { transform: "translate(-3px, -2px)", offset: 0.6 },
        { transform: "translate(3px, 2px)", offset: 0.8 },
        { transform: "translate(0, 0)" },
      ],
      { duration: 380, easing: "ease" }
    );
  }, [activeEvent]);

  if (loading && !state) {
    return (
      <div className="app">
        <div className="loading">{t("battle.entering")}</div>
      </div>
    );
  }

  if (!state || !playerMember || !opponentMember) {
    return (
      <div className="app">
        <div className="error-banner">
          {t("battle.loadFailed", { error: error ? `: ${error}` : "" })}
        </div>
      </div>
    );
  }

  const finished = !playing && state.winner != null;
  const needsSwitch = !playing && state.needs_switch && !finished;

  return (
    <BattleArenaShell
      id="battle"
      isLocal={false}
      mode={state.mode}
      onModeChange={setMode}
      onExit={onExit}
      state={state}
      playerMember={playerMember}
      opponentMember={opponentMember}
      events={events}
      recent={recent}
      playing={playing}
      busy={busy}
      finished={finished}
      needsSwitch={needsSwitch}
      error={error}
      typeChart={typeChart}
      activeEvent={activeEvent}
      enemySpriteRef={enemySpriteRef}
      playerSpriteRef={playerSpriteRef}
      arenaRef={arenaRef}
      onMove={doMove}
      onSwitch={doSwitch}
      newBattleBadge={newBattleBadge}
    />
  );
}
