// Animation runtime adapter (Layer contracts → existing playback controller).
//
// Declares that the existing PlaybackController satisfies the AnimationRuntime
// contract (see ../runtime/contracts.ts). This adapter is intentionally thin:
// the playback controller already provides ordered event processing, queue
// management, completion, skip, fast-forward, error recovery and dedupe. It maps
// the runtime contract's method names onto those existing methods so the Phase 3
// local engine can depend on the contract instead of the concrete controller.

import type { AnimationRuntime } from "../runtime/contracts";
import type { PlaybackController } from "../playback/PlaybackTypes";

export function createAnimationRuntime(
  controller: PlaybackController
): AnimationRuntime {
  return {
    enqueue(events) {
      // The runtime contract treats enqueue as "play this batch now": each call
      // is a fresh ordered batch (e.g. one turn's events), so it replaces the
      // current queue and starts normal-paced playback. Dedupe/ordering are the
      // controller's responsibility internally.
      controller.play(events, "normal");
    },
    fastForward() {
      controller.fastForward();
    },
    reset() {
      controller.reset();
    },
  };
}
