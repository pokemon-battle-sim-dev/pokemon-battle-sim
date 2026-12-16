// Battle state polling hook with normal/fast playback.
//
// Normal speed replays a turn's events one at a time: each event advances both
// the "最近战况" list and the Pokémon cards (HP / status / stat stages / switch)
// from that event's snapshot, so the two never drift. Fast speed applies the
// whole turn at once.

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api/client";
import type { BattleEvent, BattleStateResponse, TurnActionResponse } from "../types";
import { eventDuration } from "../battle/eventDurations";
import {
  applyEvent,
  initialPresentation,
  type Presentation,
} from "../utils/presentation";

export interface BattleController {
  state: BattleStateResponse | null;
  presentation: Presentation | null;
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

const MIN_PLAYBACK_MS = 250;

export function useBattle(battleId: string): BattleController {
  const [state, setState] = useState<BattleStateResponse | null>(null);
  const [presentation, setPresentation] = useState<Presentation | null>(null);
  const [events, setEvents] = useState<BattleEvent[]>([]);
  const [recent, setRecent] = useState<BattleEvent[]>([]);
  const [playing, setPlayingState] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The event currently being replayed (drives sprite hit/attack/faint FX).
  const [activeEvent, setActiveEvent] = useState<BattleEvent | null>(null);
  const cursorRef = useRef(-1);
  const modeRef = useRef<"fast" | "normal">("normal");
  const queueRef = useRef<BattleEvent[]>([]);
  const playingRef = useRef(false);

  const setPlaying = useCallback((v: boolean) => {
    playingRef.current = v;
    setPlayingState(v);
  }, []);

  const mergeEvents = useCallback((incoming: BattleEvent[]) => {
    if (!incoming.length) return;
    setEvents((prev) => {
      const seen = new Set(prev.map((e) => e.sequence));
      const fresh = incoming.filter((e) => !seen.has(e.sequence));
      return fresh.length
        ? [...prev, ...fresh].sort((a, b) => a.sequence - b.sequence)
        : prev;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const s = await api.getState(battleId);
      setState(s);
      modeRef.current = s.mode;
      // During normal playback, keep the presentation at the currently-played
      // event; otherwise align it with the authoritative state.
      if (!playingRef.current) {
        setPresentation(initialPresentation(s));
      }
      const after = cursorRef.current >= 0 ? cursorRef.current : undefined;
      const ev = await api.getEvents(battleId, after);
      if (ev.events.length > 0) {
        mergeEvents(ev.events);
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
  }, [battleId, mergeEvents]);

  useEffect(() => {
    setLoading(true);
    cursorRef.current = -1;
    setEvents([]);
    setRecent([]);
    setPresentation(null);
    void refresh();
    const timer = setInterval(() => void refresh(), 900);
    return () => clearInterval(timer);
  }, [refresh]);

  // Sequential playback: drain the queue one event at a time in normal mode,
  // updating both the recent log and the Pokémon cards from each snapshot. The
  // gap before the *next* event is driven by that event's per-type duration
  // (mirroring the backend EVENT_DURATIONS table) rather than a fixed interval.
  useEffect(() => {
    if (!playing || !queueRef.current.length) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const step = () => {
      if (cancelled) return;
      const ev = queueRef.current.shift();
      if (ev) {
        setActiveEvent(ev);
        setRecent((prev) => [...prev.slice(-11), ev]);
        setPresentation((prev) =>
          prev
            ? {
                player: applyEvent(prev.player, "player", ev),
                opponent: applyEvent(prev.opponent, "opponent", ev),
              }
            : prev
        );
      }
      if (!queueRef.current.length) {
        setPlaying(false);
        setBusy(false);
        setActiveEvent(null);
        void refresh();
        return;
      }
      const next = queueRef.current[0];
      const gap = Math.max(MIN_PLAYBACK_MS, eventDuration(next.type) * 1000);
      timer = setTimeout(step, gap);
    };

    // Start after a short delay so the first event's own effect can play too.
    timer = setTimeout(step, MIN_PLAYBACK_MS);
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [playing, refresh, setPlaying]);

  const handleResult = useCallback(
    (result: TurnActionResponse) => {
      if (result.events.length > 0) {
        mergeEvents(result.events);
        cursorRef.current = result.events.reduce(
          (m, e) => Math.max(m, e.sequence),
          cursorRef.current
        );
        if (modeRef.current === "normal") {
          queueRef.current = [...result.events];
          setRecent([]);
          setPlaying(true); // busy stays true until playback finishes
        } else {
          setRecent(result.events);
          // Fast mode: the next refresh() will snap presentation to final state.
        }
      }
    },
    [mergeEvents, setPlaying]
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
      // jump both cards and the recent log to the final state.
      if (mode === "fast" && playingRef.current) {
        setPlaying(false);
        const remaining = queueRef.current;
        queueRef.current = [];
        setRecent((prev) => [...prev, ...remaining].slice(-11));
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
    [battleId, refresh, setPlaying]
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
