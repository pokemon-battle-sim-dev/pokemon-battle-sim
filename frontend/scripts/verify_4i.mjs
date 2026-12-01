// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Phase 4I browser/network/offline verification.
import puppeteer from "puppeteer-core";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API = "http://127.0.0.1:8001/api/v1";
const BASE = "http://localhost:5173/";
const OUT = "C:/Users/216/Desktop/f26_DKU590_yw863/pokemon-battle-sim/screenshots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(m, p, b) {
  const r = await fetch(`${API}${p}`, { method: m, headers: { "Content-Type": "application/json" }, body: b ? JSON.stringify(b) : undefined });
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

const log = [];
const out = (...a) => { log.push(a.join(" ")); console.log(...a); };

// Track external requests for the network audit.
const requests = [];
function isLocal(url) {
  return url.startsWith("http://localhost:5173") || url.startsWith("http://127.0.0.1");
}

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });
page.on("request", (req) => requests.push(req.url()));

// ---------- 1. Pokedex list (thumb) + detail (full) ----------
await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "开始游戏");
await clickButton(page, "开始游戏");
await waitText(page, "准备你的队伍");
await clickButton(page, "宝可梦图鉴");
await waitText(page, "宝可梦图鉴");
await sleep(500);
const listImg = await page.evaluate(() => document.querySelector(".species-cell img")?.getAttribute("src"));
out("1. 图鉴列表缩略图:", listImg, "| thumb?", (listImg || "").startsWith("/pokemon_thumbnails/"));
await page.screenshot({ path: `${OUT}/4i_01_pokedex_list.png`, fullPage: true });

await page.evaluate(() => document.querySelector(".species-cell")?.click());
await waitText(page, "选为出战宝可梦并去构筑");
await sleep(400);
const detailImg = await page.evaluate(() => document.querySelector(".detail-head img")?.getAttribute("src"));
out("2. 图鉴详情大图:", detailImg, "| full?", (detailImg || "").startsWith("/pokemon/"));
await page.screenshot({ path: `${OUT}/4i_02_pokedex_detail.png`, fullPage: true });

// ---------- 2. Team builder (thumb) ----------
await page.evaluate(() => { window.location.hash = ""; });
await clickButton(page, "返回图鉴列表");
await waitText(page, "宝可梦图鉴");
await clickButton(page, "返回队伍设置");
await waitText(page, "准备你的队伍");
await clickButton(page, "构建宝可梦");
await waitText(page, "构建新宝可梦");
await sleep(400);
const builderGridImg = await page.evaluate(() => document.querySelector(".species-cell img")?.getAttribute("src"));
out("3. 构筑物种网格缩略图:", builderGridImg, "| thumb?", (builderGridImg || "").startsWith("/pokemon_thumbnails/"));
await page.evaluate(() => document.querySelector(".species-cell")?.click());
await waitText(page, "个体配置");
await sleep(400);
const builderPreviewImg = await page.evaluate(() => {
  const imgs = [...document.querySelectorAll("img")];
  return imgs.map((i) => i.getAttribute("src")).filter((s) => s && s.startsWith("/pokemon"));
});
out("4. 构筑个体预览图:", JSON.stringify(builderPreviewImg));
await clickButton(page, "取消");

// ---------- 3. Battle (full) + move hover + refresh ----------
const player = await api("POST", "/pokemon/build", { name: "pikachu", ability: "static", moves: ["thunderbolt", "quick-attack", "growl", "thunder-wave"] });
const opp = await api("POST", "/pokemon/build", { name: "charizard", ability: "blaze", moves: ["flamethrower", "ember", "scratch", "growl"] });
const battle = await api("POST", "/battles", { player_team: [{ id: "p1", pokemon: player }], opponent_team: [{ id: "o1", pokemon: opp }], mode: "normal" });
await page.goto(`${BASE}#/battle/${battle.battle_id}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "选择行动");
await sleep(500);
const battleImgs = await page.evaluate(() => ({
  player: document.querySelector(".pokemon-battle-card.player img.sprite")?.getAttribute("src"),
  opponent: document.querySelector(".pokemon-battle-card.opponent img.sprite")?.getAttribute("src"),
}));
out("5. 战斗双方大图:", JSON.stringify(battleImgs), "| full?", (battleImgs.player || "").startsWith("/pokemon/") && (battleImgs.opponent || "").startsWith("/pokemon/"));
await page.screenshot({ path: `${OUT}/4i_03_battle.png`, fullPage: true });

// Move hover detail
await clickButton(page, "Fight");
await waitText(page, "使用");
await sleep(300);
await page.hover(".btn-cell button");
await sleep(400);
const tooltip = await page.evaluate(() => ({
  exists: !!document.querySelector(".move-tooltip"),
  title: document.querySelector(".move-tooltip .tt-title")?.textContent ?? "",
  effect: document.querySelector(".move-tooltip .tt-effect")?.textContent ?? "",
  priority: document.querySelector(".move-tooltip .tt-grid")?.textContent ?? "",
}));
out("6. 战斗招式悬停详情:", JSON.stringify(tooltip));
out("   悬停显示:", tooltip.exists && tooltip.title.length > 0);
await page.screenshot({ path: `${OUT}/4i_04_move_hover.png`, fullPage: true });
await clickButton(page, "返回");

// Refresh image restore
await page.reload({ waitUntil: "domcontentloaded" });
await waitText(page, "选择行动");
await sleep(500);
const refreshImgs = await page.evaluate(() => ({
  player: document.querySelector(".pokemon-battle-card.player img.sprite")?.getAttribute("src"),
  oppLoaded: (() => { const i = document.querySelector(".pokemon-battle-card.opponent img.sprite"); return i ? i.naturalWidth > 0 : false; })(),
  playerLoaded: (() => { const i = document.querySelector(".pokemon-battle-card.player img.sprite"); return i ? i.naturalWidth > 0 : false; })(),
}));
out("7. 刷新后图片:", JSON.stringify(refreshImgs));

// ---------- 4. Network audit ----------
const external = requests.filter((u) => !isLocal(u));
out("8. Network 审计: 总请求", requests.length, "| 外部请求", external.length);
if (external.length) out("   外部请求样例:", JSON.stringify(external.slice(0, 5)));

await b.close();

// ---------- 5. Offline simulation (block all non-localhost) ----------
const b2 = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const p2 = await b2.newPage();
await p2.setViewport({ width: 1280, height: 1000 });
await p2.setRequestInterception(true);
let blocked = 0;
p2.on("request", (req) => {
  if (!isLocal(req.url())) { blocked += 1; req.abort(); }
  else req.continue();
});
await p2.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(p2, "开始游戏");
await clickButton(p2, "开始游戏");
await waitText(p2, "准备你的队伍");
await clickButton(p2, "宝可梦图鉴");
await waitText(p2, "宝可梦图鉴");
await sleep(500);
const offlineListImgLoaded = await p2.evaluate(() => {
  const i = document.querySelector(".species-cell img");
  return i ? i.naturalWidth > 0 : false;
});
out("9. 断网模拟(阻断外网): 图鉴缩略图仍加载:", offlineListImgLoaded, "| 被阻断的外部请求:", blocked);
await p2.goto(`${BASE}#/battle/${battle.battle_id}`, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(p2, "选择行动");
await sleep(500);
const offlineBattleLoaded = await p2.evaluate(() => {
  const p = document.querySelector(".pokemon-battle-card.player img.sprite");
  const o = document.querySelector(".pokemon-battle-card.opponent img.sprite");
  return { player: p ? p.naturalWidth > 0 : false, opponent: o ? o.naturalWidth > 0 : false };
});
out("10. 断网模拟: 战斗图片仍加载:", JSON.stringify(offlineBattleLoaded), "| 累计被阻断外部请求:", blocked);
await b2.close();

console.log("=== 4I VERIFY DONE ===");
console.log(log.join("\n"));
