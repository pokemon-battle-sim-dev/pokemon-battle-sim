// Battle data hook (Layer A) — backend communication + authoritative state.
//
// This hook owns only the battle data: the authoritative state, the full event
// log, and the submit/refresh/setMode API calls. Playback (event pacing, the
// recent log, the active event, and the advanced presentation) is delegated to
// useBattlePlayback, and sprite effects to useBattleAnimations (Layer C).

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { BattleEvent, BattleStateResponse, TurnActionResponse } from "../types";
import { mergeEvents, maxSequence } from "../battle/playback/EventScheduler";
import { initialPresentation } from "../utils/presentation";
import { useBattlePlayback } from "./useBattlePlayback";

export interface BattleController {
  state: BattleStateResponse | null;
  presentation: ReturnType<typeof initialPresentation> | null;
  events: BattleEvent[]; // full de-duplicated event log
  recent: BattleEvent[]; // events currently shown in "最近战况"
  playing: boolean; // normal-mode sequential playback in progress
  loading: boolean;
  busy: boolean; // action submission or playback in progress
  error: string | null;
  activeEvent: BattleEvent | null; // event currently being replayed (drives FX)
  refresh: () => Promise<void>;
  doMove: (moveIndex: number) => Promise<void>;
  doSwitch: (targetIndex: number) => Promise<void>;
  setMode: (mode: "fast" | "normal") => Promise<void>;
}

export function useBattle(battleId: string): BattleController {
  const [state, setState] = useState<BattleStateResponse | null>(null);
  const [events, setEvents] = useState<BattleEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cursorRef = useRef(-1);
  const modeRef = useRef<"fast" | "normal">("normal");

  // Destructure individual members: the hook returns a fresh object each render,
  // but its callbacks are stable, so depend on them (not the object) to keep
  // downstream useCallback identities stable.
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

  const mergeEventsIntoLog = useCallback((incoming: BattleEvent[]) => {
    if (!incoming.length) return;
    setEvents((prev) => mergeEvents(prev, incoming));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await api.getState(battleId);
      setState(s);
      modeRef.current = s.mode;
      // When not actively playing, align the presentation to the authoritative
      // state. During playback the advanced presentation is left untouched.
      syncPresentation(initialPresentation(s));
      const after = cursorRef.current >= 0 ? cursorRef.current : undefined;
      const ev = await api.getEvents(battleId, after);
      if (ev.events.length > 0) {
        mergeEventsIntoLog(ev.events);
        cursorRef.current = ev.events[ev.events.length - 1].sequence;
      } else if (ev.latest_sequence > cursorRef.current) {
        cursorRef.current = ev.latest_sequence;
      }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [battleId, mergeEventsIntoLog, syncPresentation]);

  useEffect(() => {
    setLoading(true);
    cursorRef.current = -1;
    setEvents([]);
    resetPlayback();
    void refresh();
    const timer = setInterval(() => void refresh(), 900);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh]);

  const handleResult = useCallback(
    (result: TurnActionResponse) => {
      if (result.events.length <= 0) return;
      mergeEventsIntoLog(result.events);
      cursorRef.current = maxSequence(result.events, cursorRef.current);
      const base = state ? initialPresentation(state) : null;
      if (base) {
        // In normal mode, busy clears once playback drains the queue (and we
        // re-sync to the authoritative state). In fast mode the refresh below
        // in doAction handles both.
        beginTurn(
          result.events,
          modeRef.current,
          base,
          modeRef.current === "normal"
            ? () => {
                setBusy(false);
                void refresh();
              }
            : undefined
        );
      }
    },
    [mergeEventsIntoLog, beginTurn, refresh, state]
  );

  const doAction = useCallback(
    async (fn: () => Promise<TurnActionResponse>) => {
      setBusy(true);
      setError(null);
      try {
        const result = await fn();
        handleResult(result);
        if (modeRef.current === "fast") {
          setBusy(false);
          await refresh();
        } else if (!result.events.length) {
          // A knockout defers its events until the forced switch resolves, so
          // this action returned no events. Release busy and sync the
          // forced-switch UI instead of leaving the substitute button disabled.
          setBusy(false);
          await refresh();
        }
        // Otherwise (normal mode with events) busy clears when playback ends.
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      }
    },
    [handleResult, refresh]
  );

  const doMove = useCallback(
    (i: number) => doAction(() => api.submitMove(battleId, i)),
    [battleId, doAction]
  );
  const doSwitch = useCallback(
    (i: number) => doAction(() => api.submitSwitch(battleId, i)),
    [battleId, doAction]
  );

  const setMode = useCallback(
    async (mode: "fast" | "normal") => {
      setError(null);
      // Switching to fast mid-playback: flush the remaining queue instantly and
      // let the next refresh() snap the presentation to the final state.
      if (mode === "fast" && playing) {
        flush();
        setBusy(false);
      }
      try {
        await api.setMode(battleId, mode);
        modeRef.current = mode;
        await refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      }
    },
    [battleId, flush, playing, refresh]
  );

  return {
    state,
    presentation,
    events,
    recent,
    playing,
    loading,
    busy,
    error,
    activeEvent,
    refresh,
    doMove,
    doSwitch,
    setMode,
  };
}
