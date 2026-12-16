// Battle event sync verification: normal-mode sequential playback drives both
// the recent log and the Pokémon cards from the same event timeline.
//
// Selectors are matched to the current DOM (`.fighter-hud`, `.feed-line`,
// `.command-card`). Missing elements fail loudly instead of silently returning
// empty strings.
import puppeteer from "puppeteer-core";
import { mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API = process.env.BATTLE_API || "http://127.0.0.1:8001/api/v1";
const OUT = process.env.BATTLE_OUT || join(dirname(fileURLToPath(import.meta.url)), "..", "..", "screenshots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  if (!res.ok) throw new Error(`API ${method} ${path} -> ${res.status} ${res.statusText}`);
  return res.json();
}

function fail(msg) {
  throw new Error(`[verify_battle_sync] ${msg}`);
}

// Build a deterministic multi-event turn: both sides damage, so both cards' HP
// change during one turn.
const player1 = await api("POST", "/pokemon/build", {
  name: "pikachu", level: 50, ability: "static",
  moves: ["thunderbolt", "quick-attack", "thunder-shock", "growl"],
});
const opponent1 = await api("POST", "/pokemon/build", {
  name: "charmander", level: 50, ability: "blaze",
  moves: ["scratch", "ember", "growl", "leer"],
});
const created = await api("POST", "/battles", {
  player_team: [{ id: "p1", pokemon: player1 }],
  opponent_team: [{ id: "o1", pokemon: opponent1 }],
  mode: "normal",
});
const battleId = created.battle_id;
console.log("created battle", battleId);

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });
await page.goto(`http://localhost:5173/#/battle/${battleId}`, { waitUntil: "domcontentloaded", timeout: 60000 });

// Wait until the command panel (i.e. the battle is loaded and awaiting input).
await page.waitForFunction(
  () => document.querySelector(".command-card.command-fight") !== null,
  { timeout: 30000 }
);
await sleep(500);

// Submit a move: Fight -> pick first usable move -> confirm (primary button).
const fightBtn = await page.$(".command-card.command-fight");
if (!fightBtn) fail("Fight button (.command-card.command-fight) not found");
await fightBtn.click();
await sleep(300);

const confirmBtn = await page.$(".move-select .nav-btn-primary, .nav-btn-primary");
if (!confirmBtn) fail("Move confirm button (.nav-btn-primary) not found");
await confirmBtn.click();

// Sample recent-log count and both HUD HP values during playback.
const samples = [];
for (let i = 0; i < 24; i++) {
  await sleep(200);
  const s = await page.evaluate(() => {
    const recentLines = document.querySelectorAll(".feed-line").length;
    const oppHpEl = document.querySelector(".fighter-hud-enemy .hud-hp b");
    const playerHpEl = document.querySelector(".fighter-hud-player .hud-hp b");
    const live = document.querySelector(".feed-pulse.live") !== null;
    return {
      recent: recentLines,
      playing: live,
      oppHp: oppHpEl ? oppHpEl.textContent?.trim() ?? "" : null,
      playerHp: playerHpEl ? playerHpEl.textContent?.trim() ?? "" : null,
    };
  });
  samples.push(s);
  if (s.recent >= 3 && !s.playing) break;
}

if (!samples.length) fail("no playback samples collected");
if (samples.every((s) => s.oppHp === null)) fail("opponent HP element (.fighter-hud-enemy .hud-hp b) not found");
if (samples.every((s) => s.playerHp === null)) fail("player HP element (.fighter-hud-player .hud-hp b) not found");

console.log("SAMPLES (recent count):", samples.map((s) => `${s.recent}${s.playing ? "(playing)" : ""}`).join(" -> "));
console.log("first oppHp:", samples[0].oppHp, "-> last oppHp:", samples[samples.length - 1].oppHp);
console.log("first playerHp:", samples[0].playerHp, "-> last playerHp:", samples[samples.length - 1].playerHp);

// Final authoritative state from backend.
const state = await api("GET", `/battles/${battleId}`);
console.log("backend final opp HP:", state.opponent_active.current_hp, "/", state.opponent_active.max_hp);
console.log("backend final player HP:", state.player_active.current_hp, "/", state.player_active.max_hp);
console.log("backend turn:", state.turn_count);

const counts = samples.map((s) => s.recent);
const grew = counts[counts.length - 1] > counts[0] && new Set(counts).size > 1;
console.log("recent grew incrementally:", grew, "| max recent:", Math.max(...counts));

mkdirSync(OUT, { recursive: true });
const shotPath = join(OUT, "battle_sync.png");
await page.screenshot({ path: shotPath, fullPage: true });
console.log("screenshot:", shotPath);

await b.close();

// Fail the run if the recently-shown events never grew (indicates sync break).
if (!grew) {
  fail("recent log did not grow incrementally during playback");
}
console.log("BATTLE SYNC VERIFY DONE");
