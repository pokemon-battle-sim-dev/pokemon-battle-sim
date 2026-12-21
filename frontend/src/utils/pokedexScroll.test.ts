import { describe, expect, it } from "vitest";
import {
  POKEDEX_BACK_TO_TOP_MIN_SCROLL,
  pokedexScrollBehavior,
  shouldShowPokedexBackToTop,
} from "./pokedexScroll";

const base = { viewportTop: 54, viewportHeight: 790, movesTop: 900 };

describe("shouldShowPokedexBackToTop", () => {
  it("stays hidden at the top even when the moves section is already near the reading position", () => {
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 0, movesTop: 300 })).toBe(false);
  });

  it("stays hidden while scrolling before the moves section reaches the reveal line", () => {
    expect(
      shouldShowPokedexBackToTop({ ...base, scrollTop: POKEDEX_BACK_TO_TOP_MIN_SCROLL + 10, movesTop: 800 })
    ).toBe(false);
  });

  it("appears once scrolled down and the moves section reaches the reveal line", () => {
    // reveal line = 54 + 790 * 0.5 = 449
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 460, movesTop: 449 })).toBe(true);
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 460, movesTop: 448.9 })).toBe(true);
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 460, movesTop: 449.1 })).toBe(false);
  });

  it("stays visible deeper in the move list or when the section has scrolled past", () => {
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 1200, movesTop: -250 })).toBe(true);
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 5000, movesTop: -4000 })).toBe(true);
  });

  it("hides again after returning near the top", () => {
    expect(
      shouldShowPokedexBackToTop({
        ...base,
        scrollTop: POKEDEX_BACK_TO_TOP_MIN_SCROLL - 1,
        movesTop: 120,
      })
    ).toBe(false);
  });

  it("rejects invalid or collapsed viewport metrics", () => {
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 400, movesTop: Number.NaN })).toBe(false);
    expect(shouldShowPokedexBackToTop({ ...base, scrollTop: 400, movesTop: 100, viewportHeight: 0 })).toBe(false);
  });
});

describe("pokedexScrollBehavior", () => {
  it("uses smooth scrolling normally and instant scrolling for reduced motion", () => {
    expect(pokedexScrollBehavior(false)).toBe("smooth");
    expect(pokedexScrollBehavior(true)).toBe("auto");
  });
});
