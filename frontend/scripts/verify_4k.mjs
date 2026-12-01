// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
import puppeteer from "puppeteer-core";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const API = "http://127.0.0.1:8001/api/v1";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(m, p, b) {
  const r = await fetch(`${API}${p}`, {
    method: m,
    headers: { "Content-Type": "application/json" },
    body: b ? JSON.stringify(b) : undefined,
  });
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}

const p1 = await api("POST", "/pokemon/build", { name: "bulbasaur", ability: "overgrow", moves: ["tackle", "vine-whip", "growl", "leech-seed"] });
const p2 = await api("POST", "/pokemon/build", { name: "charmander", ability: "blaze", moves: ["scratch", "ember", "growl", "leer"] });
const p3 = await api("POST", "/pokemon/build", { name: "squirtle", ability: "torrent", moves: ["tackle", "water-gun", "tail-whip", "withdraw"] });
const p4 = await api("POST", "/pokemon/build", { name: "pikachu", ability: "static", moves: ["thunder-shock", "quick-attack", "growl", "thunder-wave"] });

const seed = {
  schemaVersion: 1,
  pool: [
    { id: "pool-squirtle", pokemon: p3 },
    { id: "pool-pikachu", pokemon: p4 },
  ],
  team: [
    { id: "team-bulbasaur", pokemon: p1 },
    { id: "team-charmander", pokemon: p2 },
  ],
};

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const p = await b.newPage();
await p.setViewport({ width: 1280, height: 1000 });

// Seed sessionStorage, then reload so the provider hydrates from it.
await p.goto("http://localhost:5173/", { waitUntil: "domcontentloaded", timeout: 60000 });
await p.waitForFunction(() => document.body.innerText.includes("开始游戏"), { timeout: 60000 });
await p.evaluate((d) => sessionStorage.setItem("pokemon-battle:team-builder:v1", JSON.stringify(d)), seed);
await p.reload({ waitUntil: "domcontentloaded" });
await p.waitForFunction(() => document.body.innerText.includes("开始游戏"), { timeout: 60000 });
await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.includes("开始游戏"))?.click());
await p.waitForFunction(() => document.body.innerText.includes("准备你的队伍"), { timeout: 30000 });
await sleep(800);

const snapshot = () =>
  p.evaluate(() => ({
    order: document.body.innerText.match(/出战顺序：(.+)/)?.[1] ?? "",
    poolBtns: [...document.querySelectorAll(".pool-slot button")].map((b) => b.textContent.trim()),
    teamBtns: [...document.querySelectorAll(".team-slot button")].map((b) => b.textContent.trim()),
    hasUpDown: document.body.innerText.includes("上移") || document.body.innerText.includes("下移"),
    hasJoinBtn: [...document.querySelectorAll("button")].some((b) => b.textContent.includes("加入队伍")),
    teamCount: document.querySelectorAll(".team-slot").length,
    poolCount: document.querySelectorAll(".pool-slot").length,
    firstBadge: document.querySelector(".team-slot .slot-badge")?.textContent?.trim() ?? "",
  }));

console.log("INITIAL:", JSON.stringify(await snapshot()));

// 4K-B: drag team slot 0 -> slot 1 (reorder)
{
  const slots = await p.$$(".team-slot");
  const a = await slots[0].boundingBox();
  const bb = await slots[1].boundingBox();
  await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await p.mouse.down();
  await sleep(80);
  await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 24, { steps: 6 });
  await sleep(80);
  await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 12 });
  await sleep(80);
  await p.mouse.up();
  await sleep(700);
}
console.log("AFTER REORDER:", JSON.stringify(await snapshot()));

// 4K-C: drag pool slot 0 -> team drop zone
{
  const poolSlots = await p.$$(".pool-slot");
  const ps = await poolSlots[0].boundingBox();
  const dz = await p.$(".team-drop-zone");
  const dzb = await dz.boundingBox();
  await p.mouse.move(ps.x + ps.width / 2, ps.y + ps.height / 2);
  await p.mouse.down();
  await sleep(80);
  await p.mouse.move(ps.x + ps.width / 2, ps.y + ps.height / 2 + 24, { steps: 6 });
  await sleep(80);
  await p.mouse.move(dzb.x + dzb.width / 2, dzb.y + dzb.height / 2, { steps: 15 });
  await sleep(80);
  await p.mouse.up();
  await sleep(700);
}
console.log("AFTER DROP-IN:", JSON.stringify(await snapshot()));

// refresh persistence (sessionStorage survives reload)
await p.reload({ waitUntil: "domcontentloaded" });
await p.waitForFunction(() => document.body.innerText.includes("开始游戏"), { timeout: 60000 });
await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => x.textContent.includes("开始游戏"))?.click());
await p.waitForFunction(() => document.body.innerText.includes("准备你的队伍"), { timeout: 30000 });
await sleep(800);
console.log("AFTER REFRESH:", JSON.stringify(await snapshot()));

await b.close();
console.log("DONE");
