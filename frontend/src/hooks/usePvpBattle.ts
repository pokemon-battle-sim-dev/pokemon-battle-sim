// Server-authoritative PvP battle loop.
//
// Every turn is driven by polling `/events` and then `/battles/{id}`. Action
// acknowledgements are never trusted as state; the next authoritative poll
// decides what is rendered. All mutations are plain POSTs with no auto-retry.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import {
  pollPvpOnce,
  sortAndDedupeEvents,
  type PvpBattleState,
  type PvpPollTransport,
  type PvpSeat,
} from "../api/pvpAdapter";
import type { BattleEvent } from "../types";
import { useBattlePlayback } from "./useBattlePlayback";
import { initialPresentation, type Presentation } from "../utils/presentation";

export type PvpConnection =
  | "connecting"
  | "live"
  | "waiting"
  | "reconnecting"
  | "paused"
  | "blocked"
  | "finished";

export type PvpErrorCode =
  | "generic"
  | "authRequired"
  | "notParticipant"
  | "battleUnavailable"
  | "invalidMove"
  | "noPp"
  | "invalidSwitch"
  | "actionFailed";

export type PvpPlaybackMode = "normal" | "fast";

export interface PvpBattleController {
  state: PvpBattleState | null;
  presentation: Presentation | null;
  events: BattleEvent[];
  recent: BattleEvent[];
  playing: boolean;
  activeEvent: BattleEvent | null;
  loading: boolean;
  submitting: boolean;
  awaitingSync: boolean;
  busy: boolean;
  mode: PvpPlaybackMode;
  connection: PvpConnection;
  errorCode: PvpErrorCode | null;
  doMove: (moveIndex: number) => Promise<void>;
  doSwitch: (targetIndex: number) => Promise<void>;
  setMode: (mode: PvpPlaybackMode) => void;
  resume: () => void;
  dismissError: () => void;
}

const POLL_INTERVAL_MS = 900;

const pvpTransport: PvpPollTransport = {
  getEvents: (battleId, afterSequence) => api.getPvpEvents(battleId, afterSequence),
  getState: (battleId) => api.getPvpBattle(battleId),
};

export function usePvpBattle(battleId: string, yourSide: PvpSeat): PvpBattleController {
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

  const [state, setState] = useState<PvpBattleState | null>(null);
  const [events, setEvents] = useState<BattleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [awaitingSync, setAwaitingSync] = useState(false);
  const [mode, setModeState] = useState<PvpPlaybackMode>("normal");
  const [connection, setConnection] = useState<PvpConnection>("connecting");
  const [errorCode, setErrorCode] = useState<PvpErrorCode | null>(null);
  const [epoch, setEpoch] = useState(0);

  const battleIdRef = useRef(battleId);
  battleIdRef.current = battleId;
  const sideRef = useRef(yourSide);
  sideRef.current = yourSide;

  const generationRef = useRef(0);
  const stoppedRef = useRef(false);
  const pausedRef = useRef(false);
  const cursorRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const stateRef = useRef<PvpBattleState | null>(null);
  const eventsRef = useRef<BattleEvent[]>([]);
  const playingRef = useRef(false);
  const keepErrorRef = useRef(false);
  const failuresRef = useRef(0);
  const notFoundRetriesRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const submittingRef = useRef(false);
  const awaitingSyncRef = useRef(false);
  const modeRef = useRef<PvpPlaybackMode>("normal");
  const armRef = useRef<(delay: number) => void>(() => {});
  const runPollRef = useRef<(forceAfter?: boolean) => Promise<boolean>>(async () => false);

  armRef.current = (delay: number) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    const gen = generationRef.current;
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      if (gen !== generationRef.current || stoppedRef.current || pausedRef.current) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void runPollRef.current();
    }, delay);
  };

  runPollRef.current = async (forceAfter = false): Promise<boolean> => {
    if (stoppedRef.current || pausedRef.current) return false;
    if (playingRef.current || (submittingRef.current && !forceAfter)) {
      armRef.current(200);
      return false;
    }
    const pending = inFlightRef.current;
    if (pending) {
      if (!forceAfter) return false;
      await pending;
      if (inFlightRef.current === pending) inFlightRef.current = null;
      if (stoppedRef.current || pausedRef.current || playingRef.current) return false;
      return runPollRef.current(false);
    }

    const gen = generationRef.current;
    const request = (async (): Promise<boolean> => {
      try {
        const result = await pollPvpOnce(
          battleIdRef.current,
          sideRef.current,
          cursorRef.current,
          pvpTransport
        );
        if (gen !== generationRef.current) return false;

        failuresRef.current = 0;
        notFoundRetriesRef.current = 0;
        cursorRef.current = result.cursor;

        const fresh = sortAndDedupeEvents([...result.deltas, ...result.tail]);
        if (fresh.length > 0) {
          eventsRef.current = sortAndDedupeEvents([...eventsRef.current, ...fresh]);
          setEvents(eventsRef.current);
        }

        const wasHydrated = hydratedRef.current;
        const previous = stateRef.current;
        stateRef.current = result.state;
        setState(result.state);
        hydratedRef.current = true;

        if (!submittingRef.current && awaitingSyncRef.current) {
          awaitingSyncRef.current = false;
          setAwaitingSync(false);
        }
        if (!keepErrorRef.current) setErrorCode(null);

        const finished = result.state.status === "finished";
        if (finished) {
          stoppedRef.current = true;
          setConnection("finished");
        } else {
          setConnection(result.state.your_turn ? "live" : "waiting");
        }
        setLoading(false);

        if (!wasHydrated) {
          // First poll: jump straight to the authoritative board without
          // replaying historical events. The log above still keeps them.
          syncPresentation(initialPresentation(result.state));
          if (!finished) armRef.current(POLL_INTERVAL_MS);
          return true;
        }

        if (fresh.length > 0) {
          const base = initialPresentation(previous ?? result.state);
          const onDone = () => {
            if (gen !== generationRef.current) return;
            playingRef.current = false;
            const latest = stateRef.current;
            if (latest) syncPresentation(initialPresentation(latest));
            if (!stoppedRef.current) armRef.current(0);
          };
          if (modeRef.current === "normal") {
            playingRef.current = true;
            beginTurn(fresh, "normal", base, onDone);
          } else {
            playingRef.current = false;
            beginTurn(fresh, "fast", base, onDone);
            playingRef.current = false;
          }
        } else {
          syncPresentation(initialPresentation(result.state));
        }

        if (!finished) armRef.current(POLL_INTERVAL_MS);
        return true;
      } catch (error) {
        if (gen !== generationRef.current) return false;
        handlePollError(error);
        return false;
      }
    })();

    inFlightRef.current = request;
    try {
      return await request;
    } finally {
      if (inFlightRef.current === request) inFlightRef.current = null;
    }
  };

  function handlePollError(error: unknown): void {
    if (error instanceof ApiError) {
      if (error.status === 401) {
        pausedRef.current = true;
        keepErrorRef.current = true;
        setConnection("paused");
        setErrorCode("authRequired");
        setLoading(false);
        return;
      }
      if (error.status === 403) {
        stoppedRef.current = true;
        keepErrorRef.current = true;
        setConnection("blocked");
        setErrorCode("notParticipant");
        setLoading(false);
        return;
      }
      if (error.status === 404) {
        if (notFoundRetriesRef.current < 1) {
          notFoundRetriesRef.current += 1;
          setConnection("reconnecting");
          armRef.current(250);
          return;
        }
        stoppedRef.current = true;
        keepErrorRef.current = true;
        setConnection("blocked");
        setErrorCode("battleUnavailable");
        setLoading(false);
        return;
      }
    }
    failuresRef.current += 1;
    setConnection("reconnecting");
    setLoading(false);
    if (!keepErrorRef.current) setErrorCode("generic");
    const delay =
      failuresRef.current <= 1 ? 2000 : failuresRef.current === 2 ? 4000 : 5000;
    armRef.current(delay);
  }

  // Full reset whenever the battle identity or a manual resume changes.
  useEffect(() => {
    generationRef.current += 1;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    inFlightRef.current = null;
    stoppedRef.current = false;
    pausedRef.current = false;
    cursorRef.current = null;
    hydratedRef.current = false;
    stateRef.current = null;
    eventsRef.current = [];
    playingRef.current = false;
    keepErrorRef.current = false;
    failuresRef.current = 0;
    notFoundRetriesRef.current = 0;
    submittingRef.current = false;
    awaitingSyncRef.current = false;
    modeRef.current = "normal";
    resetPlayback();
    setState(null);
    setEvents([]);
    setLoading(true);
    setSubmitting(false);
    setAwaitingSync(false);
    setErrorCode(null);
    setConnection("connecting");
    setModeState("normal");

    void runPollRef.current();

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        !stoppedRef.current &&
        !pausedRef.current &&
        !playingRef.current
      ) {
        armRef.current(0);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      generationRef.current += 1;
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      inFlightRef.current = null;
      document.removeEventListener("visibilitychange", onVisibility);
      resetPlayback();
    };
  }, [battleId, yourSide, epoch, resetPlayback]);

  const sendAction = useCallback(
    async (kind: "move" | "switch", index: number): Promise<void> => {
      const current = stateRef.current;
      if (
        !current ||
        current.status === "finished" ||
        current.status === "created" ||
        !current.your_turn ||
        submittingRef.current ||
        playingRef.current ||
        stoppedRef.current ||
        pausedRef.current
      ) {
        return;
      }
      if (
        kind === "move" &&
        (!current.available_actions.move || current.needs_switch)
      ) {
        return;
      }
      if (kind === "switch" && !current.available_actions.switch) return;

      submittingRef.current = true;
      setSubmitting(true);
      awaitingSyncRef.current = true;
      setAwaitingSync(true);
      keepErrorRef.current = false;
      setErrorCode(null);

      try {
        if (kind === "move") {
          await api.submitPvpMove(battleId, index);
        } else {
          await api.submitPvpSwitch(battleId, index);
        }
      } catch (error) {
        let nextCode: PvpErrorCode | null = "actionFailed";
        let keep = true;
        if (error instanceof ApiError) {
          if (error.status === 401) {
            pausedRef.current = true;
            awaitingSyncRef.current = false;
            setAwaitingSync(false);
            keepErrorRef.current = true;
            setConnection("paused");
            setErrorCode("authRequired");
            submittingRef.current = false;
            setSubmitting(false);
            return;
          }
          if (error.status === 403) {
            stoppedRef.current = true;
            awaitingSyncRef.current = false;
            setAwaitingSync(false);
            keepErrorRef.current = true;
            setConnection("blocked");
            setErrorCode("notParticipant");
            submittingRef.current = false;
            setSubmitting(false);
            return;
          }
          if (error.code === "NOT_YOUR_TURN") {
            nextCode = null;
            keep = false;
          } else if (error.code === "INVALID_MOVE") {
            nextCode = "invalidMove";
          } else if (error.code === "NO_PP") {
            nextCode = "noPp";
          } else if (error.code === "INVALID_SWITCH") {
            nextCode = "invalidSwitch";
          }
        }
        keepErrorRef.current = keep;
        setErrorCode(nextCode);
        submittingRef.current = false;
        setSubmitting(false);
        armRef.current(0);
        return;
      }

      try {
        const ok = await runPollRef.current(true);
        if (ok) {
          awaitingSyncRef.current = false;
          setAwaitingSync(false);
        }
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [battleId]
  );

  const doMove = useCallback((moveIndex: number) => sendAction("move", moveIndex), [sendAction]);
  const doSwitch = useCallback(
    (targetIndex: number) => sendAction("switch", targetIndex),
    [sendAction]
  );

  const setMode = useCallback(
    (next: PvpPlaybackMode) => {
      if (next === modeRef.current) return;
      if (next === "fast" && playingRef.current) flush();
      modeRef.current = next;
      setModeState(next);
      if (!playingRef.current && stateRef.current) {
        syncPresentation(initialPresentation(stateRef.current));
      }
    },
    [flush, syncPresentation]
  );

  const resume = useCallback(() => setEpoch((value) => value + 1), []);
  const dismissError = useCallback(() => {
    keepErrorRef.current = false;
    setErrorCode(null);
  }, []);

  return {
    state,
    presentation,
    events,
    recent,
    playing,
    activeEvent,
    loading,
    submitting,
    awaitingSync,
    busy: submitting || awaitingSync || playing,
    mode,
    connection,
    errorCode,
    doMove,
    doSwitch,
    setMode,
    resume,
    dismissError,
  };
}
