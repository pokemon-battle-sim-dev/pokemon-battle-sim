// Battle animation trigger (Layer C — presentation glue).
//
// Watches the event currently being replayed and runs the matching one-shot
// sprite effect via the Web Animations API. This replaces the old approach of
// keying the sprite container by event sequence (which remounted the <img> and
// caused ghosting). Element identity stays stable; only the effect changes.

import { useEffect, useRef } from "react";
import type { BattleEvent, MoveInfo } from "../types";
import { runSpriteAnimation, type SpriteEffect } from "../battle/animations/spriteAnimations";
import { effectFor, type ResolvedMoves } from "../battle/animations/effectMapping";

interface AnimTargets {
  enemy: React.RefObject<HTMLDivElement>;
  player: React.RefObject<HTMLDivElement>;
}

export type { SpriteEffect, ResolvedMoves };

/**
 * Run sprite effects for the event currently being replayed.
 *
 * `moves` carries both sides' live move lists so the executor can resolve a
 * move's damage class and type color. Refs are read via a ref so the effect
 * only re-runs when `activeEvent` changes.
 */
export function useBattleAnimations(
  activeEvent: BattleEvent | null,
  targets: AnimTargets,
  moves: { player: MoveInfo[]; opponent: MoveInfo[] }
): void {
  const latest = useRef({ targets, moves });
  latest.current = { targets, moves };

  useEffect(() => {
    if (!activeEvent) return;
    const { targets: t, moves: m } = latest.current;
    const enemyFx = effectFor("opponent", activeEvent, m);
    const playerFx = effectFor("player", activeEvent, m);

    if (enemyFx.effect !== "none") {
      void runSpriteAnimation(t.enemy.current, enemyFx.effect, enemyFx.attackColor, -1);
    }
    if (playerFx.effect !== "none") {
      void runSpriteAnimation(t.player.current, playerFx.effect, playerFx.attackColor, 1);
    }
  }, [activeEvent]);
}
