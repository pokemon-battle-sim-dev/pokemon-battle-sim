// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Phase 4E verification + screenshot driver (system Chrome).
import puppeteer from "puppeteer-core";
import fs from "fs";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = "http://localhost:5173";
const API = "http://127.0.0.1:8001";
const OUT = "C:/Users/216/Desktop/f26_DKU590_yw863/pokemon-battle-sim/screenshots";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitForText(page, text, timeout = 30000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
}
async function clickButton(page, text) {
  const ok = await page.evaluate((t) => {
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent.includes(t) && !x.disabled);
    if (b) { b.click(); return true; }
    return false;
  }, text);
  if (!ok) throw new Error("button not found: " + text);
}
async function clickSpecies(page, name) {
  const ok = await page.evaluate((n) => {
    const c = [...document.querySelectorAll(".species-cell")].find((x) => x.querySelector(".name")?.textContent === n);
    if (c) { c.click(); return true; }
    return false;
  }, name);
  if (!ok) throw new Error("species not found: " + name);
}
function move(name, power, dc, mt, pp) {
  return { name, power, accuracy: 100, pp, current_pp: pp, move_type: mt, damage_class: dc, effect_chance: null };
}
function pk(name, hp, moves, extra = {}) {
  return { name, level: 50, types: ["normal"], ability: "none",
    stats: { hp, attack: 100, defense: 100, sp_attack: 100, sp_defense: 100, speed: 100 },
    max_hp: hp, current_hp: hp, moves, ...extra };
}
async function createBattle(player, opponent, mode = "normal") {
  const res = await fetch(`${API}/api/v1/battles`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ player_team: player, opponent_team: opponent, mode }),
  });
  return (await res.json()).battle_id;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox", "--disable-gpu"] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });

  // 1. Landing (ready)
  await page.goto(BASE, { waitUntil: "networkidle2", timeout: 60000 });
  await waitForText(page, "开始游戏", 60000);
  await sleep(400);
  await page.screenshot({ path: `${OUT}/10_landing_ready.png`, fullPage: true });

  // 2. Team builder
  await clickButton(page, "开始游戏");
  await waitForText(page, "准备你的队伍", 30000);

  // 3. Pokemon builder -> Doduo (recommendation + individual config)
  await clickButton(page, "构建宝可梦");
  await page.waitForSelector(".species-cell", { timeout: 30000 });
  await clickSpecies(page, "Doduo");
  await waitForText(page, "个体配置", 30000);
  await waitForText(page, "实战能力值总和", 30000);
  await sleep(600);
  await page.screenshot({ path: `${OUT}/11_pokemon_builder_doduo.png`, fullPage: true });

  // Verify recommendation + strategies + abilities present
  const builderInfo = await page.evaluate(() => ({
    strategies: [...document.querySelectorAll(".strategy-grid button")].map((b) => b.textContent.trim().split("\n")[0]),
    hasAbility: document.body.innerText.includes("特性 ability"),
    hasNature: document.body.innerText.includes("性格倾向"),
    hasTotal: /实战能力值总和：\d+/.test(document.body.innerText),
    abilities: [...document.querySelectorAll("select option")].map((o) => o.textContent.trim()),
  }));
  console.log("BUILDER:", JSON.stringify(builderInfo, null, 2));

  // Close builder, build team via API, enter battle for sprite check
  await clickButton(page, "取消");

  // 4. Battle with controlled teams (sprites + speed)
  const bid = await createBattle(
    [{ id: "p1", pokemon: pk("pikachu", 200, [move("thunder-shock", 40, "special", "electric", 30)]) }],
    [{ id: "o1", pokemon: pk("charmander", 200, [move("scratch", 40, "physical", "normal", 35)]) }]
  );
  await page.evaluate((id) => { location.hash = `#/battle/${id}`; }, bid);
  await waitForText(page, "选择行动", 60000);
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/12_battle_sprites.png`, fullPage: true });

  // Verify sprites: player uses back, opponent uses front
  const spriteInfo = await page.evaluate(() => {
    const player = document.querySelector(".pokemon-battle-card.player img.sprite");
    const opponent = document.querySelector(".pokemon-battle-card.opponent img.sprite");
    const psrc = player?.getAttribute("src") ?? "";
    const osrc = opponent?.getAttribute("src") ?? "";
    return {
      playerSrc: psrc,
      opponentSrc: osrc,
      playerUsesBack: psrc.includes("/back/"),
      opponentUsesFront: osrc.includes("/pokemon/") && !osrc.includes("/back/"),
    };
  });
  console.log("SPRITES:", JSON.stringify(spriteInfo, null, 2));

  // 5. Speed control: fast mode -> submit move -> events all at once (no "播放中")
  await clickButton(page, "快速");
  await sleep(500);
  await clickButton(page, "Fight");
  await waitForText(page, "使用");
  await sleep(300);
  await clickButton(page, "使用");
  await sleep(1200);
  const fastRecent = await page.evaluate(() => ({
    playing: document.body.innerText.includes("播放中"),
    recent: document.querySelector(".recent-battle")?.innerText?.slice(0, 150) ?? "",
  }));
  console.log("FAST MODE:", JSON.stringify(fastRecent, null, 2));

  // 6. Normal mode -> submit move -> should show sequential playback
  await clickButton(page, "正常速度");
  await sleep(500);
  await clickButton(page, "Fight");
  await waitForText(page, "使用");
  await sleep(300);
  await clickButton(page, "使用");
  await sleep(300);
  const normalEarly = await page.evaluate(() => ({
    playing: document.body.innerText.includes("播放中"),
    recent: document.querySelector(".recent-battle")?.innerText?.slice(0, 150) ?? "",
  }));
  console.log("NORMAL MODE (early):", JSON.stringify(normalEarly, null, 2));
  await sleep(3500); // let playback finish
  const normalLate = await page.evaluate(() => ({
    playing: document.body.innerText.includes("播放中"),
    recent: document.querySelector(".recent-battle")?.innerText?.slice(0, 150) ?? "",
  }));
  console.log("NORMAL MODE (late):", JSON.stringify(normalLate, null, 2));

  await browser.close();
  console.log("DONE");
}

main().catch((e) => { console.error(e); process.exit(1); });
