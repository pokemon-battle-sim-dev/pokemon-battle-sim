// Copy the project's local Pokémon artwork into Vite's public dir so the app
// can reference it as a stable local static asset (no remote sprite service).
// Source: ../src/assets/pokemon_webp/*.webp (full artwork) and
// ../src/assets/pokemon_thumbnails/*.png (thumbnails).
// (see src/ui/sprites.py). Never re-downloads or creates new asset dirs.
import { cpSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, "..", "..", "src", "assets");

const TARGETS = [
  { src: join(ROOT, "pokemon_webp"), dst: join(__dirname, "..", "public", "pokemon_webp"), ext: ".webp" },
  { src: join(ROOT, "pokemon_thumbnails"), dst: join(__dirname, "..", "public", "pokemon_thumbnails"), ext: ".png" },
  // Generation-5 battle sprites (front + back) used by the battle arena.
  { src: join(ROOT, "pokemon_sprites", "front"), dst: join(__dirname, "..", "public", "pokemon_sprites", "front"), ext: ".png" },
  { src: join(ROOT, "pokemon_sprites", "back"), dst: join(__dirname, "..", "public", "pokemon_sprites", "back"), ext: ".png" },
];

for (const { src, dst, ext } of TARGETS) {
  if (!existsSync(src)) {
    console.warn(`[copy-assets] source missing, skipping: ${src}`);
    continue;
  }
  mkdirSync(dst, { recursive: true });
  let n = 0;
  for (const f of readdirSync(src)) {
    if (f.toLowerCase().endsWith(ext)) {
      cpSync(join(src, f), join(dst, f));
      n += 1;
    }
  }
  console.log(`[copy-assets] copied ${n} images to ${dst}`);
}
