#!/usr/bin/env node
// Download the Gen-1 (ids 1-151) animated front/back GIF sprites from PokeAPI/sprites.
//
// The script is deterministic and uses only the Node.js standard library:
//   * every download is validated as a GIF before it enters the local cache
//   * the cache lives under .cache/gif-sprites/gen1 (gitignored) and mirrors the
//     output layout (<side>/<id>.gif), so a re-run works offline
//   * committed outputs are the GIFs, a compact manifest, and an English size report
//
// Usage:
//   node scripts/download_gif_sprites.mjs            # populate cache (if needed) and sync outputs
//   node scripts/download_gif_sprites.mjs --offline  # never touch the network; use the cache only
//   node scripts/download_gif_sprites.mjs --refresh  # ignore cached files and re-download from source
//   node scripts/download_gif_sprites.mjs --check    # verify committed outputs against the manifest (offline)

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_REPOSITORY = 'PokeAPI/sprites';
const SOURCE_PATH = 'sprites/pokemon/versions/generation-v/black-white/animated';
const RAW_ROOT = `https://raw.githubusercontent.com/${SOURCE_REPOSITORY}/master/${SOURCE_PATH}`;
// jsDelivr serves the same PokeAPI/sprites repository and is the primary transport
// because raw.githubusercontent.com can be unreachable on some networks. The raw
// GitHub URLs remain as a fallback; manifest hashes pin the exact bytes served.
const CDN_ROOT = `https://cdn.jsdelivr.net/gh/${SOURCE_REPOSITORY}@master/${SOURCE_PATH}`;

const FIRST_ID = 1;
const LAST_ID = 151;
const SIDES = ['front', 'back'];
const SIDE_LABEL = { front: 'Front', back: 'Back' };

const CACHE_ROOT = path.join(ROOT, '.cache', 'gif-sprites', 'gen1');
const OUT_ROOT = path.join(ROOT, 'frontend', 'public', 'assets', 'gif-sprites', 'gen1');
const MANIFEST_PATH = path.join(OUT_ROOT, 'manifest.json');
const REPORT_PATH = path.join(ROOT, 'docs', 'gif-sprites-gen1-report.md');

const MIB = 1024 * 1024;
const CONCURRENCY = 8;
const FETCH_ATTEMPTS_PER_MIRROR = 2;
const FETCH_TIMEOUT_MS = 20_000;

const KNOWN_FLAGS = new Set(['--offline', '--refresh', '--check', '--help', '-h']);
const flags = new Set(process.argv.slice(2));

function fail(message) {
  throw new Error(message);
}

function formatMib(bytes) {
  return `${(bytes / MIB).toFixed(2)} MiB`;
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function spriteList() {
  const entries = [];
  for (let id = FIRST_ID; id <= LAST_ID; id += 1) {
    for (const side of SIDES) {
      const file = `${side}/${id}.gif`;
      const suffix = side === 'front' ? `${id}.gif` : `back/${id}.gif`;
      entries.push({
        id,
        side,
        file,
        urls: [`${CDN_ROOT}/${suffix}`, `${RAW_ROOT}/${suffix}`],
      });
    }
  }
  return entries;
}

function validateGif(buffer, label) {
  if (buffer.length < 14) {
    fail(`${label}: file is too small to be a GIF (${buffer.length} bytes)`);
  }
  const signature = buffer.subarray(0, 6).toString('ascii');
  if (signature !== 'GIF87a' && signature !== 'GIF89a') {
    fail(`${label}: missing GIF signature (got ${JSON.stringify(signature)})`);
  }
  if (buffer[buffer.length - 1] !== 0x3b) {
    fail(`${label}: missing GIF trailer byte 0x3B`);
  }
}

async function writeAtomic(target, data) {
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp-${process.pid}`;
  try {
    await writeFile(temporary, data);
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function run() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
  return results;
}

async function fetchSprite(entry) {
  let lastError;
  for (const url of entry.urls) {
    for (let attempt = 1; attempt <= FETCH_ATTEMPTS_PER_MIRROR; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: { 'user-agent': 'pokemon-battle-sim-gif-sprites/1.0' },
          signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        validateGif(buffer, url);
        return buffer;
      } catch (error) {
        lastError = error;
        if (attempt < FETCH_ATTEMPTS_PER_MIRROR) {
          await sleep(attempt * 1000);
        }
      }
    }
  }
  throw new Error(
    `Failed to download ${entry.file} from ${entry.urls.join(' or ')}: ${lastError?.message ?? lastError}`,
  );
}

async function ensureCached(entry, mode) {
  const cachePath = path.join(CACHE_ROOT, entry.file);
  if (!mode.refresh && existsSync(cachePath)) {
    const cached = await readFile(cachePath);
    try {
      validateGif(cached, cachePath);
      return cached;
    } catch (error) {
      if (mode.offline) {
        throw new Error(`Invalid cache file ${cachePath}: ${error.message}`);
      }
      // Fall through and re-download a corrupt or incomplete cache entry.
    }
  }
  if (mode.offline) {
    fail(`Missing cache file ${cachePath}; run once online before using --offline`);
  }
  const downloaded = await fetchSprite(entry);
  await writeAtomic(cachePath, downloaded);
  return downloaded;
}

async function syncOutputs(mode) {
  const entries = spriteList();
  let downloaded = 0;
  let written = 0;
  let reusedFromCache = 0;

  await mapLimit(entries, CONCURRENCY, async (entry) => {
    const cachePath = path.join(CACHE_ROOT, entry.file);
    const hadCache = existsSync(cachePath);
    const buffer = await ensureCached(entry, mode);
    if (mode.refresh || !hadCache) {
      downloaded += 1;
    } else {
      reusedFromCache += 1;
    }
    const outputPath = path.join(OUT_ROOT, entry.file);
    const existing = existsSync(outputPath) ? await readFile(outputPath) : null;
    if (!existing || !existing.equals(buffer)) {
      await writeAtomic(outputPath, buffer);
      written += 1;
    }
  });

  return { downloaded, reusedFromCache, written };
}

async function buildManifestAndReport() {
  const entries = spriteList();
  const files = [];
  const sideCounts = { front: 0, back: 0 };
  const sideBytes = { front: 0, back: 0 };

  for (const entry of entries) {
    const buffer = await readFile(path.join(OUT_ROOT, entry.file));
    validateGif(buffer, path.join(OUT_ROOT, entry.file));
    files.push({
      id: entry.id,
      side: entry.side,
      path: entry.file,
      bytes: buffer.length,
      sha256: sha256(buffer),
    });
    sideCounts[entry.side] += 1;
    sideBytes[entry.side] += buffer.length;
  }

  const totalBytes = sideBytes.front + sideBytes.back;
  const manifest = {
    schemaVersion: 1,
    set: 'gen1-animated-gif-sprites',
    source: {
      repository: SOURCE_REPOSITORY,
      path: SOURCE_PATH,
      frontUrlPattern: `${RAW_ROOT}/{id}.gif`,
      backUrlPattern: `${RAW_ROOT}/back/{id}.gif`,
      mirrorUrlPattern: `${CDN_ROOT}/{id}.gif`,
      mirrorBackUrlPattern: `${CDN_ROOT}/back/{id}.gif`,
    },
    idRange: { first: FIRST_ID, last: LAST_ID },
    counts: {
      front: sideCounts.front,
      back: sideCounts.back,
      total: files.length,
    },
    bytes: {
      front: sideBytes.front,
      back: sideBytes.back,
      total: totalBytes,
    },
    files,
  };

  const report = [
    '# Gen-1 animated GIF sprites — size report',
    '',
    'Generated by `scripts/download_gif_sprites.mjs`. This report and the sprite manifest are deterministic: re-running the script produces the same files.',
    '',
    '## Scope',
    '',
    `- Species: Generation 1, ids ${FIRST_ID}–${LAST_ID} (${LAST_ID - FIRST_ID + 1} species).`,
    '- Sides: front and back, one animated GIF per side and species.',
    `- Files: ${files.length} GIFs (${sideCounts.front} front + ${sideCounts.back} back).`,
    `- Total size: ${totalBytes.toLocaleString('en-US')} bytes (${formatMib(totalBytes)}).`,
    `- Source: [${SOURCE_REPOSITORY}](https://github.com/${SOURCE_REPOSITORY}/tree/master/${SOURCE_PATH}) — \`${SOURCE_PATH}\`.`,
    `- Canonical front URL: \`${RAW_ROOT}/{id}.gif\`; canonical back URL: \`${RAW_ROOT}/back/{id}.gif\`.`,
    `- The downloader fetches the same repository through jsDelivr first (\`${CDN_ROOT}/…\`) and falls back to the raw GitHub URLs above. Manifest SHA-256 hashes pin the exact bytes.`,
    '',
    '## Size by side',
    '',
    '| Side | Files | Bytes | MiB |',
    '| --- | ---: | ---: | ---: |',
    ...SIDES.map(
      (side) =>
        `| ${SIDE_LABEL[side]} | ${sideCounts[side]} | ${sideBytes[side].toLocaleString('en-US')} | ${formatMib(sideBytes[side])} |`,
    ),
    `| **Total** | **${files.length}** | **${totalBytes.toLocaleString('en-US')}** | **${formatMib(totalBytes)}** |`,
    '',
    '## Outputs',
    '',
    '- GIFs: `frontend/public/assets/gif-sprites/gen1/front/<id>.gif` and `frontend/public/assets/gif-sprites/gen1/back/<id>.gif`.',
    '- Manifest: `frontend/public/assets/gif-sprites/gen1/manifest.json` (id, side, path, byte size and SHA-256 for every file).',
    '- Download cache: `.cache/gif-sprites/gen1/` (gitignored; mirrors the output layout).',
    '',
    '## Reproduce',
    '',
    '```sh',
    'node scripts/download_gif_sprites.mjs            # first run: download into cache, then sync outputs',
    'node scripts/download_gif_sprites.mjs --offline  # re-run with no network, using the local cache',
    'node scripts/download_gif_sprites.mjs --refresh  # ignore cache and re-download from source',
    'node scripts/download_gif_sprites.mjs --check    # offline verification of GIFs, manifest, counts and stray files',
    '```',
    '',
    '## Attribution',
    '',
    'The animated GIFs come from PokeAPI/sprites and are fan/community pixel art. PokeAPI/sprites credits the Smogon community for custom Black & White-style sprites and the Animated Pokémon Sprites pack/plugin contributors for the Gen 6–9 Gen 5-style animations. Pokémon sprites and artwork belong to Nintendo, Game Freak and The Pokémon Company; they are shipped here for this non-commercial fan project outside the Apache 2.0 license (see `THIRD_PARTY_NOTICES.md`).',
    '',
  ].join('\n');

  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);
  await writeAtomic(REPORT_PATH, report);
  return { manifest, report };
}

async function listRelativeFiles(directory, prefix = '') {
  const out = [];
  for (const dirent of await readdir(directory, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${dirent.name}` : dirent.name;
    if (dirent.isDirectory()) {
      out.push(...(await listRelativeFiles(path.join(directory, dirent.name), relative)));
    } else {
      out.push(relative);
    }
  }
  return out;
}

async function verifyOutputs() {
  if (!existsSync(MANIFEST_PATH)) {
    fail(`Missing manifest: ${MANIFEST_PATH}`);
  }
  const manifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  const entries = spriteList();
  const expectedFiles = entries.map((entry) => entry.file).sort();

  if (!Array.isArray(manifest.files) || manifest.files.length !== entries.length) {
    fail(`Manifest lists ${manifest.files?.length ?? 0} files; expected ${entries.length}`);
  }
  if (manifest.counts?.front !== LAST_ID - FIRST_ID + 1 || manifest.counts?.back !== LAST_ID - FIRST_ID + 1) {
    fail('Manifest front/back counts are not 151 each');
  }
  if (manifest.idRange?.first !== FIRST_ID || manifest.idRange?.last !== LAST_ID) {
    fail(`Manifest idRange is not ${FIRST_ID}-${LAST_ID}`);
  }

  const byPath = new Map();
  for (const item of manifest.files) {
    if (byPath.has(item.path)) {
      fail(`Manifest contains duplicate path ${item.path}`);
    }
    byPath.set(item.path, item);
  }
  const manifestPaths = [...byPath.keys()].sort();
  if (JSON.stringify(manifestPaths) !== JSON.stringify(expectedFiles)) {
    fail('Manifest file entries are not exactly the expected front/back ids 1-151');
  }

  const diskFiles = (await listRelativeFiles(OUT_ROOT)).sort();
  const expectedDisk = [...expectedFiles, 'manifest.json'].sort();
  if (JSON.stringify(diskFiles) !== JSON.stringify(expectedDisk)) {
    const extra = diskFiles.filter((file) => !expectedDisk.includes(file));
    const missing = expectedDisk.filter((file) => !diskFiles.includes(file));
    fail(`Unexpected output files: extra=${JSON.stringify(extra)} missing=${JSON.stringify(missing)}`);
  }

  const sideCounts = { front: 0, back: 0 };
  const sideBytes = { front: 0, back: 0 };
  for (const entry of entries) {
    const item = byPath.get(entry.file);
    if (item.id !== entry.id || item.side !== entry.side) {
      fail(`Manifest entry ${entry.file} has mismatched id/side`);
    }
    const buffer = await readFile(path.join(OUT_ROOT, entry.file));
    try {
      validateGif(buffer, entry.file);
    } catch (error) {
      fail(`Output GIF ${entry.file} is invalid: ${error.message}`);
    }
    if (buffer.length !== item.bytes) {
      fail(`${entry.file}: byte size ${buffer.length} does not match manifest ${item.bytes}`);
    }
    if (sha256(buffer) !== item.sha256) {
      fail(`${entry.file}: SHA-256 does not match manifest`);
    }
    sideCounts[entry.side] += 1;
    sideBytes[entry.side] += buffer.length;
  }

  const totalBytes = sideBytes.front + sideBytes.back;
  if (
    manifest.bytes?.front !== sideBytes.front ||
    manifest.bytes?.back !== sideBytes.back ||
    manifest.bytes?.total !== totalBytes
  ) {
    fail('Manifest side/total byte sums do not match the GIF files');
  }
  if (!existsSync(REPORT_PATH)) {
    fail(`Missing size report: ${REPORT_PATH}`);
  }
  const report = await readFile(REPORT_PATH, 'utf8');
  if (!report.includes(formatMib(totalBytes)) || !report.includes(totalBytes.toLocaleString('en-US'))) {
    fail('Size report total does not match the GIF files');
  }

  return {
    files: entries.length,
    sideCounts,
    sideBytes,
    totalBytes,
  };
}

function printSummary(summary) {
  console.log(
    `Gen-1 animated GIF sprites: OK — ${summary.files} files (front ${summary.sideCounts.front}, back ${summary.sideCounts.back}), ` +
      `${summary.totalBytes} bytes (${formatMib(summary.totalBytes)}).`,
  );
  console.log(`  front: ${summary.sideBytes.front} bytes (${formatMib(summary.sideBytes.front)})`);
  console.log(`  back:  ${summary.sideBytes.back} bytes (${formatMib(summary.sideBytes.back)})`);
  console.log(`  output:   ${OUT_ROOT}`);
  console.log(`  manifest: ${MANIFEST_PATH}`);
  console.log(`  report:   ${REPORT_PATH}`);
}

async function main() {
  for (const flag of flags) {
    if (!KNOWN_FLAGS.has(flag)) {
      fail(`Unknown argument ${flag}. Use --help for usage.`);
    }
  }
  if (flags.has('--help') || flags.has('-h')) {
    console.log('Usage: node scripts/download_gif_sprites.mjs [--offline | --refresh | --check]');
    return;
  }
  if (flags.has('--offline') && flags.has('--refresh')) {
    fail('--offline and --refresh cannot be combined');
  }
  if (flags.has('--check') && (flags.has('--offline') || flags.has('--refresh'))) {
    fail('--check cannot be combined with --offline or --refresh');
  }

  if (flags.has('--check')) {
    printSummary(await verifyOutputs());
    return;
  }

  const mode = {
    offline: flags.has('--offline'),
    refresh: flags.has('--refresh'),
  };
  const syncStats = await syncOutputs(mode);
  await buildManifestAndReport();
  const summary = await verifyOutputs();
  console.log(
    `Synced: ${syncStats.reusedFromCache} from cache, ${syncStats.downloaded} downloaded, ${syncStats.written} output file(s) written.`,
  );
  printSummary(summary);
}

main().catch((error) => {
  console.error(`ERROR: ${error?.message ?? error}`);
  process.exitCode = 1;
});
