// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Phase 4J verification: default build init + team order.
import puppeteer from "puppeteer-core";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API = "http://127.0.0.1:8001/api/v1";
const BASE = "http://localhost:5173/";
const OUT = "C:/Users/216/Desktop/f26_DKU590_yw863/pokemon-battle-sim/screenshots";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });

await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "开始游戏");
await clickButton(page, "开始游戏");
await waitText(page, "准备你的队伍");

// ---------- 4J-B: new build auto-selects recommended moves + default nature ----------
await clickButton(page, "构建宝可梦");
await waitText(page, "构建新宝可梦");
await page.evaluate(() => {
  const cell = [...document.querySelectorAll(".species-cell")].find((c) => c.querySelector(".name")?.textContent === "Bulbasaur");
  cell?.click();
});
await waitText(page, "个体配置");
await waitText(page, "4/4", 30000); // auto-selected 4 moves
await sleep(300);
const natureVal = await page.evaluate(() => {
  const sel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === "均衡"));
  return sel?.value;
});
const moveSummary = await page.evaluate(() => {
  const t = document.body.innerText;
  const i = t.indexOf("招式搭配");
  return t.slice(i, i + 80);
});
out("4J-B default nature (expect neutral):", natureVal);
out("4J-B move summary:", JSON.stringify(moveSummary));
await page.screenshot({ path: `${OUT}/4j_01_new_build_autoselect.png`, fullPage: true });
await clickButton(page, "保存到构建池");
await waitText(page, "构建保存池 · 1 只");

// ---------- build a second pokemon ----------
await clickButton(page, "构建宝可梦");
await waitText(page, "构建新宝可梦");
await page.evaluate(() => {
  const cell = [...document.querySelectorAll(".species-cell")].find((c) => c.querySelector(".name")?.textContent === "Charmander");
  cell?.click();
});
await waitText(page, "个体配置");
await waitText(page, "4/4", 30000);
await clickButton(page, "保存到构建池");
await waitText(page, "构建保存池 · 2 只");

// Add both to team in order: Bulbasaur then Charmander.
await page.evaluate(() => {
  const btns = [...document.querySelectorAll("button")].filter((x) => x.textContent.includes("加入队伍"));
  btns.forEach((x) => x.click());
});
await waitText(page, "我的队伍 · 2/6");
await sleep(400);
let orderLine = await page.evaluate(() => {
  const t = document.body.innerText;
  const i = t.indexOf("出战顺序");
  return t.slice(i, i + 80);
});
out("4J-D initial order:", JSON.stringify(orderLine));

// ---------- 4J-D: move first down ----------
await page.evaluate(() => {
  const btn = [...document.querySelectorAll("button")].find((x) => x.textContent.includes("下移") && !x.disabled);
  btn?.click();
});
await sleep(300);
orderLine = await page.evaluate(() => {
  const t = document.body.innerText;
  const i = t.indexOf("出战顺序");
  return t.slice(i, i + 80);
});
out("4J-D after move-down:", JSON.stringify(orderLine));
await page.screenshot({ path: `${OUT}/4j_02_team_reorder.png`, fullPage: true });

// ---------- 4J-D: refresh persistence ----------
await page.reload({ waitUntil: "domcontentloaded" });
await waitText(page, "开始游戏");
await clickButton(page, "开始游戏");
await waitText(page, "准备你的队伍");
await sleep(400);
orderLine = await page.evaluate(() => {
  const t = document.body.innerText;
  const i = t.indexOf("出战顺序");
  return t.slice(i, i + 80);
});
out("4J-D after refresh:", JSON.stringify(orderLine));

// ---------- 4J-D: battle first member = 首发 ----------
await clickButton(page, "开始对战");
await waitText(page, "选择行动", 30000);
await sleep(500);
const playerName = await page.evaluate(() => document.querySelector(".pokemon-battle-card.player .name")?.textContent);
out("4J-D battle first member:", JSON.stringify(playerName));

await b.close();
console.log("=== 4J VERIFY DONE ===");
console.log(log.join("\n"));
