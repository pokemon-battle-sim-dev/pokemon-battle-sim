// Event scheduler (Layer B) — pure queue/dedupe/order logic, no React, no DOM.
//
// A battle's events are ordered by their global `sequence` (monotonic across
// the whole battle). This module keeps two concerns separate:
//   - an append-only, de-duplicated event log (for the battle log), and
//   - the playback queue (what still needs to be shown).

import type { BattleEvent } from "../../types";

/** Merge incoming events into an ordered, de-duplicated log. */
export function mergeEvents(
  existing: BattleEvent[],
  incoming: BattleEvent[]
): BattleEvent[] {
  if (!incoming.length) return existing;
  const seen = new Set(existing.map((e) => e.sequence));
  const fresh = incoming.filter((e) => !seen.has(e.sequence));
  if (!fresh.length) return existing;
  return [...existing, ...fresh].sort((a, b) => a.sequence - b.sequence);
}

/** Highest sequence seen in a set of events (or the given fallback). */
export function maxSequence(events: BattleEvent[], fallback: number): number {
  return events.reduce((m, e) => Math.max(m, e.sequence), fallback);
}

/** The events from `incoming` not already present in `existing` (by sequence). */
export function dedupeIncoming(
  existing: BattleEvent[],
  incoming: BattleEvent[]
): BattleEvent[] {
  const seen = new Set(existing.map((e) => e.sequence));
  return incoming.filter((e) => !seen.has(e.sequence));
}
