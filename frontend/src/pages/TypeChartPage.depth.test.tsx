import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "../i18n/en";
import zh from "../i18n/zh";
import {
  choosePrimaryType,
  chooseSecondaryType,
  computeDefensiveProfile,
  speciesForTyping,
  swapDefendingTypes,
  toggleDefendingType,
  TypeChartPage,
} from "./TypeChartPage";
import type { PokedexCatalog } from "../types";

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({ t: (key: string) => key }),
  };
});

describe("type lab selection helpers", () => {
  it("adds, orders, replaces and removes types without duplicates or a third slot", () => {
    expect(toggleDefendingType([], "fire")).toEqual(["fire"]);
    expect(toggleDefendingType(["fire"], "flying")).toEqual(["fire", "flying"]);
    expect(toggleDefendingType(["fire", "flying"], "water")).toEqual(["fire", "water"]);
    expect(toggleDefendingType(["fire", "flying"], "fire")).toEqual(["flying"]);

    expect(choosePrimaryType([], "fire")).toEqual(["fire"]);
    expect(choosePrimaryType(["fire"], "water")).toEqual(["water"]);
    expect(choosePrimaryType(["fire", "flying"], "water")).toEqual(["water", "flying"]);
    expect(choosePrimaryType(["fire", "flying"], "flying")).toEqual(["flying"]);
    expect(choosePrimaryType(["fire", "flying"], "")).toEqual(["flying"]);

    expect(chooseSecondaryType(["fire"], "flying")).toEqual(["fire", "flying"]);
    expect(chooseSecondaryType(["fire"], "")).toEqual(["fire"]);
    expect(chooseSecondaryType(["fire"], "fire")).toEqual(["fire"]);
    expect(chooseSecondaryType([], "water")).toEqual(["water"]);

    expect(swapDefendingTypes(["fire", "flying"])).toEqual(["flying", "fire"]);
    expect(swapDefendingTypes(["fire"])).toEqual(["fire"]);
  });
});

describe("computeDefensiveProfile", () => {
  it("combines dual-type weaknesses and resistances, including stacking and immunity", () => {
    const profile = computeDefensiveProfile(["fire", "flying"]);

    expect(profile[4]).toEqual(["rock"]);
    expect(profile[2]).toEqual(["water", "electric"]);
    expect(profile[0.5]).toEqual(["fire", "fighting", "steel", "fairy"]);
    expect(profile[0.25]).toEqual(["grass", "bug"]);
    expect(profile[0]).toEqual(["ground"]);
    expect(profile[1]).toEqual([
      "normal",
      "ice",
      "poison",
      "flying",
      "psychic",
      "ghost",
      "dragon",
      "dark",
    ]);
  });

  it("handles single types, duplicated chips, unknown types and an empty selection", () => {
    const fire = computeDefensiveProfile(["fire"]);
    expect(fire[2]).toEqual(["water", "ground", "rock"]);
    expect(fire[0.5]).toEqual(["fire", "grass", "ice", "bug", "steel", "fairy"]);
    expect(fire[0.25]).toEqual([]);
    expect(fire[4]).toEqual([]);
    expect(fire[0]).toEqual([]);

    // The helper is total: even defensive callers with duplicate or unknown
    // entries still receive all 18 attacking types exactly once. Duplicate
    // entries are one type; an unknown type contributes no multipliers.
    expect(computeDefensiveProfile(["fire", "fire"])).toEqual(fire);
    expect(computeDefensiveProfile(["unknown"])[1]).toHaveLength(18);

    const empty = computeDefensiveProfile([]);
    expect(Object.values(empty).flat()).toEqual([]);
  });

  it("accounts for every one of the 18 attacking types for single and dual typings", () => {
    const typeNames = ["normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison", "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark", "steel", "fairy"];
    for (let first = 0; first < typeNames.length; first += 1) {
      const single = computeDefensiveProfile([typeNames[first]]);
      expect(Object.values(single).flat().sort()).toEqual(typeNames.slice().sort());
      for (let second = first + 1; second < typeNames.length; second += 1) {
        const dual = computeDefensiveProfile([typeNames[first], typeNames[second]]);
        expect(Object.values(dual).flat().sort(), `${typeNames[first]}/${typeNames[second]}`).toEqual(
          typeNames.slice().sort(),
        );
      }
    }
  });

  it("pins immunity, double resistance and neutral examples", () => {
    const ghostNormal = computeDefensiveProfile(["ghost", "normal"]);
    expect(ghostNormal[0]).toEqual(["normal", "fighting", "ghost"]);
    expect(ghostNormal[2]).toEqual(["dark"]);

    const waterGround = computeDefensiveProfile(["water", "ground"]);
    expect(waterGround[4]).toEqual(["grass"]);
    expect(waterGround[0]).toEqual(["electric"]);
    expect(waterGround[0.5]).toEqual(["fire", "poison", "rock", "steel"]);
    expect(waterGround[2]).toEqual([]);
    expect(waterGround[0.25]).toEqual([]);

    const dragonFlying = computeDefensiveProfile(["dragon", "flying"]);
    expect(dragonFlying[4]).toEqual(["ice"]);
    expect(dragonFlying[2]).toEqual(["rock", "dragon", "fairy"]);
    expect(dragonFlying[0.5]).toEqual(["fire", "water", "fighting", "bug"]);
    expect(dragonFlying[0.25]).toEqual(["grass"]);
    expect(dragonFlying[0]).toEqual(["ground"]);
  });
});

describe("speciesForTyping", () => {
  const catalog = {
    pokemon: {
      zard: { id: 6, name: "charizard", types: ["fire", "flying"] },
      pidgeot: { id: 18, name: "pidgeot", types: ["normal", "flying"] },
      moltres: { id: 146, name: "moltres", types: ["flying", "fire"] },
      charmander: { id: 4, name: "charmander", types: ["fire"] },
      vulpix: { id: 37, name: "vulpix", types: ["fire", "fire"] },
    },
  } as unknown as Pick<PokedexCatalog, "pokemon">;

  it("matches typing as an unordered set and sorts species by Pokédex id", () => {
    expect(speciesForTyping(catalog, ["fire", "flying"])).toEqual([
      { name: "charizard", id: 6, types: ["fire", "flying"] },
      { name: "moltres", id: 146, types: ["flying", "fire"] },
    ]);
    expect(speciesForTyping(catalog, ["flying", "fire"]).map((entry) => entry.name)).toEqual([
      "charizard",
      "moltres",
    ]);
  });

  it("requires an exact type set rather than a subset or a superset", () => {
    expect(speciesForTyping(catalog, ["fire"])).toEqual([
      { name: "charmander", id: 4, types: ["fire"] },
      { name: "vulpix", id: 37, types: ["fire", "fire"] },
    ]);
    expect(speciesForTyping(catalog, ["fire", "flying"]).map((entry) => entry.name)).not.toContain(
      "charmander",
    );
    expect(speciesForTyping(catalog, ["fire", "flying", "dragon"])).toEqual([]);
  });

  it("returns no matches before the catalog has loaded or for an empty selection", () => {
    expect(speciesForTyping(null, ["fire"])).toEqual([]);
    expect(speciesForTyping(catalog, [])).toEqual([]);
  });
});

describe("TypeChartPage type lab markup", () => {
  const html = renderToStaticMarkup(createElement(TypeChartPage));

  it("renders 18 clickable chips with the default dual-type selection marked in order", () => {
    expect(html.match(/data-type-chip="[a-z]+"/g)).toHaveLength(18);
    const pressed = [...html.matchAll(/<button[^>]*data-type-chip="([a-z]+)"[^>]*>/g)]
      .filter((match) => match[0].includes('aria-pressed="true"'))
      .map((match) => match[1]);
    expect(pressed).toEqual(["fire", "flying"]);
    const fireTag = html.match(/<button[^>]*data-type-chip="fire"[^>]*>/)?.[0] ?? "";
    const flyingTag = html.match(/<button[^>]*data-type-chip="flying"[^>]*>/)?.[0] ?? "";
    expect(fireTag).toContain('data-selected-order="1"');
    expect(flyingTag).toContain('data-selected-order="2"');
    expect(html).toContain("data-type-primary");
    expect(html).toContain("data-type-secondary");
    expect(html).toContain("data-type-swap");
    expect(html).toContain("data-type-clear");
  });

  it("renders all defensive buckets, the offense strip and a species loading state", () => {
    expect(html.match(/data-bucket="/g)).toHaveLength(6);
    expect(html).toContain("data-bucket=\"4\"");
    expect(html).toContain("data-bucket=\"0.25\"");
    expect(html).toContain("data-bucket=\"0\"");
    expect(html).toContain("data-defensive-profile");
    expect(html).toContain("data-offense-profile");
    expect(html).toContain("data-type-pill=\"rock\"");
    expect(html).toContain("data-type-pill=\"ground\"");
    expect(html).toContain("data-typing-species");
    expect(html).toContain("data-species-loading");
  });

  it("keeps the full 18×18 matrix and its legacy markup alongside the lab", () => {
    expect(html.match(/class="tc-cell [^"]+"/g)).toHaveLength(324);
    expect(html.match(/class="tc-colhead"/g)).toHaveLength(18);
    expect(html.match(/class="tc-rowhead"/g)).toHaveLength(18);
    expect(html).toContain('title="fire → grass: 2×"');
    expect(html).toContain('title="electric → ground: 0×"');
    expect(html).toContain("tc-legend");
  });

  it("ships every new type-lab key in both English and Chinese", () => {
    const keys = [
      "labKicker", "labTitle", "labIntro", "chipsLabel", "chipHint", "primaryLabel",
      "secondaryLabel", "chooseType", "singleOption", "swap", "clearTypes", "emptyTitle",
      "emptyBody", "defensiveProfile", "singleHint", "dualHint", "quadrupleWeak", "doubleWeak",
      "halfResist", "quarterResist", "immune", "neutral", "offense", "speciesTitle",
      "speciesCount", "speciesEmptySelection", "speciesEmpty", "speciesError", "speciesLoading",
      "retry",
    ];
    for (const key of keys) {
      expect(en.typeChart[key as keyof typeof en.typeChart], `en.${key}`).toBeTruthy();
      expect(zh.typeChart[key as keyof typeof zh.typeChart], `zh.${key}`).toBeTruthy();
    }
    expect(en.typeChart.speciesCount).toContain("{{count}}");
    expect(zh.typeChart.speciesCount).toContain("{{count}}");
  });
});
