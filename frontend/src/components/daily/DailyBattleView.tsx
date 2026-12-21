// Daily Challenge battle screen.
//
// Reuses the same local deterministic engine, playback controller, WAAPI
// animation runtime and BattleArenaShell as LocalBattlePage, but:
//   - engine seed = info.battleSeed, AI difficulty = today's tier.ai;
//   - the MCTS opponent picker is never installed (normal/hard heuristic AI);
//   - every terminal state (win, loss, 500-turn timeout) is settled through
//     applyAttemptResult() and shown in the full BattleSummaryPanel settlement,
//     with DailySettlementCard providing the daily reward block.

import { useEffect, useMemo, useRef, useState } from "react";
import { createBattleEngine } from "../../battle/engine/battleEngine";
import type { BattleSnapshot } from "../../battle/runtime/contracts";
import type { BattleEvent, BattleStateResponse } from "../../types";
import { createLocalStore } from "../../data/localStore";
import { useAccount } from "../../store/account";
import { useTeamBuilder } from "../../store/teamBuilder";
import { useBattlePlayback } from "../../hooks/useBattlePlayback";
import { useBattleAnimations } from "../../hooks/useBattleAnimations";
import { initialPresentation, mergeActive } from "../../utils/presentation";
import { BattleArenaShell } from "../battle/BattleArenaShell";
import { BattleSummaryPanel } from "../battle/BattleSummaryPanel";
import {
  applyAttemptResult,
  loadDailyState,
  saveDailyState,
  type DailyBoss,
  type DailyChallengeState,
  type DailyInfo,
  type DailyWinReward,
} from "../../utils/dailyChallenge";
import { DAILY_MAX_TURNS } from "../../utils/dailyChallengeConstants";
import { getDailyCopy } from "../../utils/dailyCopy";
import {
  buildDailyStateResponse,
  createDailySnapshot,
} from "../../utils/dailyBattle";
import { DailySettlementCard } from "./DailySettlementCard";
import { tierShortLabel } from "./dailyUi";
import { useTranslation } from "react-i18next";

interface Settlement {
  state: DailyChallengeState;
  reward: DailyWinReward | null;
  won: boolean;
  timedOut: boolean;
  turns: number;
}

/**
 * Full post-battle settlement shown over the Daily Challenge arena. It mirrors
 * the regular battle summary (hero, recap, KPIs, team stats, filterable log)
 * and slots the daily reward/share block in between the hero and the recap.
 */
export function DailyBattleSettlement({
  info,
  settlement,
  events,
  state,
  aiLabel,
  returnLabel,
  ariaLabel,
  onRetry,
  onBackToHub,
  onHome,
}: {
  info: DailyInfo;
  settlement: Settlement;
  events: BattleEvent[];
  state: BattleStateResponse;
  aiLabel: string;
  returnLabel: string;
  ariaLabel: string;
  onRetry: () => void;
  onBackToHub: () => void;
  onHome: () => void;
}) {
  return (
    <div
      className="daily-settlement-overlay fixed inset-0 z-[110] overflow-y-auto bg-black/70 px-3 py-6 backdrop-blur-sm sm:px-6 sm:py-10"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
    >
      <div className="mx-auto w-full max-w-6xl">
        <BattleSummaryPanel
          winner={settlement.won ? "player" : "opponent"}
          turnCount={settlement.turns}
          events={events}
          playerTeam={state.player_team}
          opponentTeam={state.opponent_team}
          aiBadge={aiLabel}
          isLocal
          onPlayAgain={onRetry}
          onReturn={onBackToHub}
          returnLabel={returnLabel}
          showRewards={false}
          beforeRecap={
            <DailySettlementCard
              info={info}
              reward={settlement.reward}
              state={settlement.state}
              turns={settlement.turns}
              won={settlement.won}
              timedOut={settlement.timedOut}
              onHome={onHome}
            />
          }
        />
      </div>
    </div>
  );
}

export function DailyBattleView({
  info,
  boss,
  onExit,
  onRetry,
  onBackToHub,
  onHome,
  onProgressChange,
  onSettled,
}: {
  info: DailyInfo;
  boss: DailyBoss;
  onExit: () => void;
  onRetry: () => void;
  onBackToHub: () => void;
  onHome: () => void;
  onProgressChange?: (inProgress: boolean) => void;
  onSettled?: (state: DailyChallengeState) => void;
}) {
  const { i18n } = useTranslation();
  const { team } = useTeamBuilder();
  const { recordBattle } = useAccount();

  // One engine per mounted attempt. Re-mounting (key=attempt in the parent)
  // gives retries the same seed + same initial snapshot, hence the same fight.
  const engine = useMemo(
    () => createBattleEngine(info.battleSeed, info.tier.ai),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const store = useMemo(() => createLocalStore(), []);
  const [mode, setMode] = useState<"fast" | "normal">("normal");
  const [busy, setBusy] = useState(false);
  const [settlement, setSettlement] = useState<Settlement | null>(null);
  const settledBattleIds = useRef<Set<string>>(new Set());

  const [snapshot, setSnapshot] = useState<BattleSnapshot>(() => {
    const snap = createDailySnapshot(info, team, boss, "normal");
    engine.load(snap);
    return snap;
  });

  const {
    recent,
    playing,
    activeEvent,
    presentation,
    beginTurn,
    flush,
    reset: resetPlayback,
    syncPresentation,
  } = useBattlePlayback();

  const enemySpriteRef = useRef<HTMLDivElement>(null);
  const playerSpriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);

  const state = useMemo(() => buildDailyStateResponse(snapshot, mode), [snapshot, mode]);

  useEffect(() => {
    syncPresentation(initialPresentation(state));
  }, [state, syncPresentation]);

  const opponentMember = presentation
    ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
    : state.opponent_active;
  const playerMember = presentation
    ? mergeActive(state.player_active, state.player_team, presentation.player)
    : state.player_active;

  useBattleAnimations(
    activeEvent,
    { enemy: enemySpriteRef, player: playerSpriteRef },
    {
      player: playerMember.moves,
      opponent: opponentMember.moves,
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

  const turnLimitReached = snapshot.turn_count >= DAILY_MAX_TURNS && snapshot.winner == null;
  const terminal = !playing && (snapshot.winner != null || turnLimitReached);

  // Settle once per battle as soon as all queued events finished playing.
  useEffect(() => {
    if (!terminal) return;
    if (settledBattleIds.current.has(snapshot.battle_id)) return;
    settledBattleIds.current.add(snapshot.battle_id);

    const won = snapshot.winner === "player";
    const timedOut = snapshot.winner == null && snapshot.turn_count >= DAILY_MAX_TURNS;
    const endedAt = Date.now();
    const teamNames = snapshot.player_team.map((entry) => entry.pokemon.nickname || entry.pokemon.name);
    const bossSpecies = snapshot.opponent_team.map((entry) => entry.pokemon.name);

    const result = applyAttemptResult(loadDailyState(), {
      dayKey: info.dayKey,
      tierId: info.tier.id,
      won,
      turns: snapshot.turn_count,
      teamNames,
      bossSpecies,
      now: endedAt,
    });
    saveDailyState(result.state);
    setSettlement({
      state: result.state,
      reward: result.reward,
      won,
      timedOut,
      turns: snapshot.turn_count,
    });
    onSettled?.(result.state);

    // Preserve the same local battle history / account history as the regular
    // local arena. A timeout has no engine winner, so there is nothing to store.
    if (snapshot.winner) {
      void store.saveResult({
        endedAt,
        winner: snapshot.winner,
        turnCount: snapshot.turn_count,
        snapshot,
      });
      void recordBattle({
        mode: "local",
        endedAt,
        winner: snapshot.winner,
        turnCount: snapshot.turn_count,
        aiDifficulty: info.tier.ai,
        playerTeamNames: snapshot.player_team.map((entry) => entry.pokemon.name),
        opponentTeamNames: bossSpecies,
        summarySnapshot: {
          events: snapshot.events,
          playerTeam: state.player_team,
          opponentTeam: state.opponent_team,
          aiBadge: `Daily · ${info.tier.id}`,
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terminal, snapshot.battle_id, playing]);

  const act = (moveIndex: number) => {
    if (busy || playing || snapshot.winner || turnLimitReached) return;
    if (snapshot.status === "waiting_for_switch") return;
    const prevCount = snapshot.events.length;
    const base = initialPresentation(state);
    const allEvents: BattleEvent[] = engine.execute({ kind: "move", moveIndex });
    const turnEvents = allEvents.slice(prevCount);
    const nextSnap = engine.snapshot();
    setSnapshot(nextSnap);

    if (mode === "normal" && turnEvents.length > 0) {
      setBusy(true);
      beginTurn(turnEvents, "normal", base, () => setBusy(false));
    } else if (turnEvents.length > 0) {
      beginTurn(turnEvents, "fast", base);
    }
  };

  const switchTo = (targetIndex: number) => {
    if (busy || playing || snapshot.winner || turnLimitReached) return;
    const prevCount = snapshot.events.length;
    const base = initialPresentation(state);
    const allEvents: BattleEvent[] = engine.execute({ kind: "switch", targetIndex });
    const turnEvents = allEvents.slice(prevCount);
    if (turnEvents.length === 0) return;
    const nextSnap = engine.snapshot();
    setSnapshot(nextSnap);

    if (mode === "normal") {
      setBusy(true);
      beginTurn(turnEvents, "normal", base, () => setBusy(false));
    } else {
      beginTurn(turnEvents, "fast", base);
    }
  };

  const restartMatch = () => {
    resetPlayback();
    setBusy(false);
    // The parent remounts this view with a fresh key, so a new snapshot + the
    // same battleSeed are used. Unmounting also stops any pending playback.
    onRetry();
  };

  const handleModeChange = (nextMode: "fast" | "normal") => {
    if (nextMode === "fast" && playing) {
      flush();
      setBusy(false);
    }
    setMode(nextMode);
  };

  const finished = terminal;
  const inProgress = !finished && snapshot.turn_count > 0;
  useEffect(() => {
    onProgressChange?.(inProgress);
    return () => onProgressChange?.(false);
  }, [inProgress, onProgressChange]);

  const needsSwitch = !playing && state.needs_switch && !finished;
  const aiLabel = `${tierShortLabel(info.tier, i18n.language)} · ${info.tier.id}`;
  const copy = getDailyCopy(i18n.language);

  return (
    <div className="daily-battle-view relative">
      <BattleArenaShell
        id="local-battle"
        isLocal
        mode={mode}
        onModeChange={handleModeChange}
        onExit={onExit}
        onReset={restartMatch}
        state={state}
        playerMember={playerMember}
        opponentMember={opponentMember}
        events={snapshot.events}
        recent={recent}
        playing={playing}
        busy={busy}
        finished={finished}
        needsSwitch={needsSwitch}
        typeChart={undefined}
        aiBadge={aiLabel}
        activeEvent={activeEvent}
        enemySpriteRef={enemySpriteRef}
        playerSpriteRef={playerSpriteRef}
        arenaRef={arenaRef}
        onMove={act}
        onSwitch={switchTo}
        onPlayAgain={restartMatch}
      />

      {settlement && (
        <DailyBattleSettlement
          info={info}
          settlement={settlement}
          events={snapshot.events}
          state={state}
          aiLabel={aiLabel}
          returnLabel={copy.settlement.backToHub}
          ariaLabel={i18n.language.toLowerCase().startsWith("zh") ? "每日挑战结算" : "Daily Challenge result"}
          onRetry={restartMatch}
          onBackToHub={onBackToHub}
          onHome={onHome}
        />
      )}
    </div>
  );
}
