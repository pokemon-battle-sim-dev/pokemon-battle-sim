import { describe, expect, it } from "vitest";
import catalogJson from "../../public/data/catalog.json";
import {
  gen1GifSpriteId,
  getGen1AnimatedSprite,
  resolvePokemonSpriteSources,
} from "./pokemonSpriteSources";

const catalog = catalogJson as unknown as {
  pokemon: Record<string, { id: number }>;
};

describe("gen1GifSpriteId", () => {
  it("maps Gen-1 species names, including display-name variants, to National Dex ids", () => {
    expect(gen1GifSpriteId("Bulbasaur")).toBe(1);
    expect(gen1GifSpriteId("  CHARIZARD  ")).toBe(6);
    expect(gen1GifSpriteId("Pikachu")).toBe(25);
    expect(gen1GifSpriteId("Nidoran♀")).toBe(29);
    expect(gen1GifSpriteId("nidoran-f")).toBe(29);
    expect(gen1GifSpriteId("Nidoran♂")).toBe(32);
    expect(gen1GifSpriteId("Farfetch'd")).toBe(83);
    expect(gen1GifSpriteId("Mr. Mime")).toBe(122);
    expect(gen1GifSpriteId("mewtwo")).toBe(150);
    expect(gen1GifSpriteId("Mew")).toBe(151);
  });

  it("returns null for non-Gen-1 species and missing names", () => {
    expect(gen1GifSpriteId("Chikorita")).toBeNull();
    expect(gen1GifSpriteId("Mimikyu")).toBeNull();
    expect(gen1GifSpriteId("Pikachu-Alola")).toBeNull();
    expect(gen1GifSpriteId("")).toBeNull();
    expect(gen1GifSpriteId("   ")).toBeNull();
    expect(gen1GifSpriteId(null)).toBeNull();
    expect(gen1GifSpriteId(undefined)).toBeNull();
  });

  it("covers every Gen-1 catalog entry and no later generation", () => {
    const entries = Object.entries(catalog.pokemon);
    const gen1 = entries.filter(([, profile]) => profile.id <= 151);
    expect(gen1).toHaveLength(151);
    expect(new Set(gen1.map(([, profile]) => profile.id)).size).toBe(151);
    for (const [name, profile] of gen1) {
      expect(gen1GifSpriteId(name), name).toBe(profile.id);
    }
    for (const [name, profile] of entries) {
      if (profile.id > 151) expect(gen1GifSpriteId(name), name).toBeNull();
    }
  });
});

describe("getGen1AnimatedSprite", () => {
  it("builds front and back animated GIF URLs", () => {
    expect(getGen1AnimatedSprite("Pikachu")).toBe("/assets/gif-sprites/gen1/front/25.gif");
    expect(getGen1AnimatedSprite("Pikachu", "front")).toBe("/assets/gif-sprites/gen1/front/25.gif");
    expect(getGen1AnimatedSprite("Charizard", "back")).toBe("/assets/gif-sprites/gen1/back/6.gif");
    expect(getGen1AnimatedSprite("Mr. Mime", "back")).toBe("/assets/gif-sprites/gen1/back/122.gif");
    expect(getGen1AnimatedSprite("Nidoran♂", "front")).toBe("/assets/gif-sprites/gen1/front/32.gif");
    expect(getGen1AnimatedSprite("Mew", "back")).toBe("/assets/gif-sprites/gen1/back/151.gif");
  });

  it("returns null for non-Gen-1 or missing names", () => {
    expect(getGen1AnimatedSprite("Chikorita")).toBeNull();
    expect(getGen1AnimatedSprite("Chikorita", "back")).toBeNull();
    expect(getGen1AnimatedSprite("")).toBeNull();
    expect(getGen1AnimatedSprite(null, "front")).toBeNull();
  });
});

describe("resolvePokemonSpriteSources", () => {
  it("uses the Gen-1 GIF with the static pixel sprite as fallback", () => {
    expect(resolvePokemonSpriteSources("Pikachu")).toEqual({
      src: "/assets/gif-sprites/gen1/front/25.gif",
      fallbackSrc: "/pokemon_sprites/front/pikachu.png",
      animatedSrc: "/assets/gif-sprites/gen1/front/25.gif",
    });
    expect(resolvePokemonSpriteSources("Charizard", "back")).toEqual({
      src: "/assets/gif-sprites/gen1/back/6.gif",
      fallbackSrc: "/pokemon_sprites/back/charizard.png",
      animatedSrc: "/assets/gif-sprites/gen1/back/6.gif",
    });
  });

  it("keeps non-Gen-1 species on the existing static sprite", () => {
    expect(resolvePokemonSpriteSources("Chikorita")).toEqual({
      src: "/pokemon_sprites/front/chikorita.png",
      fallbackSrc: "/pokemon_sprites/front/chikorita.png",
      animatedSrc: null,
    });
  });

  it("falls back to the static sprite when reduced motion is requested", () => {
    expect(resolvePokemonSpriteSources("Pikachu", "front", { reducedMotion: true })).toEqual({
      src: "/pokemon_sprites/front/pikachu.png",
      fallbackSrc: "/pokemon_sprites/front/pikachu.png",
      animatedSrc: "/assets/gif-sprites/gen1/front/25.gif",
    });
    expect(resolvePokemonSpriteSources("Charizard", "back", { reducedMotion: true }).src).toBe(
      "/pokemon_sprites/back/charizard.png"
    );
  });

  it("returns empty sources for an empty species", () => {
    expect(resolvePokemonSpriteSources("")).toEqual({
      src: "",
      fallbackSrc: "",
      animatedSrc: null,
    });
    expect(resolvePokemonSpriteSources(null, "back", { reducedMotion: true })).toEqual({
      src: "",
      fallbackSrc: "",
      animatedSrc: null,
    });
  });
});
