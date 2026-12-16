// Battle event display durations (seconds).
//
// This mirrors the authoritative table in `src/battle_events.py`
// (`EVENT_DURATIONS`) so the frontend respects each event type's real visual
// length instead of a single hardcoded playback interval. The backend remains
// the source of truth for *what* happened; this table only controls *how long*
// each step is shown during normal-speed playback.

export const EVENT_DURATIONS: Record<string, number> = {
  move_start: 0.6,
  move_hit: 0.4,
  move_miss: 0.5,
  move_failed: 0.5,
  damage: 0.7,
  heal: 0.6,
  stat_change: 0.6,
  status_apply: 0.7,
  status_damage: 0.6,
  switch_out: 0.5,
  switch_in: 0.8,
  faint: 1.1,
  turn_end: 0.5,
  battle_end: 1.2,
  weather_change: 0.6,
  field_change: 0.6,
  item_effect: 0.6,
};

export const DEFAULT_EVENT_DURATION = 0.5;

/** Display duration (seconds) of one event at the given playback speed. */
export function eventDuration(type: string, speed = 1.0): number {
  return (EVENT_DURATIONS[type] ?? DEFAULT_EVENT_DURATION) / Math.max(0.25, speed);
}
