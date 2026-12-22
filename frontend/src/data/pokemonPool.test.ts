import { describe, expect, it } from "vitest";
import {
  addSpeciesToGroup,
  allPoolSpecies,
  createPoolGroup,
  deletePoolGroup,
  loadPoolGroups,
  removeSpeciesFromGroup,
  renamePoolGroup,
  savePoolGroups,
} from "./pokemonPool";

describe("pokemonPool store", () => {
  it("creates, renames, adds/removes species, deduplicates, and persists groups", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
    };

    let groups = loadPoolGroups(storage);
    expect(groups.length).toBeGreaterThanOrEqual(1);

    groups = createPoolGroup(groups, "Rain Core");
    const rain = groups[groups.length - 1];
    expect(rain.name).toBe("Rain Core");

    groups = renamePoolGroup(groups, rain.id, "Rain Offense");
    expect(groups.find((g) => g.id === rain.id)?.name).toBe("Rain Offense");

    groups = addSpeciesToGroup(groups, rain.id, "Pelipper");
    groups = addSpeciesToGroup(groups, rain.id, "pelipper"); // duplicate ignored
    groups = addSpeciesToGroup(groups, rain.id, "charizard");
    expect(groups.find((g) => g.id === rain.id)?.species).toEqual(["pelipper", "charizard"]);

    // Deduplicated union across groups
    const union = allPoolSpecies(groups);
    expect(union.filter((s) => s === "charizard")).toHaveLength(1);
    expect(union).toContain("pelipper");

    groups = removeSpeciesFromGroup(groups, rain.id, "pelipper");
    expect(groups.find((g) => g.id === rain.id)?.species).toEqual(["charizard"]);

    savePoolGroups(groups, storage);
    const reloaded = loadPoolGroups(storage);
    expect(reloaded.find((g) => g.id === rain.id)?.name).toBe("Rain Offense");

    // Deleting down to 1 group never leaves 0 groups
    const afterDel = deletePoolGroup(reloaded, rain.id);
    expect(afterDel.find((g) => g.id === rain.id)).toBeUndefined();
    expect(deletePoolGroup(afterDel, afterDel[0].id)).toHaveLength(1);
  });
});
