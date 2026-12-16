// Integration test: playback events flow through the registry to the executor.
//
// Verifies Layer B (PlaybackController) → Layer C (AnimationRegistry +
// AnimationExecutor) wiring without a DOM: a sequence of events advances in
// order and each produces the expected sprite effect.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createPlaybackController } from "../playback/PlaybackController";
import { resolveEffect } from "./AnimationRegistry";
import { createAnimationExecutor, createTask } from "./AnimationExecutor";
import { eventDuration } from "../eventDurations";
import type { BattleEvent } from "../../types";
import type { SpriteEffect } from "../animations/spriteAnimations";

function ev(sequence: number, fields: Partial<BattleEvent>): BattleEvent {
  return {
    type: "",
    actor: null,
    target: null,
    move: null,
    amount: null,
    stat: null,
    delta: null,
    status: null,
    text: "",
    hp_player: null,
    hp_opponent: null,
    max_hp_player: null,
    max_hp_opponent: null,
    name_player: null,
    name_opponent: null,
    species_player: null,
    species_opponent: null,
    stat_player: null,
    stat_opponent: null,
    status_player: null,
    status_opponent: null,
    volatile_status_player: null,
    volatile_status_opponent: null,
    substitute_hp_player: null,
    substitute_hp_opponent: null,
    sequence,
    turn: 1,
    ...fields,
  };
}

const moves = {
  player: [{ name: "thunderbolt", damage_class: "special", move_type: "electric" } as never],
  opponent: [{ name: "scratch", damage_class: "physical", move_type: "normal" } as never],
} as never;

function makeFakeElement() {
  const anims: { finish: () => void; addEventListener: ReturnType<typeof vi.fn> }[] = [];
  let finishCb: (() => void) | null = null;
  return {
    animate: vi.fn(() => {
      const anim = {
        finish: () => finishCb?.(),
        addEventListener: vi.fn((t: string, cb: () => void) => {
          if (t === "finish") finishCb = cb;
        }),
      };
      anims.push(anim);
      return anim;
    }),
    anims,
  } as unknown as HTMLElement & { animate: ReturnType<typeof vi.fn>; anims: typeof anims };
}

describe("playback -> animation integration", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      matchMedia: vi.fn(() => ({ matches: false })),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("replays a turn and resolves the right effect per event, in order", async () => {
    const events = [
      ev(1, { type: "move_hit", actor: "player", target: "opponent", move: "thunderbolt" }),
      ev(2, { type: "damage", actor: "player", target: "opponent", amount: 30 }),
      ev(3, { type: "faint", actor: "opponent" }),
      ev(4, { type: "switch_in", actor: "opponent" }),
    ];

    const enemyEl = makeFakeElement();
    const playerEl = makeFakeElement();
    const executor = createAnimationExecutor();

    // Record the effect each side resolves during replay.
    const effects: string[] = [];
    const controller = createPlaybackController(
      (e) => eventDuration(e.type) * 1000,
      {
        onAdvance: (event) => {
          const e = resolveEffect("opponent", event, moves);
          const p = resolveEffect("player", event, moves);
          if (e.effect !== "none") {
            effects.push(`enemy:${e.effect}`);
            void executor.run(createTask(event, e.effect, eventDuration(event.type) * 1000), {
              actorSide: event.actor,
              targetSide: event.target,
              event,
              attackColor: e.attackColor,
              element: enemyEl,
              direction: -1,
            });
          }
          if (p.effect !== "none") {
            effects.push(`player:${p.effect}`);
            void executor.run(createTask(event, p.effect, eventDuration(event.type) * 1000), {
              actorSide: event.actor,
              targetSide: event.target,
              event,
              attackColor: p.attackColor,
              element: playerEl,
              direction: 1,
            });
          }
        },
        onComplete: () => {},
      }
    );

    controller.play(events, "fast"); // fast drains everything immediately

    expect(effects).toEqual([
      "player:attack-special", // thunderbolt (special) on the attacker (player)
      "enemy:hit", // damage hits the opponent
      "enemy:faint", // opponent faints
      "enemy:enter", // opponent switches in
    ]);
  });
});
