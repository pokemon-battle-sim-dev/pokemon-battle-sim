// Deterministic PRNG for the browser battle engine.
//
// The Python engine uses `random.Random` (Mersenne Twister); the browser engine
// uses a small seeded PRNG (mulberry32). Per the migration decision these are
// intended to be *rule-level* equivalent, not byte-identical: both produce a
// uniform `[0, 1)` stream, but the specific values differ.
//
// For differential/unit tests we do NOT rely on matching the PRNG stream;
// instead `calculateDamage` accepts deterministic overrides, mirroring how the
// Python tests `patch("src.damage.random.random", ...)` to pin outcomes.

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform float in [min, max). */
  uniform(min: number, max: number): number;
  /** Integer in [min, max] inclusive. */
  nextInt(min: number, max: number): number;
}

/** mulberry32: a small, fast, deterministic 32-bit PRNG. */
export function createRng(seed: number): Rng {
  let s = seed >>> 0;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    uniform(min, max) {
      return min + (max - min) * next();
    },
    nextInt(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
  };
}

/** A deterministic override source for tests (mimics Python `patch`). */
export function fixedRng(values: { random: number; uniform: number }): Rng {
  return {
    next() {
      return values.random;
    },
    uniform() {
      return values.uniform;
    },
    nextInt(min, max) {
      return min + Math.floor(values.random * (max - min + 1));
    },
  };
}
