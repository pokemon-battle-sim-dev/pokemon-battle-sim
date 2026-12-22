import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertIcon, ArrowLeftIcon, LayersIcon, RefreshIcon } from "../components/Icons";
import { BattleArenaShell } from "../components/battle/BattleArenaShell";
import { LeaveBattleDialog } from "../components/battle/LeaveBattleDialog";
import { useBattle } from "../hooks/useBattle";
import { useBattleAnimations } from "../hooks/useBattleAnimations";
import { useAccount } from "../store/account";
import { mergeActive } from "../utils/presentation";
import { TowerBackdrop, TowerRunBar, PRIMARY_BUTTON, SECONDARY_BUTTON, DANGER_BUTTON, TowerNotice } from "./TowerParts";
import { towerFloorReward } from "./towerModel";
import type { TowerBand, TowerBattleInfo, TowerConfig } from "./types";

export interface TowerBattleStageProps {
  battle: TowerBattleInfo;
  config: TowerConfig;
  band: TowerBand | null;
  typeChart?: Record<string, Record<string, number>>;
  settling: boolean;
  settleErrorKey: string | null;
  resultReady?: boolean;
  onFinished: (winner: string | null) => void;
  onAcknowledgeSummary: () => void;
  onExit: () => void;
  onRequestRetire: () => void;
  onRetrySettle: () => void;
}

/**
 * Runs one tower floor through the shared battle arena against the existing
 * AI battle endpoints. Finishing is reported upward; the server decides what
 * happens to the run and CP.
 */
export function TowerBattleStage({
  battle,
  config,
  band,
  typeChart,
  settling,
  settleErrorKey,
  resultReady = false,
  onFinished,
  onAcknowledgeSummary,
  onExit,
  onRequestRetire,
  onRetrySettle,
}: TowerBattleStageProps) {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
  const { recordBattle } = useAccount();
  const {
    state,
    presentation,
    events,
    recent,
    playing,
    busy,
    error,
    activeEvent,
    refresh,
    doMove,
    doSwitch,
    setMode: submitMode,
  } = useBattle(battle.battle_id);
  const [mode, setMode] = useState<"fast" | "normal">("normal");
  const [exitOpen, setExitOpen] = useState(false);

  const enemySpriteRef = useRef<HTMLDivElement>(null);
  const playerSpriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);

  const playerMember =
    presentation && state
      ? mergeActive(state.player_active, state.player_team, presentation.player)
      : state?.player_active;
  const opponentMember =
    presentation && state
      ? mergeActive(state.opponent_active, state.opponent_team, presentation.opponent)
      : state?.opponent_active;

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
    const event = activeEvent;
    if (!event || (event.type !== "damage" && event.type !== "move_hit")) return;
    if (prevShakeSeq.current === event.sequence) return;
    prevShakeSeq.current = event.sequence;
    const element = arenaRef.current;
    if (!element) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    element.animate(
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

  const finishedState = Boolean(
    state && !playing && (state.status === "finished" || state.winner != null)
  );

  const notifiedRef = useRef<string | null>(null);
  const recordedRef = useRef<string | null>(null);
  useEffect(() => {
    notifiedRef.current = null;
    recordedRef.current = null;
  }, [battle.battle_id]);

  useEffect(() => {
    if (!state || !finishedState) return;
    const key = `${battle.battle_id}:${state.winner ?? "none"}`;
    if (recordedRef.current !== key) {
      recordedRef.current = key;
      const winner =
        state.winner === "player" || state.winner === "opponent" || state.winner === "draw"
          ? state.winner
          : "draw";
      void recordBattle({
        mode: "online",
        category: "tower",
        endedAt: Date.now(),
        winner,
        turnCount: state.turn_count,
        aiDifficulty: band?.aiLevel,
        playerTeamNames: state.player_team.map((m) => m.name),
        opponentTeamNames: state.opponent_team.map((m) => m.name),
        summarySnapshot: {
          events,
          playerTeam: state.player_team,
          opponentTeam: state.opponent_team,
          aiBadge: t("tower.battle.badge", { floor: battle.floor }),
        },
      });
    }
    if (settling) return;
    if (notifiedRef.current === key) return;
    notifiedRef.current = key;
    onFinished(state.winner);
  }, [state, finishedState, settling, battle.battle_id, battle.floor, band?.aiLevel, events, recordBattle, t, onFinished]);

  const handleModeChange = (nextMode: "fast" | "normal") => {
    setMode(nextMode);
    void submitMode(nextMode);
  };

  const requestExit = () => {
    // Nothing to replay yet, or the result is already being settled: just leave.
    if (!state || finishedState || settling) {
      onExit();
      return;
    }
    setExitOpen(true);
  };

  const leaveDialog = (
    <LeaveBattleDialog
      open={exitOpen}
      onStay={() => setExitOpen(false)}
      onLeave={() => {
        setExitOpen(false);
        onExit();
      }}
      title={t("tower.battle.leaveTitle")}
      body={t("tower.battle.leaveBody")}
      stayLabel={t("tower.battle.leaveStay")}
      leaveLabel={t("tower.battle.leaveLeave")}
      pending={false}
      pendingLabel={t("tower.battle.leaveLeave")}
    />
  );

  const runBar = (
    <TowerRunBar
      floor={battle.floor}
      maxFloors={config.maxFloors}
      band={band}
      rewardCp={towerFloorReward(config, battle.floor)}
      onRetire={onRequestRetire}
      disabled={settling}
    />
  );

  // A run with nothing left to settle is handled by the parent; while the
  // stage is mounted it is either loading, fighting, or settling a result.
  if (!state) {
    return (
      <div className="tower-battle-page relative min-h-screen overflow-hidden bg-bg text-fg">
        <TowerBackdrop />
        {runBar}
        <div className="relative mx-auto w-full max-w-xl px-4 pb-16 pt-10 sm:px-6">
          <div className="tower-message-card rounded-3xl border border-border bg-surface-raised/90 p-7 text-center shadow-2xl backdrop-blur sm:p-9" role="status">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
              {error ? <AlertIcon size={26} aria-hidden="true" /> : <span className="tower-spinner" aria-hidden="true" />}
            </div>
            <h1 className="mt-5 font-heading text-2xl font-semibold text-fg">
              {error ? t("tower.error.title") : t("tower.battle.loadingTitle")}
            </h1>
            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-fg-secondary">
              {error ? t("tower.error.body") : t("tower.battle.loadingBody")}
            </p>
            {error && (
              <div className="mx-auto mt-5 max-w-md text-left">
                <TowerNotice>{error}</TowerNotice>
              </div>
            )}
            <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
              <button type="button" onClick={() => void refresh()} className={PRIMARY_BUTTON}>
                <RefreshIcon size={16} aria-hidden="true" />
                {t("tower.error.retry")}
              </button>
              <button type="button" onClick={onExit} className={SECONDARY_BUTTON}>
                <ArrowLeftIcon size={16} aria-hidden="true" />
                {t("tower.battle.back")}
              </button>
            </div>
          </div>
        </div>
        {leaveDialog}
      </div>
    );
  }

  if (settleErrorKey) {
    return (
      <div className="tower-battle-page relative min-h-screen overflow-hidden bg-bg text-fg">
        <TowerBackdrop />
        {runBar}
        <div className="relative mx-auto w-full max-w-xl px-4 pb-16 pt-10 sm:px-6">
          <div className="tower-message-card rounded-3xl border border-border bg-surface-raised/90 p-7 text-center shadow-2xl backdrop-blur sm:p-9" role="status">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
              <AlertIcon size={26} aria-hidden="true" />
            </div>
            <h1 className="mt-5 font-heading text-2xl font-semibold text-fg">
              {t("tower.battle.settleErrorTitle")}
            </h1>
            <div className="mx-auto mt-5 max-w-md text-left">
              <TowerNotice>{t(settleErrorKey)}</TowerNotice>
            </div>
            <div className="mt-6 flex flex-col justify-center gap-2 sm:flex-row">
              <button type="button" onClick={onRetrySettle} className={PRIMARY_BUTTON}>
                <RefreshIcon size={16} aria-hidden="true" />
                {t("tower.battle.settleRetry")}
              </button>
              <button type="button" onClick={onRequestRetire} className={DANGER_BUTTON}>
                <LayersIcon size={16} aria-hidden="true" />
                {t("tower.battle.retire")}
              </button>
              <button type="button" onClick={onExit} className={SECONDARY_BUTTON}>
                <ArrowLeftIcon size={16} aria-hidden="true" />
                {t("tower.battle.back")}
              </button>
            </div>
          </div>
        </div>
        {leaveDialog}
      </div>
    );
  }

  const needsSwitch = !playing && Boolean(state.needs_switch) && !finishedState;

  return (
    <div className="tower-battle-page relative min-h-screen overflow-hidden bg-bg text-fg">
      <TowerBackdrop />
      {runBar}
      <BattleArenaShell
        id="battle"
        isLocal={false}
        mode={mode}
        onModeChange={handleModeChange}
        onExit={finishedState ? (resultReady ? onAcknowledgeSummary : () => undefined) : requestExit}
        state={state}
        playerMember={playerMember ?? state.player_active}
        opponentMember={opponentMember ?? state.opponent_active}
        events={events}
        recent={recent}
        playing={playing}
        busy={busy}
        finished={finishedState}
        needsSwitch={needsSwitch}
        error={error}
        typeChart={typeChart}
        aiBadge={t("tower.battle.badge", { floor: battle.floor })}
        opponentTag={t("tower.badge")}
        activeEvent={activeEvent}
        enemySpriteRef={enemySpriteRef}
        playerSpriteRef={playerSpriteRef}
        arenaRef={arenaRef}
        onMove={(index) => void doMove(index)}
        onSwitch={(index) => void doSwitch(index)}
        returnLabel={
          finishedState
            ? resultReady
              ? isZh
                ? "返回楼层结算"
                : "Floor Settlement"
              : isZh
                ? "正在结算楼层…"
                : "Settling floor…"
            : t("tower.battle.back")
        }
        showRewards={false}
      />
      {leaveDialog}
    </div>
  );
}
