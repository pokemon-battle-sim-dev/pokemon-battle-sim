// React glue for the playback controller (Layer B → React boundary).
//
// Owns a single PlaybackController instance and mirrors its playback progress
// into React state: the recent log, the currently-active event (for sprite FX)
// and the advanced presentation. Battle data (authoritative state, backend
// calls) stays in useBattle.

import { useCallback, useEffect, useRef, useState } from "react";
import type { BattleEvent } from "../types";
import { eventDuration } from "../battle/eventDurations";
import { createPlaybackController } from "../battle/playback/PlaybackController";
import type { PlaybackMode } from "../battle/playback/PlaybackTypes";
import {
  applyEvent,
  type Presentation,
} from "../utils/presentation";

export interface BattlePlayback {
  recent: BattleEvent[]; // events shown so far this turn
  playing: boolean; // normal-mode sequential playback in progress
  activeEvent: BattleEvent | null; // event currently replayed (drives FX)
  presentation: Presentation | null; // advanced from each event snapshot
  /** Begin playing a turn's events from a base presentation. */
  beginTurn: (
    events: BattleEvent[],
    mode: PlaybackMode,
    base: Presentation,
    onDone?: () => void
  ) => void;
  /** Flush any pending queue (e.g. switching to fast mode). */
  flush: () => void;
  /** Reset playback for a new battle session. */
  reset: () => void;
  /** Align presentation to the authoritative state when idle. */
  syncPresentation: (base: Presentation) => void;
}

function durationSource(event: BattleEvent): number {
  return eventDuration(event.type) * 1000;
}

export function useBattlePlayback(): BattlePlayback {
  const [recent, setRecent] = useState<BattleEvent[]>([]);
  const [playing, setPlaying] = useState(false);
  const [activeEvent, setActiveEvent] = useState<BattleEvent | null>(null);
  const [presentation, setPresentation] = useState<Presentation | null>(null);

  // The base presentation for the current turn; advanced event-by-event.
  const baseRef = useRef<Presentation | null>(null);
  // Per-turn completion callback, supplied by the data layer (e.g. clear busy).
  const onDoneRef = useRef<(() => void) | null>(null);

  const controllerRef = useRef(
    createPlaybackController(durationSource, {
      onAdvance: (event) => {
        setActiveEvent(event);
        setRecent((prev) => [...prev.slice(-11), event]);
        setPresentation((prev) =>
          prev
            ? {
                player: applyEvent(prev.player, "player", event),
                opponent: applyEvent(prev.opponent, "opponent", event),
              }
            : prev
        );
      },
      onComplete: () => {
        setPlaying(false);
        onDoneRef.current?.();
      },
    })
  );

  const beginTurn = useCallback(
    (
      events: BattleEvent[],
      mode: PlaybackMode,
      base: Presentation,
      onDone?: () => void
    ) => {
      baseRef.current = base;
      onDoneRef.current = onDone ?? null;
      setPresentation(base);
      setRecent([]);
      setActiveEvent(null);
      if (mode === "normal") {
        setPlaying(true);
        controllerRef.current.play(events, "normal");
      } else {
        // Fast mode: snap the presentation straight to the final event snapshot
        // by applying every event (no visual pacing). State is not skipped.
        setPlaying(false);
        controllerRef.current.play(events, "fast");
      }
    },
    []
  );

  const flush = useCallback(() => {
    controllerRef.current.fastForward();
  }, []);

  const reset = useCallback(() => {
    controllerRef.current.reset();
    baseRef.current = null;
    setRecent([]);
    setActiveEvent(null);
    setPresentation(null);
    setPlaying(false);
  }, []);

  const syncPresentation = useCallback((base: Presentation) => {
    // Only override when idle/paused — never while events are still playing,
    // otherwise a polling refresh would stomp the in-flight presentation.
    const st = controllerRef.current.state;
    if (st === "playing" || st === "skipping") return;
    setPresentation(base);
  }, []);

  // Reset playback whenever the hook is (re)mounted for a different battle.
  useEffect(() => {
    const controller = controllerRef.current;
    return () => controller.reset();
  }, []);

  return {
    recent,
    playing,
    activeEvent,
    presentation,
    beginTurn,
    flush,
    reset,
    syncPresentation,
  };
}
