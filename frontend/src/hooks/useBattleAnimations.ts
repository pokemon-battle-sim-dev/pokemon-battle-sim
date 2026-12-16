// Battle animation trigger (Layer C — presentation glue).
//
// Watches the event currently being replayed, resolves the matching sprite
// effect via the AnimationRegistry, and runs it through the AnimationExecutor.
// This replaced the old "React key remount" trigger; element identity stays
// stable and only the running effect changes.

import { useEffect, useRef } from "react";
import type { BattleEvent, MoveInfo } from "../types";
import { eventDuration } from "../battle/eventDurations";
import { resolveEffect, type ResolvedMoves } from "../battle/presentation/AnimationRegistry";
import {
  createAnimationExecutor,
  createTask,
} from "../battle/presentation/AnimationExecutor";
import type { AnimationContext } from "../battle/presentation/AnimationContext";

interface AnimTargets {
  enemy: React.RefObject<HTMLDivElement>;
  player: React.RefObject<HTMLDivElement>;
}

export type { ResolvedMoves };

/**
 * Run sprite effects for the event currently being replayed.
 *
 * `moves` carries both sides' live move lists so the registry can resolve a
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
  const executor = useRef(createAnimationExecutor());

  useEffect(() => {
    if (!activeEvent) return;
    const { targets: t, moves: m } = latest.current;
    const duration = eventDuration(activeEvent.type) * 1000;

    const run = (
      side: "player" | "opponent",
      element: HTMLElement | null,
      direction: 1 | -1
    ) => {
      const fx = resolveEffect(side, activeEvent, m);
      if (fx.effect === "none") return;
      const task = createTask(activeEvent, fx.effect, duration);
      const ctx: AnimationContext = {
        actorSide: activeEvent.actor,
        targetSide: activeEvent.target,
        event: activeEvent,
        attackColor: fx.attackColor,
        element,
        direction,
      };
      void executor.current.run(task, ctx);
    };

    run("opponent", t.enemy.current, -1);
    run("player", t.player.current, 1);
  }, [activeEvent]);
}
