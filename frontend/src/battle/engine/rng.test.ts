// Unit tests for the deterministic PRNG used by the browser battle engine.

import { describe, it, expect } from "vitest";
import { createRng, fixedRng } from "./rng";

describe("createRng", () => {
  it("produces the same stream for the same seed", () => {
    const a = createRng(123456);
    const b = createRng(123456);
    const first = Array.from({ length: 25 }, () => a.next());
    const second = Array.from({ length: 25 }, () => b.next());
    expect(second).toEqual(first);
  });

  it("normalizes seeds to unsigned 32-bit integers", () => {
    const negative = createRng(-1);
    const unsigned = createRng(0xffffffff);
    expect(Array.from({ length: 5 }, () => negative.next())).toEqual(
      Array.from({ length: 5 }, () => unsigned.next())
    );
    expect(createRng(1.9).next()).toBe(createRng(1).next());
  });

  it("produces different streams for different seeds", () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });

  it("next() stays within [0, 1)", () => {
    const rng = createRng(42);
    for (let i = 0; i < 2000; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("uniform() maps into [min, max) and scales by the next value", () => {
    const rng = createRng(7);
    for (let i = 0; i < 500; i += 1) {
      const value = rng.uniform(-3, 5);
      expect(value).toBeGreaterThanOrEqual(-3);
      expect(value).toBeLessThan(5);
    }
    const spy = fixedRng({ random: 0.25, uniform: 0.75 });
    expect(spy.uniform(10, 20)).toBe(0.75);
    expect(spy.uniform(0, 1)).toBe(0.75);
  });

  it("nextInt() is inclusive on both ends and reaches every integer", () => {
    const rng = createRng(99);
    const seen = new Set<number>();
    for (let i = 0; i < 600; i += 1) {
      const value = rng.nextInt(3, 5);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(3);
      expect(value).toBeLessThanOrEqual(5);
      seen.add(value);
    }
    expect([...seen].sort()).toEqual([3, 4, 5]);
  });

  it("nextInt(min, min) always returns min", () => {
    const rng = createRng(5);
    for (let i = 0; i < 20; i += 1) {
      expect(rng.nextInt(4, 4)).toBe(4);
    }
  });
});

describe("fixedRng", () => {
  it("returns the pinned next/uniform values", () => {
    const rng = fixedRng({ random: 0.25, uniform: 0.7 });
    expect(rng.next()).toBe(0.25);
    expect(rng.uniform(0, 1)).toBe(0.7);
    expect(rng.uniform(100, 200)).toBe(0.7);
  });

  it("derives nextInt from the pinned random value", () => {
    expect(fixedRng({ random: 0, uniform: 0 }).nextInt(1, 6)).toBe(1);
    expect(fixedRng({ random: 0.25, uniform: 0 }).nextInt(0, 9)).toBe(2);
    expect(fixedRng({ random: 0.999999, uniform: 0 }).nextInt(1, 6)).toBe(6);
    expect(fixedRng({ random: 0.5, uniform: 0 }).nextInt(5, 5)).toBe(5);
  });
});
