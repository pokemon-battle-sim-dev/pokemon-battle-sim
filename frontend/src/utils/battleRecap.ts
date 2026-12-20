// Pure battle recap derived only from the recorded BattleEvent stream.
// The helper aggregates facts the log already contains; it never recomputes
// game rules, reads storage, or mutates its input.

import type { BattleEvent } from "../types";

export type BattleRecapSide = "player" | "opponent";

export interface BattleRecapHit {
  side: BattleRecapSide;
  name: string | null;
  move: string;
  damage: number;
  turn: number;
}

export interface BattleRecapKnockout {
  victimSide: BattleRecapSide | null;
  victimName: string | null;
  bySide: BattleRecapSide | null;
  byName: string | null;
  move: string | null;
  turn: number;
}

export interface BattleRecapTurn {
  turn: number;
  playerDamage: number;
  opponentDamage: number;
  swing: number;
}

export interface BattleRecap {
  biggestHit: BattleRecapHit | null;
  firstKnockout: BattleRecapKnockout | null;
  decisiveTurn: BattleRecapTurn | null;
}

interface DirectHit {
  attacker: BattleRecapSide;
  defender: BattleRecapSide;
  amount: number;
  move: string;
}

function asSide(value: string | null | undefined): BattleRecapSide | null {
  return value === "player" || value === "opponent" ? value : null;
}

function nameOnSide(event: BattleEvent, side: BattleRecapSide | null): string | null {
  if (!side) return null;
  const raw = side === "player" ? event.name_player : event.name_opponent;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

function positiveDamage(event: BattleEvent): number {
  return typeof event.amount === "number" && Number.isFinite(event.amount) && event.amount > 0
    ? event.amount
    : 0;
}

/**
 * A direct hit is positive move damage dealt by one side to the other side.
 * Recoil, confusion, entry hazards, and solid-rock style self-damage have no
 * opposing actor/target pair and are intentionally excluded.
 */
function directHitOf(event: BattleEvent): DirectHit | null {
  if (event.type !== "damage") return null;
  const attacker = asSide(event.actor);
  const defender = asSide(event.target);
  if (!attacker || !defender || attacker === defender) return null;
  const move = typeof event.move === "string" ? event.move.trim() : "";
  const amount = positiveDamage(event);
  if (!move || amount <= 0) return null;
  return { attacker, defender, amount, move };
}

/** Stable chronological copy; sequence is the battle-wide event order. */
function inSequenceOrder(events: readonly BattleEvent[]): BattleEvent[] {
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const aSeq = Number.isFinite(a.event.sequence) ? a.event.sequence : a.index;
      const bSeq = Number.isFinite(b.event.sequence) ? b.event.sequence : b.index;
      return aSeq - bSeq || a.index - b.index;
    })
    .map((entry) => entry.event);
}

/**
 * Attribute a faint by walking backwards from it to the latest HP-changing
 * damage event aimed at the victim. A direct opposing hit credits that
 * attacker and move. Status/weather damage, a self-hit, or a hazard ends the
 * search without a killer, so residual knockouts are never mis-credited.
 */
function knockoutCause(
  ordered: readonly BattleEvent[],
  faintIndex: number,
  victim: BattleRecapSide | null,
): Pick<BattleRecapKnockout, "bySide" | "byName" | "move"> {
  if (!victim) return { bySide: null, byName: null, move: null };
  for (let i = faintIndex - 1; i >= 0; i -= 1) {
    const event = ordered[i];
    if (event.type === "status_damage") {
      return { bySide: null, byName: null, move: null };
    }
    if (event.type !== "damage") continue;
    if (positiveDamage(event) <= 0) continue; // absorbed by a Substitute or otherwise no HP loss
    if (asSide(event.target) !== victim) continue;
    const attacker = asSide(event.actor);
    if (!attacker || attacker === victim) {
      return { bySide: null, byName: null, move: null };
    }
    const move =
      typeof event.move === "string" && event.move.trim() ? event.move.trim() : null;
    return { bySide: attacker, byName: nameOnSide(event, attacker), move };
  }
  return { bySide: null, byName: null, move: null };
}

/**
 * Derive the three summary-strip facts:
 * - biggestHit: largest single positive direct hit; earliest in sequence wins ties.
 * - firstKnockout: first faint event, with the killer attributed from the log.
 * - decisiveTurn: largest per-turn |playerDamage - opponentDamage| using direct
 *   hits only (so residual/status/self damage cannot swing it); earliest turn
 *   wins ties, and a zero swing yields null rather than a misleading "0" card.
 */
export function deriveBattleRecap(events: readonly BattleEvent[]): BattleRecap {
  const ordered = inSequenceOrder(events);
  let biggestHit: BattleRecapHit | null = null;
  let firstKnockout: BattleRecapKnockout | null = null;
  const turnDamage = new Map<number, { player: number; opponent: number }>();

  for (let index = 0; index < ordered.length; index += 1) {
    const event = ordered[index];
    const hit = directHitOf(event);
    if (hit) {
      if (!biggestHit || hit.amount > biggestHit.damage) {
        biggestHit = {
          side: hit.attacker,
          name: nameOnSide(event, hit.attacker),
          move: hit.move,
          damage: hit.amount,
          turn: event.turn,
        };
      }
      if (Number.isFinite(event.turn)) {
        const totals = turnDamage.get(event.turn) ?? { player: 0, opponent: 0 };
        totals[hit.attacker] += hit.amount;
        turnDamage.set(event.turn, totals);
      }
      continue;
    }
    if (event.type === "faint" && !firstKnockout) {
      const victimSide = asSide(event.actor) ?? asSide(event.target);
      firstKnockout = {
        victimSide,
        victimName: nameOnSide(event, victimSide),
        ...knockoutCause(ordered, index, victimSide),
        turn: event.turn,
      };
    }
  }

  let decisiveTurn: BattleRecapTurn | null = null;
  for (const [turn, totals] of turnDamage) {
    const swing = Math.abs(totals.player - totals.opponent);
    if (swing <= 0) continue;
    if (
      !decisiveTurn ||
      swing > decisiveTurn.swing ||
      (swing === decisiveTurn.swing && turn < decisiveTurn.turn)
    ) {
      decisiveTurn = {
        turn,
        playerDamage: totals.player,
        opponentDamage: totals.opponent,
        swing,
      };
    }
  }

  return { biggestHit, firstKnockout, decisiveTurn };
}
