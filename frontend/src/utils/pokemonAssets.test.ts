import { describe, expect, it } from "vitest";
import { getPokemonImage, getPokemonSprite, normalizeSpeciesName } from "./pokemonAssets";

describe("normalizeSpeciesName", () => {
  it.each([
    ["Pikachu", "pikachu"],
    ["  Pikachu  ", "pikachu"],
    ["CHARIZARD", "charizard"],
    ["Mr. Mime", "mr-mime"],
    ["Farfetch'd", "farfetchd"],
    ["Sirfetch'd", "sirfetchd"],
    ["Nidoran♀", "nidoran-f"],
    ["Nidoran♂", "nidoran-m"],
    ["Type Null", "type-null"],
    ["Ho  Oh", "ho-oh"],
    ["Mime Jr.", "mime-jr"],
    ["Tapu Koko", "tapu-koko"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeSpeciesName(input)).toBe(expected);
  });

  it("returns an empty string for an empty name", () => {
    expect(normalizeSpeciesName("")).toBe("");
    expect(normalizeSpeciesName("   ")).toBe("");
  });

  it("keeps already-normalized hyphens intact", () => {
    expect(normalizeSpeciesName("rotom-wash")).toBe("rotom-wash");
    expect(normalizeSpeciesName("ho-oh")).toBe("ho-oh");
  });
});

describe("getPokemonImage", () => {
  it("builds full-art webp and thumbnail png paths from the normalized key", () => {
    expect(getPokemonImage("Pikachu")).toBe("/pokemon_webp/pikachu.webp");
    expect(getPokemonImage("pikachu")).toBe("/pokemon_webp/pikachu.webp");
    expect(getPokemonImage("pikachu", "full")).toBe("/pokemon_webp/pikachu.webp");
    expect(getPokemonImage("pikachu", "thumb")).toBe("/pokemon_thumbnails/pikachu.png");
    expect(getPokemonImage("Mr. Mime", "thumb")).toBe("/pokemon_thumbnails/mr-mime.png");
    expect(getPokemonImage("Nidoran♀")).toBe("/pokemon_webp/nidoran-f.webp");
    expect(getPokemonImage("Farfetch'd", "thumb")).toBe("/pokemon_thumbnails/farfetchd.png");
  });

  it("returns an empty string when there is no species name", () => {
    expect(getPokemonImage("")).toBe("");
    expect(getPokemonImage("", "thumb")).toBe("");
  });
});

describe("getPokemonSprite", () => {
  it("uses the front sprite directory by default", () => {
    expect(getPokemonSprite("Pikachu")).toBe("/pokemon_sprites/front/pikachu.png");
    expect(getPokemonSprite("pikachu")).toBe("/pokemon_sprites/front/pikachu.png");
    expect(getPokemonSprite("pikachu", "front")).toBe("/pokemon_sprites/front/pikachu.png");
  });

  it("uses the back sprite directory for side=back", () => {
    expect(getPokemonSprite("pikachu", "back")).toBe("/pokemon_sprites/back/pikachu.png");
    expect(getPokemonSprite("Mr. Mime", "back")).toBe("/pokemon_sprites/back/mr-mime.png");
    expect(getPokemonSprite("Nidoran♂", "front")).toBe("/pokemon_sprites/front/nidoran-m.png");
  });

  it("returns an empty string for a missing name", () => {
    expect(getPokemonSprite("")).toBe("");
    expect(getPokemonSprite("", "back")).toBe("");
  });
});
