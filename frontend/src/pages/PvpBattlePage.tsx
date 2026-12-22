import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../api/client";
import type { PvpSeat } from "../api/pvpAdapter";
import { AlertIcon, ArrowLeftIcon, RefreshIcon, ShieldIcon } from "../components/Icons";
import { BattleArenaShell } from "../components/battle/BattleArenaShell";
import { LeaveBattleDialog } from "../components/battle/LeaveBattleDialog";
import { PvpConnectionChip } from "../components/pvp/PvpConnectionChip";
import { useBattleAnimations } from "../hooks/useBattleAnimations";
import { usePvpBattle, type PvpErrorCode } from "../hooks/usePvpBattle";
import { useAccount } from "../store/account";
import { mergeActive } from "../utils/presentation";
import { settlePvpForfeit } from "../utils/pvpForfeit";
import { clearPvpSession, loadPvpSession } from "../utils/pvpSession";
import "../styles/pvp.css";

export interface PvpBattlePageProps {
  battleId: string;
  typeChart?: Record<string, Record<string, number>>;
  onExit: () => void;
}

function errorText(code: PvpErrorCode | null, t: (key: string) => string): string | null {
  return code ? t(`pvp.errors.${code}`) : null;
}

function Backdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0"
      style={{
        background:
          "radial-gradient(ellipse 75% 50% at 15% 0%, rgba(232, 79, 110, 0.14), transparent 62%), radial-gradient(ellipse 65% 48% at 88% 8%, rgba(124, 92, 255, 0.14), transparent 66%)",
      }}
    />
  );
}

function AuthGate({ onExit }: { onExit: () => void }) {
  const { t } = useTranslation();
  const { recordBattle } = useAccount();
  const recordedRef = useRef<string | null>(null);
  const { openModal } = useAccount();
  return (
    <div className="relative min-h-screen overflow-hidden bg-bg text-fg">
      <Backdrop />
      <div className="relative mx-auto flex w-full max-w-2xl flex-col items-center px-4 pb-16 pt-8 text-center sm:px-6 lg:pt-14">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          <ArrowLeftIcon size={16} />
          {t("pvp.backToLobby")}
        </button>
        <div className="mt-10 w-full rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-10">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary">
            <ShieldIcon size={26} />
          </span>
          <h1 className="m-0 mt-5 font-heading text-3xl font-semibold tracking-tight text-fg">
            {t("pvp.authTitle")}
          </h1>
          <p className="m-0 mx-auto mt-3 max-w-xl text-sm leading-relaxed text-fg-secondary">
            {t("pvp.authDesc")}
          </p>
          <button
            type="button"
            onClick={openModal}
            className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {t("pvp.signIn")}
          </button>
        </div>
      </div>
    </div>
  );
}

function MessageCard({
  loading,
  title,
  body,
  error,
  onExit,
  onRetry,
}: {
  loading?: boolean;
  title: string;
  body: string;
  error?: string | null;
  onExit: () => void;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  const { recordBattle } = useAccount();
  const recordedRef = useRef<string | null>(null);
  return (
    <div className="relative min-h-screen overflow-hidden bg-bg text-fg">
      <Backdrop />
      <div className="relative mx-auto flex w-full max-w-2xl flex-col items-center px-4 pb-16 pt-8 text-center sm:px-6 lg:pt-14">
        <div className="mt-6 w-full rounded-3xl border border-border bg-surface-raised p-6 shadow-lg sm:p-10">
          <span
            className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border ${
              loading
                ? "border-accent/30 bg-accent/10 text-accent"
                : "border-danger/30 bg-danger/10 text-danger"
            }`}
          >
            {loading ? (
              <span
                aria-hidden="true"
                className="inline-block h-6 w-6 rounded-full border-2 border-current border-t-transparent animate-spin"
              />
            ) : (
              <AlertIcon size={26} />
            )}
          </span>
          <h1 className="m-0 mt-5 font-heading text-2xl font-semibold tracking-tight text-fg sm:text-3xl">
            {title}
          </h1>
          <p className="m-0 mx-auto mt-3 max-w-xl text-sm leading-relaxed text-fg-secondary">
            {body}
          </p>
          {error && (
            <p
              role="alert"
              className="m-0 mx-auto mt-4 max-w-xl rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
            >
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <RefreshIcon size={16} />
                {t("pvp.retry")}
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-fg transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <ArrowLeftIcon size={16} />
              {t("pvp.finishReturn")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function PvpBattleStage({
  battleId,
  yourSide,
  typeChart,
  onExit,
}: {
  battleId: string;
  yourSide: PvpSeat;
  typeChart?: Record<string, Record<string, number>>;
  onExit: () => void;
}) {
  const { t } = useTranslation();
  const { recordBattle } = useAccount();
  const recordedRef = useRef<string | null>(null);
  const {
    state,
    presentation,
    events,
    recent,
    playing,
    activeEvent,
    busy,
    mode,
    connection,
    errorCode,
    doMove,
    doSwitch,
    setMode,
    resume,
  } = usePvpBattle(battleId, yourSide);

  const enemySpriteRef = useRef<HTMLDivElement>(null);
  const playerSpriteRef = useRef<HTMLDivElement>(null);
  const arenaRef = useRef<HTMLElement>(null);

  const wrongBattleType = Boolean(state && state.battle_type !== "pvp");
  const finished = Boolean(
    state && !playing && (state.status === "finished" || state.winner != null)
  );

  useEffect(() => {
    if (!state || !finished || !state.winner || wrongBattleType) return;
    if (recordedRef.current === battleId) return;
    recordedRef.current = battleId;
    const winner =
      state.winner === "player" || state.winner === "opponent" || state.winner === "draw"
        ? state.winner
        : "draw";
    void recordBattle({
      mode: "online",
      category: "pvp",
      endedAt: Date.now(),
      winner,
      turnCount: state.turn_count,
      playerTeamNames: state.player_team.map((m) => m.name),
      opponentTeamNames: state.opponent_team.map((m) => m.name),
      summarySnapshot: {
        events,
        playerTeam: state.player_team,
        opponentTeam: state.opponent_team,
        aiBadge: "PvP",
      },
    });
  }, [state, finished, wrongBattleType, battleId, events, recordBattle]);

  const [exitOpen, setExitOpen] = useState(false);
  const [forfeiting, setForfeiting] = useState(false);
  const [exitError, setExitError] = useState<string | null>(null);

  const leaveNow = () => {
    clearPvpSession();
    onExit();
  };

  const requestExit = () => {
    // A finished/blocked/invalid battle has nothing left to concede.
    if (finished || connection === "blocked" || wrongBattleType) {
      leaveNow();
      return;
    }
    setExitError(null);
    setExitOpen(true);
  };

  const stayInBattle = () => {
    if (forfeiting) return;
    setExitOpen(false);
    setExitError(null);
  };

  const confirmForfeit = async () => {
    if (forfeiting) return;
    setForfeiting(true);
    setExitError(null);
    const left = await settlePvpForfeit({
      forfeit: () => api.forfeitPvpBattle(battleId),
      clearSession: clearPvpSession,
      onLeft: () => {
        setExitOpen(false);
        onExit();
      },
      onError: (key) => setExitError(t(`pvp.errors.${key}`)),
    });
    if (!left) setForfeiting(false);
  };

  const forfeitDialog = (
    <LeaveBattleDialog
      open={exitOpen}
      onStay={stayInBattle}
      onLeave={() => void confirmForfeit()}
      title={t("pvp.forfeitTitle")}
      body={t("pvp.forfeitBody")}
      stayLabel={t("pvp.forfeitStay")}
      leaveLabel={t("pvp.forfeitConfirm")}
      pending={forfeiting}
      pendingLabel={t("pvp.forfeiting")}
      error={exitError}
    />
  );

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

  const error = errorText(errorCode, t);

  if (connection === "blocked" || wrongBattleType) {
    return (
      <MessageCard
        title={t("pvp.unavailableTitle")}
        body={t("pvp.errors.battleUnavailable")}
        error={
          connection === "blocked"
            ? (error ?? t("pvp.errors.battleUnavailable"))
            : t("pvp.errors.battleUnavailable")
        }
        onExit={leaveNow}
        onRetry={connection === "blocked" && errorCode !== "battleUnavailable" ? resume : undefined}
      />
    );
  }

  if (!state) {
    return (
      <>
        <MessageCard
          loading
          title={t("pvp.loadingBattle")}
          body={t("pvp.loadingHint")}
          error={error}
          onExit={requestExit}
          onRetry={resume}
        />
        {forfeitDialog}
      </>
    );
  }

  if (finished && !state.winner) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-bg text-fg">
        <Backdrop />
        <div className="relative mx-auto w-full max-w-3xl px-4 pb-16 pt-8 sm:px-6">
          <div className="rounded-3xl border border-border bg-surface-raised p-6 text-center shadow-lg sm:p-10">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-border bg-surface text-fg-secondary">
              <ShieldIcon size={26} />
            </span>
            <h1 className="m-0 mt-5 font-heading text-3xl font-semibold tracking-tight text-fg">
              {t("battle.draw")}
            </h1>
            <p className="m-0 mt-2 text-sm text-fg-secondary">
              {t("battle.turns", { count: state.turn_count })}
            </p>
            <button
              type="button"
              onClick={leaveNow}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl border border-transparent bg-primary px-5 py-3 text-sm font-semibold text-on-primary shadow-md transition-all hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <ArrowLeftIcon size={16} />
              {t("pvp.finishReturn")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const needsSwitch =
    !playing &&
    state.your_turn &&
    (state.available_actions.needs_switch || state.needs_switch) &&
    !finished;
  const locked =
    !state.your_turn ||
    state.status === "created" ||
    connection === "paused" ||
    connection === "reconnecting";

  const reconnectButton =
    connection === "paused" ? (
      <button
        type="button"
        className="arena-icon-btn"
        onClick={resume}
        title={t("pvp.reconnect")}
      >
        <RefreshIcon size={14} />
        <span className="hide-mobile">{t("pvp.reconnect")}</span>
      </button>
    ) : null;

  return (
    <>
      <BattleArenaShell
        id="battle"
        isLocal={false}
        mode={mode}
        onModeChange={setMode}
        onExit={requestExit}
        state={state}
        playerMember={playerMember ?? state.player_active}
        opponentMember={opponentMember ?? state.opponent_active}
        events={events}
        recent={recent}
        playing={playing}
        busy={busy || locked}
        finished={finished}
        needsSwitch={needsSwitch}
        error={error}
        typeChart={typeChart}
        aiBadge={t("pvp.badge")}
        opponentTag={t("pvp.badge")}
        toolbarExtras={
          <>
            <PvpConnectionChip connection={connection} />
            {reconnectButton}
          </>
        }
        activeEvent={activeEvent}
        enemySpriteRef={enemySpriteRef}
        playerSpriteRef={playerSpriteRef}
        arenaRef={arenaRef}
        onMove={(index) => void doMove(index)}
        onSwitch={(index) => void doSwitch(index)}
        returnLabel={t("pvp.finishReturn")}
        showRewards={false}
      />
      {forfeitDialog}
    </>
  );
}

export function PvpBattlePage({ battleId, typeChart, onExit }: PvpBattlePageProps) {
  const { t } = useTranslation();
  const { recordBattle } = useAccount();
  const recordedRef = useRef<string | null>(null);
  const { account } = useAccount();
  const [session] = useState(() => loadPvpSession());
  const leaveUnavailable = () => {
    clearPvpSession();
    onExit();
  };

  if (!account) return <AuthGate onExit={leaveUnavailable} />;

  if (!session || session.battleId !== battleId) {
    return (
      <MessageCard
        title={t("pvp.unavailableTitle")}
        body={t("pvp.sessionMissing")}
        error={t("pvp.errors.battleUnavailable")}
        onExit={leaveUnavailable}
      />
    );
  }

  return (
    <PvpBattleStage
      key={`${account.username}:${battleId}:${session.yourSide}`}
      battleId={battleId}
      yourSide={session.yourSide}
      typeChart={typeChart}
      onExit={onExit}
    />
  );
}
