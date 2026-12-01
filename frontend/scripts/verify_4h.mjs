// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Phase 4H end-to-end verification.
import puppeteer from "puppeteer-core";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API = "http://127.0.0.1:8001/api/v1";
const BASE = "http://localhost:5173/";
const OUT = "C:/Users/216/Desktop/f26_DKU590_yw863/pokemon-battle-sim/screenshots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(method, path, body) {
  const r = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return r.status === 204 ? null : r.json();
}
async function waitText(page, text, timeout = 60000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
}
async function clickButton(page, text) {
  const ok = await page.evaluate((t) => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(t));
    if (b) { b.click(); return true; }
    return false;
  }, text);
  if (!ok) throw new Error(`button not found: ${text}`);
}

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });
const log = [];
const out = (...a) => { log.push(a.join(" ")); console.log(...a); };

// ---------- 4H-A: builder species sort + filter ----------
await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "开始游戏");
await clickButton(page, "开始游戏");
await waitText(page, "准备你的队伍");
await clickButton(page, "构建宝可梦");
await waitText(page, "构建新宝可梦");
await waitText(page, "编号升序");
const firstAsc = await page.evaluate(() => document.querySelector(".species-cell .dex")?.textContent);
out("4H-A default first (expect #001):", firstAsc);
await page.screenshot({ path: `${OUT}/4h_01_builder_species_asc.png`, fullPage: true });
// desc
await page.evaluate(() => {
  const s = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.textContent === "编号降序"));
  s.value = "desc"; s.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(300);
const firstDesc = await page.evaluate(() => document.querySelector(".species-cell .dex")?.textContent);
out("4H-A desc first (expect #151):", firstDesc);
// grass filter
await page.evaluate(() => {
  const s = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.textContent === "全部属性"));
  s.value = "grass"; s.dispatchEvent(new Event("change", { bubbles: true }));
  const sort = [...document.querySelectorAll("select")].find((x) => [...x.options].some((o) => o.textContent === "编号升序"));
  sort.value = "asc"; sort.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(300);
const grass = await page.evaluate(() => [...document.querySelectorAll(".species-cell .name")].map((n) => n.textContent).slice(0, 6));
out("4H-A grass filter:", grass.join(","));
await page.screenshot({ path: `${OUT}/4h_02_builder_species_grass.png`, fullPage: true });
await clickButton(page, "取消");

// ---------- 4H-B + 4H-D: battle local images + refresh ----------
const player = await api("POST", "/pokemon/build", { name: "pikachu", ability: "static", moves: ["thunderbolt", "quick-attack", "growl", "thunder-wave"] });
const opp = await api("POST", "/pokemon/build", { name: "charizard", ability: "blaze", moves: ["flamethrower", "ember", "scratch", "growl"] });
const b1 = await api("POST", "/battles", { player_team: [{ id: "p1", pokemon: player }], opponent_team: [{ id: "o1", pokemon: opp }], mode: "normal" });
await page.goto(`${BASE}#/battle/${b1.battle_id}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "选择行动");
await sleep(600);
const imgBefore = await page.evaluate(() => ({
  player: document.querySelector(".pokemon-battle-card.player img.sprite")?.getAttribute("src"),
  opponent: document.querySelector(".pokemon-battle-card.opponent img.sprite")?.getAttribute("src"),
}));
out("4H-B image srcs:", JSON.stringify(imgBefore));
out("4H-B uses local /pokemon/:", (imgBefore.player || "").startsWith("/pokemon/") && (imgBefore.opponent || "").startsWith("/pokemon/"));
await page.screenshot({ path: `${OUT}/4h_03_battle_local_images.png`, fullPage: true });

// Refresh and confirm images still resolve to local paths (and actually load).
await page.reload({ waitUntil: "domcontentloaded" });
await waitText(page, "选择行动");
await sleep(600);
const imgAfter = await page.evaluate(() => {
  const p = document.querySelector(".pokemon-battle-card.player img.sprite");
  const o = document.querySelector(".pokemon-battle-card.opponent img.sprite");
  return {
    player: p?.getAttribute("src"),
    opponent: o?.getAttribute("src"),
    playerLoaded: p ? (p.naturalWidth > 0) : false,
    opponentLoaded: o ? (o.naturalWidth > 0) : false,
  };
});
out("4H-D after refresh srcs:", JSON.stringify({ player: imgAfter.player, opponent: imgAfter.opponent }));
out("4H-D images actually loaded (naturalWidth>0):", imgAfter.playerLoaded, imgAfter.opponentLoaded);
await page.screenshot({ path: `${OUT}/4h_04_battle_refresh_images.png`, fullPage: true });

// ---------- 4H-C: forced switch button clickable + completes ----------
const frail = await api("POST", "/pokemon/build", { name: "pikachu", ability: "static", stats_override: { hp: 1, attack: 50, defense: 5, "special-attack": 50, "special-defense": 5, speed: 90 }, moves: ["thunder-shock", "quick-attack", "growl", "thunder-wave"] });
const reserve = await api("POST", "/pokemon/build", { name: "bulbasaur", ability: "overgrow", moves: ["tackle", "vine-whip", "growl", "leech-seed"] });
const strong = await api("POST", "/pokemon/build", { name: "charizard", ability: "blaze", stats_override: { hp: 100, attack: 255, defense: 100, "special-attack": 255, "special-defense": 100, speed: 50 }, moves: ["flamethrower", "ember", "scratch", "growl"] });
const b2 = await api("POST", "/battles", { player_team: [{ id: "p1", pokemon: frail }, { id: "p2", pokemon: reserve }], opponent_team: [{ id: "o1", pokemon: strong }], mode: "normal" });
await page.goto(`${BASE}#/battle/${b2.battle_id}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "选择行动");
await clickButton(page, "Fight");
await waitText(page, "使用");
await page.evaluate(() => { const g = document.querySelector(".btn-grid"); const bs = g ? [...g.querySelectorAll("button")] : []; bs.find((x) => !x.disabled)?.click(); });
await sleep(150);
await clickButton(page, "使用");
await waitText(page, "选择替补宝可梦", 30000);
await sleep(500);
const btnState = await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("替换上场"));
  return { disabled: btn?.disabled ?? null };
});
out("4H-C replace button disabled (expect false):", btnState.disabled);
await page.screenshot({ path: `${OUT}/4h_05_forced_switch.png`, fullPage: true });
// Click the reserve switch and verify it completes.
await clickButton(page, "替换上场");
await waitText(page, "选择行动", 30000);
await sleep(400);
const postSwitch = await page.evaluate(() => document.body.innerText);
out("4H-C switch completed (turn advanced / back to action):", postSwitch.includes("选择行动"));
const finalState = await api("GET", `/battles/${b2.battle_id}`);
out("4H-C backend after switch: turn", finalState.turn_count, "| player active", finalState.player_active.name, "| hp", finalState.player_active.current_hp);

await b.close();
console.log("=== 4H VERIFY DONE ===");
console.log(log.join("\n"));
