import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createAnimationExecutor,
  createTask,
} from "./AnimationExecutor";
import type { AnimationContext } from "./AnimationContext";
import type { BattleEvent } from "../../types";
import type { SpriteEffect } from "../animations/spriteAnimations";

function ev(sequence = 1, type = "damage"): BattleEvent {
  return {
    type,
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
    turn: 0,
  };
}

interface FakeAnim {
  finish: () => void;
  cancel: () => void;
  addEventListener: ReturnType<typeof vi.fn>;
  finished: Promise<unknown>;
  cancelCalls: number;
}

function makeFakeElement() {
  let finishCb: (() => void) | null = null;
  let cancelCb: (() => void) | null = null;
  const anims: FakeAnim[] = [];
  const element = {
    animate: vi.fn(() => {
      const anim: FakeAnim = {
        finish: () => finishCb?.(),
        cancel: () => {
          anim.cancelCalls++;
          cancelCb?.();
        },
        addEventListener: vi.fn((type: string, cb: () => void) => {
          if (type === "finish") finishCb = cb;
          if (type === "cancel") cancelCb = cb;
        }),
        finished: Promise.resolve(),
        cancelCalls: 0,
      };
      anims.push(anim);
      return anim;
    }),
    getAnimations: vi.fn(() => anims),
  };
  return element as unknown as HTMLElement & { animate: ReturnType<typeof vi.fn> };
}

function makeContext(element: HTMLElement | null, effect: SpriteEffect): AnimationContext {
  return {
    actorSide: "opponent",
    targetSide: "player",
    event: ev(1),
    attackColor: null,
    element,
    direction: -1,
  };
}

describe("AnimationExecutor", () => {
  beforeEach(() => {
    vi.stubGlobal("window", {
      matchMedia: vi.fn(() => ({ matches: false })),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolves immediately for a null element (missing sprite does not block)", async () => {
    const executor = createAnimationExecutor();
    const task = createTask(ev(1, "damage"), "hit", 700);
    await expect(executor.run(task, makeContext(null, "hit"))).resolves.toBeUndefined();
  });

  it("resolves immediately for an effect with no motion (none)", async () => {
    const executor = createAnimationExecutor();
    const task = createTask(ev(1, "heal"), "none", 600);
    await expect(executor.run(task, makeContext(makeFakeElement(), "none"))).resolves.toBeUndefined();
  });

  it("skips motion under prefers-reduced-motion", async () => {
    vi.stubGlobal("window", {
      matchMedia: vi.fn(() => ({ matches: true })),
    });
    const element = makeFakeElement();
    const executor = createAnimationExecutor();
    const task = createTask(ev(1, "damage"), "hit", 700);
    await executor.run(task, makeContext(element, "hit"));
    expect(element.animate).not.toHaveBeenCalled();
  });

  it("reports completion when the animation finishes", async () => {
    const element = makeFakeElement();
    const executor = createAnimationExecutor();
    const task = createTask(ev(1, "damage"), "hit", 700);
    let resolved = false;
    const p = executor.run(task, makeContext(element, "hit")).then(() => {
      resolved = true;
    });
    // Trigger the finish listener synchronously via the fake.
    element.animate.mock.results[0]?.value?.finish?.();
    await p;
    expect(resolved).toBe(true);
  });

  it("resolves when the animation is cancelled", async () => {
    const element = makeFakeElement();
    const executor = createAnimationExecutor();
    const task = createTask(ev(1, "damage"), "hit", 700);
    const p = executor.run(task, makeContext(element, "hit"));
    element.animate.mock.results[0]?.value?.cancel?.();
    await expect(p).resolves.toBeUndefined();
  });

  it("does not reject when execute throws", async () => {
    const executor = createAnimationExecutor();
    const badTask = {
      id: "anim-bad",
      event: ev(1),
      effect: "hit" as SpriteEffect,
      duration: 700,
      execute: () => {
        throw new Error("boom");
      },
      cancel: () => {},
    };
    await expect(executor.run(badTask, makeContext(null, "hit"))).resolves.toBeUndefined();
  });

  it("cancelTask cancels running animations on an element", () => {
    const element = makeFakeElement();
    const executor = createAnimationExecutor();
    executor.cancelTask(element);
    expect(element.getAnimations).toHaveBeenCalled();
  });

  it("repeated events retrigger the animation (fresh animate call each time)", async () => {
    const element = makeFakeElement();
    const executor = createAnimationExecutor();
    const t1 = createTask(ev(1, "damage"), "hit", 700);
    const t2 = createTask(ev(2, "damage"), "hit", 700);

    // Start the first run, let its finish fire, then start the second.
    const p1 = executor.run(t1, makeContext(element, "hit"));
    element.animate.mock.results[0]?.value?.finish?.();
    await p1;

    const p2 = executor.run(t2, makeContext(element, "hit"));
    element.animate.mock.results[1]?.value?.finish?.();
    await p2;

    expect(element.animate).toHaveBeenCalledTimes(2);
  });
});
