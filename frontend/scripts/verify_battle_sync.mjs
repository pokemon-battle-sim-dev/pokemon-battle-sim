// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Battle event sync verification: normal-mode sequential playback drives both
// the recent log and the Pokémon cards from the same event timeline.
import puppeteer from "puppeteer-core";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API = "http://127.0.0.1:8001/api/v1";
const OUT = "C:/Users/216/Desktop/f26_DKU590_yw863/pokemon-battle-sim/screenshots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  return res.json();
}

function move(name, power, dc, mt) {
  return { name, power, accuracy: 100, pp: 30, current_pp: 30, move_type: mt, damage_class: dc, effect_chance: null };
}

// Build a deterministic multi-event turn: fast player with a damaging move, and
// an opponent that also damages (so both cards' HP change during one turn).
const player1 = await api("POST", "/pokemon/build", {
  name: "pikachu", level: 50, ability: "static",
  moves: ["thunderbolt", "quick-attack", "thunder-shock", "growl"],
});
const opponent1 = await api("POST", "/pokemon/build", {
  name: "charmander", level: 50, ability: "blaze",
  moves: ["scratch", "ember", "growl", "leer"],
});
const playerTeam = [{ id: "p1", pokemon: player1 }];
const opponentTeam = [{ id: "o1", pokemon: opponent1 }];
const created = await api("POST", "/battles", {
  player_team: playerTeam, opponent_team: opponentTeam, mode: "normal",
});
const battleId = created.battle_id;
console.log("created battle", battleId);

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });
await page.goto(`http://localhost:5173/#/battle/${battleId}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await page.waitForFunction(() => document.body.innerText.includes("选择行动"), { timeout: 30000 });
await sleep(500);

// Submit a move (Fight -> first move -> 使用).
await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Fight"));
  btn?.click();
});
await page.waitForFunction(() => document.body.innerText.includes("使用"), { timeout: 10000 });
await page.evaluate(() => {
  const grid = document.querySelector(".btn-grid");
  const btns = grid ? [...grid.querySelectorAll("button")] : [];
  const first = btns.find((x) => !x.disabled);
  first?.click();
});
await sleep(200);
await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("使用"));
  btn?.click();
});

// Sample the recent-log length and the opponent card HP during playback.
const samples = [];
for (let i = 0; i < 20; i++) {
  await sleep(200);
  const s = await page.evaluate(() => {
    const recentLines = document.querySelectorAll(".recent-battle .event-line").length;
    const playing = document.body.innerText.includes("播放中");
    const oppHp = document.querySelector(".pokemon-battle-card.opponent .hp-num")?.textContent?.trim() ?? "";
    const playerHp = document.querySelector(".pokemon-battle-card.player .hp-num")?.textContent?.trim() ?? "";
    return { recent: recentLines, playing, oppHp, playerHp };
  });
  samples.push(s);
  if (s.recent >= 3 && !s.playing) break;
}
console.log("SAMPLES (recent count over time):", samples.map((s) => `${s.recent}${s.playing ? "(playing)" : ""}`).join(" -> "));
console.log("first oppHp:", samples[0].oppHp, "-> last oppHp:", samples[samples.length - 1].oppHp);
console.log("first playerHp:", samples[0].playerHp, "-> last playerHp:", samples[samples.length - 1].playerHp);

// Final state from backend
const state = await api("GET", `/battles/${battleId}`);
console.log("backend final opp HP:", state.opponent_active.current_hp, "/", state.opponent_active.max_hp);
console.log("backend final player HP:", state.player_active.current_hp, "/", state.player_active.max_hp);
console.log("backend turn:", state.turn_count);

// Confirm recent count grew (sequential, not all-at-once).
const counts = samples.map((s) => s.recent);
const grew = counts[counts.length - 1] > counts[0] && new Set(counts).size > 1;
console.log("recent grew incrementally:", grew, "| max recent:", Math.max(...counts));

await page.screenshot({ path: `${OUT}/4g_07_battle_sync.png`, fullPage: true });
await b.close();
console.log("BATTLE SYNC VERIFY DONE");
