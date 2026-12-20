import { beforeAll, describe, expect, it } from "vitest";
import { TYPE_CHART } from "../battle/engine/typeChart";
import i18n from "../i18n";
import {
  ALL_TYPES,
  filterAndSortSpecies,
  hpColor,
  MOVE_TYPE_COLORS,
  moveClassName,
  newId,
  STAT_STAGE_KEYS,
  statusLabel,
  statusMeta,
  statName,
  terrainName,
  titleCase,
  typeColor,
  typeMatchups,
  typeName,
  eventText,
  visibleVolatileStatuses,
  volatileStatusMeta,
  weatherName,
} from "./format";

beforeAll(async () => {
  if (!i18n.isInitialized) {
    await new Promise<void>((resolve) => i18n.on("initialized", () => resolve()));
  }
  await i18n.changeLanguage("en");
});

describe("text helpers", () => {
  it("titleCase turns hyphenated ids into words", () => {
    expect(titleCase("fire")).toBe("Fire");
    expect(titleCase("special-attack")).toBe("Special Attack");
    expect(titleCase("u-turn")).toBe("U Turn");
    expect(titleCase("battle-armor")).toBe("Battle Armor");
    expect(titleCase("")).toBe("");
  });

  it("localizes types with a title-cased fallback for unknown keys", () => {
    expect(typeName("fire")).toBe("Fire");
    expect(typeName("electric")).toBe("Electric");
    expect(typeName("made-up-type")).toBe("Made Up Type");
    for (const type of ALL_TYPES) {
      expect(typeName(type), type).not.toBe(`type.${type}`);
    }
  });

  it("normalizes PokéAPI stat keys to the UI stat names", () => {
    expect(statName("attack")).toBe("Attack");
    expect(statName("defense")).toBe("Defense");
    expect(statName("special-attack")).toBe("Sp. Atk");
    expect(statName("special-defense")).toBe("Sp. Def");
    expect(statName("speed")).toBe("Speed");
    expect(statName("sp_attack")).toBe("Sp. Atk");
    expect(statName("some-stat")).toBe("Some Stat");
  });

  it("labels move damage classes", () => {
    expect(moveClassName("physical")).toBe("Physical");
    expect(moveClassName("special")).toBe("Special");
    expect(moveClassName("status")).toBe("Status");
    expect(moveClassName("weird-class")).toBe("Weird Class");
  });

  it("localizes weather, terrain and status names", () => {
    expect(weatherName("rain")).toBe("Rain");
    expect(weatherName("sun")).toBe("Harsh Sunlight");
    expect(weatherName("sandstorm")).toBe("Sandstorm");
    expect(weatherName("snow")).toBe("Snow");
    expect(weatherName("unknown-weather")).toBe("unknown-weather");
    expect(terrainName("electric")).toBe("Electric Terrain");
    expect(terrainName("grassy")).toBe("Grassy Terrain");
    expect(terrainName("psychic")).toBe("Psychic Terrain");
    expect(terrainName("unknown-terrain")).toBe("unknown-terrain");
    expect(statusLabel("burn")).toBe("Burn");
    expect(statusLabel("badly-poison")).toBe("Badly Poisoned");
    expect(statusLabel("paralysis")).toBe("Paralysis");
    expect(statusLabel("sleep")).toBe("Asleep");
    expect(statusLabel("freeze")).toBe("Frozen");
    expect(statusLabel("unknown-status")).toBe("unknown-status");
  });
});

describe("statusMeta", () => {
  it("returns null for no status", () => {
    expect(statusMeta(null)).toBeNull();
    expect(statusMeta("")).toBeNull();
  });

  it.each([
    ["burn", "Burn", "BRN", "#e8853b"],
    ["poison", "Poison", "PSN", "#9a62b3"],
    ["badly-poison", "Badly Poisoned", "PSN", "#9a62b3"],
    ["paralysis", "Paralysis", "PAR", "#d6a91d"],
    ["sleep", "Asleep", "SLP", "#8a8f98"],
    ["freeze", "Frozen", "FRZ", "#56aeb2"],
  ])("primary status %s → %s/%s/%s", (status, label, abbr, color) => {
    expect(statusMeta(status)).toEqual({ label, abbr, color });
  });

  it("falls back to an upper-cased abbreviation and neutral color for unknown statuses", () => {
    expect(statusMeta("drowsy")).toEqual({ label: "drowsy", abbr: "DROWSY", color: "#8a8f98" });
  });
});

describe("volatile statuses", () => {
  const expected: [string, string, string, string][] = [
    ["confusion", "Confused", "CNF", "#cf5e89"],
    ["leech-seed", "Leech Seed", "SEED", "#55a66b"],
    ["taunt", "Taunt", "TAUNT", "#c45151"],
    ["torment", "Torment", "TORM", "#c45151"],
    ["curse", "Curse", "CURSE", "#7564a8"],
    ["flinch", "Flinch", "FLINCH", "#d6a91d"],
    ["ingrain", "Ingrain", "ROOT", "#55a66b"],
    ["perish-song", "Perish Song", "PERISH", "#7564a8"],
    ["imprison", "Imprison", "IMP", "#5f5e68"],
    ["protect", "Protect", "PROT", "#8a8f98"],
    ["substitute", "Substitute", "SUB", "#7d8a9c"],
  ];

  it("maps every tracked volatile status to its chip meta", () => {
    for (const [status, label, abbr, color] of expected) {
      expect(volatileStatusMeta(status), status).toEqual({ label, abbr, color });
    }
    expect(expected).toHaveLength(11);
  });

  it("falls back for untracked volatile statuses", () => {
    expect(volatileStatusMeta("mystery")).toEqual({ label: "mystery", abbr: "MYSTERY", color: "#8a8f98" });
  });

  it("lists visible volatile statuses in a stable display order, dropping zero/unknown entries", () => {
    const volatile = {
      taunt: 2,
      confusion: 1,
      protect: 0,
      curse: -1,
      imprison: 3,
      "made-up": 5,
    } as Record<string, number>;
    expect(visibleVolatileStatuses(volatile)).toEqual(["confusion", "taunt", "imprison"]);
    // Order is independent of the insertion order of the input object.
    expect(visibleVolatileStatuses({ imprison: 3, taunt: 2, confusion: 1 })).toEqual([
      "confusion",
      "taunt",
      "imprison",
    ]);
  });

  it("returns an empty list when nothing is active", () => {
    expect(visibleVolatileStatuses({})).toEqual([]);
    expect(visibleVolatileStatuses({ taunt: 0, curse: 0 })).toEqual([]);
  });

  it("exposes the stat stage display keys in order", () => {
    expect(STAT_STAGE_KEYS).toEqual([
      "attack",
      "defense",
      "sp_attack",
      "sp_defense",
      "speed",
      "accuracy",
      "evasion",
    ]);
  });
});

describe("hpColor", () => {
  it("uses slate for a fainted Pokémon", () => {
    expect(hpColor(0, 100)).toBe("#64748b");
    expect(hpColor(-3, 100)).toBe("#64748b");
  });

  it("uses green above 50%, yellow above 20%, red otherwise", () => {
    expect(hpColor(100, 100)).toBe("#22c55e");
    expect(hpColor(51, 100)).toBe("#22c55e");
    expect(hpColor(50, 100)).toBe("#eab308");
    expect(hpColor(21, 100)).toBe("#eab308");
    expect(hpColor(20, 100)).toBe("#ef4444");
    expect(hpColor(1, 100)).toBe("#ef4444");
  });

  it("treats a zero max HP as an empty bar (red when current > 0)", () => {
    expect(hpColor(10, 0)).toBe("#ef4444");
    expect(hpColor(0, 0)).toBe("#64748b");
  });
});

describe("eventText", () => {
  it("prefers the backend-provided text when non-empty", () => {
    expect(eventText({ type: "damage", text: "Pikachu used Thunderbolt!", amount: 42 })).toBe(
      "Pikachu used Thunderbolt!"
    );
    expect(eventText({ type: "move_start", text: "Go! Pikachu!", move: "thunderbolt" })).toBe("Go! Pikachu!");
  });

  it("formats damage/heal/stat/status events when text is empty", () => {
    expect(eventText({ type: "damage", text: "", amount: 12 })).toBe("Damage: 12 damage");
    expect(eventText({ type: "damage", text: "", amount: 12, move: "fire-blast" })).toBe(
      "Damage: 12 damage (Fire Blast)"
    );
    expect(eventText({ type: "damage", text: "", amount: 0, move: "substitute" })).toBe(
      "Damage: 0 damage (Substitute)"
    );
    expect(eventText({ type: "heal", text: "", amount: 20 })).toBe("Heal: 20");
    expect(eventText({ type: "stat_change", text: "", stat: "attack", delta: 2 })).toBe(
      "Stat change: Attack +2"
    );
    expect(eventText({ type: "stat_change", text: "", stat: "special-defense", delta: -1 })).toBe(
      "Stat change: Sp. Def -1"
    );
    expect(eventText({ type: "stat_change", text: "", stat: "speed", delta: 0 })).toBe(
      "Stat change: Speed 0"
    );
    expect(eventText({ type: "status_apply", text: "", status: "burn" })).toBe("Status: burn");
  });

  it("uses the localized event label for generic event types and appends the move name", () => {
    expect(eventText({ type: "move_start", text: "" })).toBe("used a move");
    expect(eventText({ type: "move_start", text: "", move: "u-turn" })).toBe("used a move (U Turn)");
    expect(eventText({ type: "switch_in", text: "" })).toBe("Switched in");
    expect(eventText({ type: "faint", text: "" })).toBe("Fainted");
    expect(eventText({ type: "weather_change", text: "" })).toBe("Weather changed");
  });

  it("falls back to a humanized label for unknown event types", () => {
    expect(eventText({ type: "some_new_event", text: "" })).toBe("some new event");
    expect(eventText({ type: "some_new_event", text: "", move: "rock-slide" })).toBe(
      "some new event (Rock Slide)"
    );
  });
});

describe("newId", () => {
  it("generates RFC 4122 version-4 UUIDs that are unique", () => {
    const ids = Array.from({ length: 50 }, () => newId());
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) {
      expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    }
  });
});

describe("filterAndSortSpecies", () => {
  const catalog = {
    names: ["pikachu", "charizard", "bulbasaur", "mr-mime", "gengar", "ghost-without-data"],
    pokemon: {
      pikachu: { id: 25, types: ["electric"] },
      charizard: { id: 6, types: ["fire", "flying"] },
      bulbasaur: { id: 1, types: ["grass", "poison"] },
      "mr-mime": { id: 122, types: ["psychic", "fairy"] },
      gengar: { id: 94, types: ["ghost", "poison"] },
    },
  };

  it("sorts ascending/descending by National Pokédex number and drops species without data", () => {
    expect(filterAndSortSpecies(catalog, "", null, "asc")).toEqual([
      "bulbasaur",
      "charizard",
      "pikachu",
      "gengar",
      "mr-mime",
    ]);
    expect(filterAndSortSpecies(catalog, "", null, "desc")).toEqual([
      "mr-mime",
      "gengar",
      "pikachu",
      "charizard",
      "bulbasaur",
    ]);
  });

  it("filters by name substring, case-insensitively and trimmed", () => {
    expect(filterAndSortSpecies(catalog, "pika", null, "asc")).toEqual(["pikachu"]);
    expect(filterAndSortSpecies(catalog, "  CHAR  ", null, "asc")).toEqual(["charizard"]);
    expect(filterAndSortSpecies(catalog, "mime", null, "asc")).toEqual(["mr-mime"]);
    expect(filterAndSortSpecies(catalog, "nothing", null, "asc")).toEqual([]);
  });

  it("matches by Pokédex number substring", () => {
    expect(filterAndSortSpecies(catalog, "25", null, "asc")).toEqual(["pikachu"]);
    expect(filterAndSortSpecies(catalog, "94", null, "asc")).toEqual(["gengar"]);
    expect(filterAndSortSpecies(catalog, "6", null, "asc")).toEqual(["charizard"]);
    expect(filterAndSortSpecies(catalog, "1", null, "asc")).toEqual(["bulbasaur", "mr-mime"]);
  });

  it("filters by type, including dual types, combined with the query and sort order", () => {
    expect(filterAndSortSpecies(catalog, "", "poison", "asc")).toEqual(["bulbasaur", "gengar"]);
    expect(filterAndSortSpecies(catalog, "", "poison", "desc")).toEqual(["gengar", "bulbasaur"]);
    expect(filterAndSortSpecies(catalog, "", "flying", "asc")).toEqual(["charizard"]);
    expect(filterAndSortSpecies(catalog, "", "fairy", "asc")).toEqual(["mr-mime"]);
    expect(filterAndSortSpecies(catalog, "", "electric", "asc")).toEqual(["pikachu"]);
    expect(filterAndSortSpecies(catalog, "g", null, "asc")).toEqual(["gengar"]);
    expect(filterAndSortSpecies(catalog, "char", "grass", "asc")).toEqual([]);
    expect(filterAndSortSpecies(catalog, "", "dragon", "asc")).toEqual([]);
  });

  it("does not mutate the input catalog", () => {
    const namesBefore = [...catalog.names];
    filterAndSortSpecies(catalog, "", null, "desc");
    filterAndSortSpecies(catalog, "char", "fire", "asc");
    expect(catalog.names).toEqual(namesBefore);
  });
});

describe("typeMatchups", () => {
  it("computes weaknesses, resistances and immunities for dual types (Charizard)", () => {
    expect(typeMatchups(["fire", "flying"], TYPE_CHART)).toEqual({
      weak: ["water", "electric", "rock"],
      resistant: ["fire", "grass", "fighting", "bug", "steel", "fairy"],
      immune: ["ground"],
    });
  });

  it("computes the classic single-type matchups (Electric)", () => {
    // Defending Electric: only Ground hits it super-effectively; Electric,
    // Flying and Steel attacks are resisted; nothing is immune.
    expect(typeMatchups(["electric"], TYPE_CHART)).toEqual({
      weak: ["ground"],
      resistant: ["electric", "flying", "steel"],
      immune: [],
    });
    // Attacking Electric (grounded target of e.g. Water/Flying typing) hits
    // Water and Flying for 2× but Ground for 0×.
    expect(typeMatchups(["water", "flying"], TYPE_CHART).weak).toEqual(["electric", "rock"]);
  });

  it("reports every attacking type at most once even for duplicate defending types", () => {
    const single = typeMatchups(["fire"], TYPE_CHART);
    expect(typeMatchups(["fire", "fire"], TYPE_CHART)).toEqual(single);
    const all = typeMatchups(["fire", "fire"], TYPE_CHART);
    const total = all.weak.length + all.resistant.length + all.immune.length;
    expect(total).toBe(new Set([...all.weak, ...all.resistant, ...all.immune]).size);
  });

  it("lists every entry in ALL_TYPES order", () => {
    const result = typeMatchups(["fire", "flying"], TYPE_CHART);
    for (const list of [result.weak, result.resistant, result.immune]) {
      expect(list).toEqual([...list].sort((a, b) => ALL_TYPES.indexOf(a) - ALL_TYPES.indexOf(b)));
      expect(new Set(list).size).toBe(list.length);
    }
  });

  it("is neutral for an empty type list and tolerant of a missing chart", () => {
    expect(typeMatchups([], TYPE_CHART)).toEqual({ weak: [], resistant: [], immune: [] });
    expect(typeMatchups(["mystery"], TYPE_CHART)).toEqual({ weak: [], resistant: [], immune: [] });
    expect(typeMatchups(["fire"], {})).toEqual({ weak: [], resistant: [], immune: [] });
  });

  it("handles a 4× weakness and a ¼× double resistance", () => {
    // Rock is 2× vs Fire and 2× vs Flying → 4×; Grass is ½ vs Fire and ¼ vs Flying → ⅛ (still resistant).
    const result = typeMatchups(["fire", "flying"], TYPE_CHART);
    expect(result.weak).toContain("rock");
    expect(result.resistant).toContain("grass");
    // Bug is ½ vs Fire and ½ vs Flying → ¼, so still only listed as resistant.
    expect(result.resistant).toContain("bug");
    // Ice is ½ vs Fire and 2× vs Flying → neutral, so it appears in no list.
    expect(result.weak).not.toContain("ice");
    expect(result.resistant).not.toContain("ice");
    const gyarados = typeMatchups(["water", "flying"], TYPE_CHART);
    expect(gyarados.weak).toEqual(["electric", "rock"]);
    expect(gyarados.resistant).toEqual(["fire", "water", "fighting", "bug", "steel"]);
    expect(gyarados.immune).toEqual(["ground"]);
  });
});

describe("type colors", () => {
  it("exposes a colour for all 18 types", () => {
    expect(ALL_TYPES).toHaveLength(18);
    for (const type of ALL_TYPES) {
      expect(MOVE_TYPE_COLORS[type], type).toMatch(/^#[0-9a-f]{6}$/i);
      expect(typeColor(type), type).toBe(MOVE_TYPE_COLORS[type]);
    }
  });

  it("falls back to a neutral slate colour for unknown types", () => {
    expect(typeColor("mystery")).toBe("#77839a");
    expect(typeColor("")).toBe("#77839a");
  });
});
