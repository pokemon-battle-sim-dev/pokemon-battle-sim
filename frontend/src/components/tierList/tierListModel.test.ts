import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PokedexCatalog } from "../../types";
import {
  DAILY_THEMES,
  MAX_FREE_BOARD_SIZE,
  TIER_IDS,
  addToFreePool,
  boardStorageKey,
  countRanked,
  decodeBoardPayload,
  emptyBoard,
  encodeBoardPayload,
  formatSpeciesName,
  freeBoardSize,
  getDailyDateKey,
  getDailyTheme,
  getThemeById,
  initialBoardForTheme,
  placeKey,
  posterFilename,
  removeFromPool,
  resetBoard,
  sanitizeBoard,
  searchSpeciesKeys,
  themeSpecies,
  unrankKey,
  type DailyTheme,
  type TierBoard,
} from "./tierListModel";

const allKeys = [
  "bulbasaur",
  "charmander",
  "squirtle",
  "pikachu",
  "eevee",
  "mewtwo",
  "ho-oh",
  "tyranitar",
];

const fakeCatalog = {
  names: allKeys,
  pokemon: Object.fromEntries(
    allKeys.map((key, index) => [
      key,
      { id: index + 1, name: key, types: ["normal"], stats: {} },
    ])
  ),
  moves: {},
  type_chart: {},
  missing_pokemon: [],
  missing_moves: [],
} as unknown as PokedexCatalog;

const miniTheme: DailyTheme = {
  id: "mini",
  species: ["bulbasaur", "charmander", "squirtle", "pikachu"],
};

function boardOf(
  rows: Partial<TierBoard["rows"]>,
  pool: string[] = []
): TierBoard {
  return {
    rows: { S: [], A: [], B: [], C: [], D: [], ...rows },
    pool,
  };
}

describe("daily themes", () => {
  it("ships six distinct themes whose species all exist in the production catalog", () => {
    const production = JSON.parse(
      readFileSync(
        new URL("../../../public/data/catalog.json", import.meta.url),
        "utf8"
      )
    ) as PokedexCatalog;

    expect(DAILY_THEMES.map((theme) => theme.id)).toEqual([
      "starters",
      "boxLegends",
      "eeveelutions",
      "pseudoLegends",
      "typeFavorites",
      "battleAces",
    ]);
    for (const theme of DAILY_THEMES) {
      expect(theme.species.length).toBeGreaterThanOrEqual(6);
      expect(new Set(theme.species).size).toBe(theme.species.length);
      const missing = theme.species.filter((key) => !production.pokemon[key]);
      expect(missing, theme.id).toEqual([]);
    }
  });

  it("rotates once per UTC day and wraps every six days", () => {
    const dayOne = new Date("2026-01-01T00:00:00.000Z");
    const sameDayLate = new Date("2026-01-01T23:59:59.000Z");
    const dayTwo = new Date("2026-01-02T00:00:01.000Z");
    const daySeven = new Date("2026-01-07T12:00:00.000Z");

    expect(getDailyTheme(dayOne)).toBe(DAILY_THEMES[0]);
    expect(getDailyTheme(sameDayLate)).toBe(DAILY_THEMES[0]);
    expect(getDailyTheme(dayTwo)).toBe(DAILY_THEMES[1]);
    expect(getDailyTheme(daySeven)).toBe(getDailyTheme(dayOne));
    expect(getDailyDateKey(dayTwo)).toBe("2026-01-02");
    expect(getDailyDateKey(new Date("2026-01-02T23:59:59.000Z"))).toBe(
      "2026-01-02"
    );
  });

  it("looks up themes and only returns catalog-backed pool members", () => {
    expect(getThemeById("boxLegends")?.id).toBe("boxLegends");
    expect(getThemeById("missing")).toBeNull();
    expect(getThemeById(null)).toBeNull();
    expect(themeSpecies(miniTheme, fakeCatalog)).toEqual(miniTheme.species);
    expect(
      themeSpecies(
        { id: "partial", species: ["bulbasaur", "missingno", "pikachu"] },
        fakeCatalog
      )
    ).toEqual(["bulbasaur", "pikachu"]);
  });
});

describe("board mutations", () => {
  it("places, moves, unranks and resets without duplicates or lost Pokémon", () => {
    let board = initialBoardForTheme(fakeCatalog, miniTheme);
    expect(board).toEqual({
      rows: { S: [], A: [], B: [], C: [], D: [] },
      pool: ["bulbasaur", "charmander", "squirtle", "pikachu"],
    });

    board = placeKey(board, "pikachu", "S");
    board = placeKey(board, "charmander", "S");
    expect(board.rows.S).toEqual(["pikachu", "charmander"]);
    expect(board.pool).toEqual(["bulbasaur", "squirtle"]);

    board = placeKey(board, "pikachu", "A");
    expect(board.rows.S).toEqual(["charmander"]);
    expect(board.rows.A).toEqual(["pikachu"]);

    board = unrankKey(board, "charmander");
    expect(board.rows.S).toEqual([]);
    expect(board.pool).toContain("charmander");
    expect(new Set(board.pool).size).toBe(board.pool.length);

    board = placeKey(board, "squirtle", "D");
    const reset = resetBoard(board);
    expect(countRanked(reset.rows)).toBe(0);
    expect(reset.pool.slice().sort()).toEqual(
      ["bulbasaur", "charmander", "pikachu", "squirtle"].sort()
    );
  });

  it("leaves the original board untouched", () => {
    const board = boardOf({ S: ["pikachu"] }, ["bulbasaur"]);
    const snapshot = JSON.stringify(board);
    placeKey(board, "pikachu", "A");
    unrankKey(board, "pikachu");
    resetBoard(board);
    addToFreePool(board, "eevee");
    removeFromPool(board, "bulbasaur");
    expect(JSON.stringify(board)).toBe(snapshot);
  });
});

describe("free board limits and search", () => {
  it("adds each species once and stops at the 30-card cap", () => {
    let board = emptyBoard();
    board = addToFreePool(board, "pikachu");
    expect(addToFreePool(board, "pikachu")).toBe(board);

    const wideCatalog = {
      ...fakeCatalog,
      pokemon: Object.fromEntries(
        Array.from({ length: 35 }, (_, index) => [
          `species-${index}`,
          { id: index + 1, name: `species-${index}`, types: ["normal"], stats: {} },
        ])
      ),
    } as unknown as PokedexCatalog;
    let full = emptyBoard();
    for (let index = 0; index < 35; index += 1) {
      full = addToFreePool(full, `species-${index}`);
    }
    expect(freeBoardSize(full)).toBe(MAX_FREE_BOARD_SIZE);
    expect(full.pool[0]).toBe("species-0");
    expect(full.pool).not.toContain("species-30");

    // A ranked card still consumes one of the 30 slots.
    const rankedFull = placeKey(full, "species-0", "S");
    expect(addToFreePool(rankedFull, "species-30")).toBe(rankedFull);
    expect(freeBoardSize(rankedFull)).toBe(MAX_FREE_BOARD_SIZE);

    const removed = removeFromPool(board, "pikachu");
    expect(removed.pool).toEqual([]);
    expect(addToFreePool(removed, "species-30").pool).toEqual(["species-30"]);
    expect(wideCatalog.pokemon["species-30"]).toBeDefined();
  });

  it("searches by slug and display name, excludes picks and caps results", () => {
    const keys = [
      "bulbasaur",
      "charmander",
      "charizard",
      "charcadet",
      "pikachu",
      "raichu",
      "ho-oh",
      "mewtwo",
    ];
    expect(searchSpeciesKeys(keys, "  CHAR ", new Set(), 2)).toEqual([
      "charmander",
      "charizard",
    ]);
    expect(searchSpeciesKeys(keys, "char", new Set(["charmander"]))).toEqual([
      "charizard",
      "charcadet",
    ]);
    expect(searchSpeciesKeys(keys, "ho oh", new Set())).toEqual(["ho-oh"]);
    expect(searchSpeciesKeys(keys, "   ", new Set())).toEqual([]);
    expect(searchSpeciesKeys(keys, "zzz", new Set())).toEqual([]);
    expect(formatSpeciesName("ho-oh")).toBe("Ho Oh");
  });
});

describe("sanitizing persisted and shared boards", () => {
  it("rejects structurally invalid data", () => {
    for (const raw of [
      null,
      "board",
      [],
      {},
      { rows: { S: [] }, pool: "pikachu" },
    ]) {
      expect(sanitizeBoard(raw, fakeCatalog, "daily", miniTheme)).toBeNull();
      expect(sanitizeBoard(raw, fakeCatalog, "free", null)).toBeNull();
    }
  });

  it("daily mode keeps only theme members, dedupes rows, and rebuilds the pool", () => {
    const raw = {
      rows: {
        S: ["pikachu", "pikachu", "mewtwo", 7],
        A: ["charmander", "pikachu", "bulbasaur"],
        B: null,
        C: "eevee",
        D: ["squirtle"],
      },
      pool: ["eevee", "mewtwo", "bulbasaur"],
      extra: "ignored",
    };
    expect(sanitizeBoard(raw, fakeCatalog, "daily", miniTheme)).toEqual({
      rows: {
        S: ["pikachu"],
        A: ["charmander", "bulbasaur"],
        B: [],
        C: [],
        D: ["squirtle"],
      },
      pool: [],
    });

    const partial = sanitizeBoard(
      { rows: { S: ["charmander"] }, pool: [] },
      fakeCatalog,
      "daily",
      miniTheme
    );
    expect(partial?.pool).toEqual(["bulbasaur", "squirtle", "pikachu"]);
  });

  it("free mode drops unknown, duplicate and over-cap entries", () => {
    const clean = sanitizeBoard(
      {
        rows: { S: ["pikachu", "missingno"], A: ["pikachu", "eevee"] },
        pool: ["pikachu", "bulbasaur", "bulbasaur", "unknown"],
      },
      fakeCatalog,
      "free",
      null
    );
    expect(clean).toEqual({
      rows: { S: ["pikachu"], A: ["eevee"], B: [], C: [], D: [] },
      pool: ["bulbasaur"],
    });

    const manyKeys = Array.from({ length: 40 }, (_, index) => `species-${index}`);
    const hugeCatalog = {
      ...fakeCatalog,
      pokemon: Object.fromEntries(
        manyKeys.map((key, index) => [
          key,
          { id: index + 1, name: key, types: ["normal"], stats: {} },
        ])
      ),
    } as unknown as PokedexCatalog;
    const capped = sanitizeBoard(
      {
        rows: { S: manyKeys.slice(0, 25), A: manyKeys.slice(25, 35) },
        pool: manyKeys.slice(30, 40),
      },
      hugeCatalog,
      "free",
      null
    );
    expect(capped).not.toBeNull();
    expect(countRanked(capped!.rows)).toBe(MAX_FREE_BOARD_SIZE);
    expect(capped!.pool).toEqual([]);
    expect(new Set([...capped!.rows.S, ...capped!.rows.A, ...capped!.pool]).size).toBe(
      MAX_FREE_BOARD_SIZE
    );
  });
});

describe("share payloads, storage keys and filenames", () => {
  it("round-trips a ranked daily snapshot without leaking the pool order", () => {
    const board = boardOf(
      { S: ["pikachu", "charmander"], A: ["squirtle"], D: ["bulbasaur"] },
      []
    );
    const encoded = encodeBoardPayload({
      mode: "daily",
      themeId: "starters",
      board,
    });
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeBoardPayload(encoded)).toEqual({
      v: 1,
      mode: "daily",
      themeId: "starters",
      rows: board.rows,
      pool: [],
    });
  });

  it("round-trips a free board and keeps the optional theme out", () => {
    const board = boardOf({ B: ["eevee"] }, ["bulbasaur", "pikachu"]);
    const encoded = encodeBoardPayload({ mode: "free", board });
    const decoded = decodeBoardPayload(encoded);
    expect(decoded).toEqual({
      v: 1,
      mode: "free",
      rows: board.rows,
      pool: board.pool,
    });
  });

  it("rejects malformed, wrong-version and wrongly typed payloads", () => {
    const encodeRaw = (value: unknown) =>
      Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
    expect(decodeBoardPayload(null)).toBeNull();
    expect(decodeBoardPayload("")).toBeNull();
    expect(decodeBoardPayload("not-valid-base64!")).toBeNull();
    expect(decodeBoardPayload("aGVsbG8")).toBeNull();
    expect(decodeBoardPayload(encodeRaw({ v: 2, mode: "free", rows: emptyBoard().rows, pool: [] }))).toBeNull();
    expect(
      decodeBoardPayload(
        encodeRaw({ v: 1, mode: "other", rows: emptyBoard().rows, pool: [] })
      )
    ).toBeNull();
    expect(
      decodeBoardPayload(
        encodeRaw({ v: 1, mode: "free", rows: { ...emptyBoard().rows, S: [1] }, pool: [] })
      )
    ).toBeNull();
    expect(
      decodeBoardPayload(
        encodeRaw({ v: 1, mode: "free", rows: { S: [] }, pool: [] })
      )
    ).toBeNull();
    expect(
      decodeBoardPayload(
        encodeRaw({ v: 1, mode: "free", rows: emptyBoard().rows, pool: [3] })
      )
    ).toBeNull();
  });

  it("namespaces daily saves by date and theme and free saves under one key", () => {
    expect(boardStorageKey("daily", "2026-02-03", "starters")).toBe(
      "pokemon-battle:tier-list:v1:daily:2026-02-03:starters"
    );
    expect(boardStorageKey("daily", "2026-02-04", "starters")).not.toBe(
      boardStorageKey("daily", "2026-02-03", "starters")
    );
    expect(boardStorageKey("free", "2026-02-03", null)).toBe(
      "pokemon-battle:tier-list:v1:free"
    );
    expect(posterFilename("daily", "2026-02-03", "starters")).toBe(
      "pokemon-tier-list-starters-2026-02-03.png"
    );
    expect(posterFilename("free", "2026-02-03", null)).toBe(
      "pokemon-tier-list-free-2026-02-03.png"
    );
  });
});

describe("tier structure", () => {
  it("has five ordered tiers and counts every row", () => {
    expect(TIER_IDS).toEqual(["S", "A", "B", "C", "D"]);
    const board = boardOf(
      { S: ["pikachu", "eevee"], A: ["bulbasaur"], B: [], C: ["charmander"], D: ["squirtle"] }
    );
    expect(countRanked(board.rows)).toBe(5);
    expect(freeBoardSize(board)).toBe(5);
    expect(countRanked(emptyBoard().rows)).toBe(0);
  });
});
