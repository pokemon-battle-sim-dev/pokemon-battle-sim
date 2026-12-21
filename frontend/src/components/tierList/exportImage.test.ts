import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canvasToPngBlob,
  downloadPosterPng,
  renderTierListPoster,
  type PosterEntry,
  type TierListPosterData,
} from "./exportImage";
import { TIER_COLORS } from "./tierListModel";

afterEach(() => {
  vi.unstubAllGlobals();
});

class MockContext {
  fillStyle = "";
  font = "";
  textBaseline = "";
  textAlign = "";
  globalAlpha = 1;
  fills: string[] = [];
  rectFills: string[] = [];
  texts: Array<{ text: string; x: number; y: number }> = [];
  maxWidths: Array<number | undefined> = [];
  arcs = 0;
  rects = 0;

  beginPath() {
    // no-op
  }
  moveTo() {
    // no-op
  }
  arcTo() {
    // no-op
  }
  closePath() {
    // no-op
  }
  save() {
    // no-op
  }
  restore() {
    // no-op
  }
  fill() {
    this.fills.push(this.fillStyle);
  }
  arc() {
    this.arcs += 1;
  }
  fillRect() {
    this.rects += 1;
    this.rectFills.push(this.fillStyle);
  }
  fillText(text: string, x: number, y: number, maxWidth?: number) {
    this.texts.push({ text, x, y });
    this.maxWidths.push(maxWidth);
  }
  measureText(text: string) {
    return { width: text.length * 10 };
  }
}

function makeHarness() {
  const ctx = new MockContext();
  const calls: Array<{ width: number; height: number }> = [];
  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  };
  const createCanvas = (width: number, height: number) => {
    calls.push({ width, height });
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as HTMLCanvasElement;
  };
  return { ctx, calls, canvas, createCanvas };
}

const pikachu: PosterEntry = {
  key: "pikachu",
  name: "Pikachu",
  types: ["electric"],
};
const charizard: PosterEntry = {
  key: "charizard",
  name: "Charizard",
  types: ["fire", "flying"],
};
const bulbasaur: PosterEntry = {
  key: "bulbasaur",
  name: "Bulbasaur",
  types: ["grass", "poison"],
};

function sampleData(overrides: Partial<TierListPosterData> = {}): TierListPosterData {
  return {
    title: "Daily Tier List — Starters",
    subtitle: "Rank them. Defend your picks.",
    meta: "2026-01-01 · 12 Pokémon",
    footer: "Built at pokemon-battle-sim",
    emptyLabel: "Nothing ranked here yet",
    rows: { S: [pikachu, charizard], A: [], B: [bulbasaur], C: [], D: [] },
    ...overrides,
  };
}

describe("renderTierListPoster", () => {
  it("draws a fixed-width poster with all five tiers, picks and type dots", () => {
    const { ctx, calls, canvas, createCanvas } = makeHarness();
    const result = renderTierListPoster(sampleData(), { createCanvas });

    expect(result).toBe(canvas);
    expect(calls[0]).toEqual({ width: 1200, height: 320 });
    expect(canvas.width).toBe(1200);
    // 206 header + five 100px minimum rows + four 14px gaps + 88 footer.
    expect(canvas.height).toBe(850);

    const texts = ctx.texts.map((entry) => entry.text);
    expect(texts).toContain("Pikachu");
    expect(texts).toContain("Charizard");
    expect(texts).toContain("Bulbasaur");
    expect(texts).toContain("Daily Tier List — Starters");
    expect(texts).toContain("Rank them. Defend your picks.");
    expect(texts).toContain("2026-01-01 · 12 Pokémon");
    expect(texts).toContain("Built at pokemon-battle-sim");
    expect(texts.filter((text) => text === "Nothing ranked here yet")).toHaveLength(3);
    for (const tier of ["S", "A", "B", "C", "D"]) {
      expect(texts).toContain(tier);
    }

    // Two header glow arcs, plus Pikachu's one type, Charizard's two and Bulbasaur's two.
    expect(ctx.arcs).toBe(2 + 1 + 2 + 2);
    expect(ctx.fills).toContain(TIER_COLORS.S);
    expect(ctx.fills).toContain(TIER_COLORS.B);
    expect(ctx.rectFills).toContain("#110b23");
    expect(ctx.rects).toBeGreaterThan(0);
  });

  it("grows the canvas when a tier needs more than one line and shrinks labels to fit", () => {
    const many: PosterEntry[] = Array.from({ length: 70 }, (_, index) => ({
      key: `species-${index}`,
      name: `Longspeciesname ${index}`,
      types: ["water", "ground", "fire"],
    }));
    const { ctx, canvas, createCanvas } = makeHarness();
    renderTierListPoster(
      sampleData({
        title: "A very long title that must fit inside the poster width",
        rows: { S: many, A: [], B: [], C: [], D: [] },
      }),
      { createCanvas }
    );

    expect(canvas.width).toBe(1200);
    expect(canvas.height).toBeGreaterThan(850);
    // Chip text is emitted once per card; dots are capped at two per card.
    expect(ctx.texts.filter((entry) => entry.text.startsWith("Longspeciesname"))).toHaveLength(70);
    // Two header glow arcs, plus two displayed type dots per chip.
    expect(ctx.arcs).toBe(2 + 70 * 2);
    const titleIndex = ctx.texts.findIndex((entry) =>
      entry.text.startsWith("A very long title")
    );
    expect(titleIndex).toBeGreaterThanOrEqual(0);
    expect(ctx.maxWidths[titleIndex]).toBe(1200 - 56 * 2 - 130);
    expect(ctx.fillStyle).toBeDefined();
  });

  it("throws when a 2D context cannot be acquired", () => {
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(() =>
      renderTierListPoster(sampleData(), { createCanvas: () => canvas })
    ).toThrow("2D canvas context is unavailable");
  });
});

describe("PNG conversion and download", () => {
  it("resolves the PNG blob from canvas.toBlob", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const toBlob = vi.fn((callback: BlobCallback, type?: string) => {
      expect(type).toBe("image/png");
      callback(blob);
    });
    const canvas = { toBlob } as unknown as HTMLCanvasElement;

    await expect(canvasToPngBlob(canvas)).resolves.toBe(blob);
    expect(toBlob).toHaveBeenCalledOnce();
  });

  it("rejects when the browser cannot encode a PNG", async () => {
    const canvas = {
      toBlob: (callback: BlobCallback) => callback(null),
    } as unknown as HTMLCanvasElement;
    await expect(canvasToPngBlob(canvas)).rejects.toThrow(
      "The browser could not encode the poster as PNG"
    );
  });

  it("clicks a temporary download link and revokes its object URL", async () => {
    const events: string[] = [];
    const blob = new Blob(["png"], { type: "image/png" });
    const anchor = {
      href: "",
      download: "",
      rel: "",
      click: vi.fn(() => events.push("click")),
      remove: vi.fn(() => events.push("remove")),
    };
    const createElement = vi.fn(() => anchor);
    vi.stubGlobal("document", {
      createElement,
      body: { appendChild: vi.fn(() => events.push("append")) },
    });
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => "blob:poster"),
      revokeObjectURL,
    });
    vi.stubGlobal("window", {
      setTimeout: (callback: () => void) => {
        events.push("timeout");
        callback();
        return 1;
      },
    });
    const canvas = {
      toBlob: (callback: BlobCallback) => callback(blob),
    } as unknown as HTMLCanvasElement;

    await downloadPosterPng(canvas, "pokemon-tier-list-free-2026-01-01.png");

    expect(createElement).toHaveBeenCalledWith("a");
    expect(anchor.href).toBe("blob:poster");
    expect(anchor.download).toBe("pokemon-tier-list-free-2026-01-01.png");
    expect(anchor.rel).toBe("noopener");
    expect(events).toEqual(["append", "click", "remove", "timeout"]);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:poster");
  });
});
