// AI-GENERATED: This file was developed with AI assistance (Codex and DeepSeek). See README.md "AI Acknowledgement" and AI_USAGE.md for details.
// Phase 4G end-to-end verification (Puppeteer + system Chrome).
import puppeteer from "puppeteer-core";

const OUT = "C:/Users/216/Desktop/f26_DKU590_yw863/pokemon-battle-sim/screenshots";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const BASE = "http://localhost:5173/";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitText(page, text, timeout = 60000) {
  await page.waitForFunction(
    (t) => document.body.innerText.includes(t),
    { timeout },
    text
  );
}

async function clickButton(page, text) {
  const ok = await page.evaluate((t) => {
    const btn = [...document.querySelectorAll("button")].find((b) => b.textContent.includes(t));
    if (btn) { btn.click(); return true; }
    return false;
  }, text);
  if (!ok) throw new Error(`button not found: ${text}`);
}

const b = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
const page = await b.newPage();
await page.setViewport({ width: 1280, height: 1000, deviceScaleFactor: 2 });

const log = [];
const out = (...a) => { log.push(a.join(" ")); console.log(...a); };

// ---------- 1. Land -> team ----------
await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 60000 });
await waitText(page, "开始游戏");
await clickButton(page, "开始游戏");
await waitText(page, "准备你的队伍");
out("STEP1 land->team OK");

// ---------- 2. Build Bulbasaur into pool ----------
await clickButton(page, "构建宝可梦");
await waitText(page, "构建新宝可梦");
await page.waitForFunction(() => [...document.querySelectorAll(".species-cell .name")].some((n) => n.textContent === "Bulbasaur"), { timeout: 30000 });
await page.evaluate(() => {
  const cell = [...document.querySelectorAll(".species-cell")].find((c) => c.querySelector(".name")?.textContent === "Bulbasaur");
  cell?.click();
});
await waitText(page, "个体配置");
await sleep(1500); // let recommendation load
// Switch strategy to auto-select 4 moves, then save.
await clickButton(page, "物理强攻");
await waitText(page, "4/4", 30000);
await clickButton(page, "保存到构建池");
await waitText(page, "构建保存池 · 1 只", 30000);
out("STEP2 build Bulbasaur OK");

// Add to team
await clickButton(page, "加入队伍");
await sleep(400);
await waitText(page, "我的队伍 · 1/6");
out("STEP3 add to team OK");

// ---------- 4. Navigate to pokedex and back (persistence) ----------
await clickButton(page, "宝可梦图鉴");
await waitText(page, "宝可梦图鉴");
await sleep(400);
await clickButton(page, "返回队伍设置");
await waitText(page, "准备你的队伍");
await sleep(400);
const afterNav = await page.evaluate(() => document.body.innerText);
out("STEP4 pool preserved:", afterNav.includes("构建保存池 · 1 只"));
out("STEP4 team preserved:", afterNav.includes("我的队伍 · 1/6"));
await page.screenshot({ path: `${OUT}/4g_01_team_persisted_after_nav.png`, fullPage: true });

// ---------- 5. Refresh (sessionStorage) ----------
await page.reload({ waitUntil: "domcontentloaded" });
await waitText(page, "开始游戏");
await clickButton(page, "开始游戏");
await waitText(page, "准备你的队伍");
await sleep(400);
const afterRefresh = await page.evaluate(() => document.body.innerText);
out("STEP5 pool after refresh:", afterRefresh.includes("构建保存池 · 1 只"));
out("STEP5 team after refresh:", afterRefresh.includes("我的队伍 · 1/6"));
await page.screenshot({ path: `${OUT}/4g_02_team_persisted_after_refresh.png`, fullPage: true });

// ---------- 6. Pokedex sort + filter ----------
await clickButton(page, "宝可梦图鉴");
await waitText(page, "宝可梦图鉴");
await sleep(500);
const firstAsc = await page.evaluate(() => document.querySelector(".species-cell .dex")?.textContent);
out("STEP6 default first dex (expect #001):", firstAsc);
await page.screenshot({ path: `${OUT}/4g_03_pokedex_asc.png`, fullPage: true });

// Desc
await page.evaluate(() => {
  const sel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === "编号降序"));
  sel.value = "desc";
  sel.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(400);
const firstDesc = await page.evaluate(() => document.querySelector(".species-cell .dex")?.textContent);
out("STEP6 desc first dex (expect #151):", firstDesc);
await page.screenshot({ path: `${OUT}/4g_04_pokedex_desc.png`, fullPage: true });
// Grass filter (target the type filter select specifically)
await page.evaluate(() => {
  const sel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === "全部属性"));
  sel.value = "grass";
  sel.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(400);
const grassNames = await page.evaluate(() => [...document.querySelectorAll(".species-cell .name")].map((n) => n.textContent).slice(0, 12));
out("STEP6 grass filter sample:", grassNames.join(","));
// reset to asc + clear filter
await page.evaluate(() => {
  const sortSel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === "编号升序"));
  sortSel.value = "asc";
  sortSel.dispatchEvent(new Event("change", { bubbles: true }));
  const typeSel = [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === "全部属性"));
  typeSel.value = "";
  typeSel.dispatchEvent(new Event("change", { bubbles: true }));
});
await sleep(300);

// ---------- 7. Quick build from detail ----------
await page.evaluate(() => {
  const cell = [...document.querySelectorAll(".species-cell")].find((c) => c.querySelector(".name")?.textContent === "Bulbasaur");
  cell?.click();
});
await waitText(page, "选为出战宝可梦并去构筑");
await page.screenshot({ path: `${OUT}/4g_05_detail_with_build_button.png`, fullPage: true });
await clickButton(page, "选为出战宝可梦并去构筑");
await waitText(page, "构建新宝可梦");
await sleep(500);
const preSelected = await page.evaluate(() => document.body.innerText.includes("Bulbasaur"));
out("STEP7 builder pre-selected Bulbasaur:", preSelected);
// cancel to avoid polluting
await clickButton(page, "取消");
await sleep(300);

// ---------- 8. Manual move browser ----------
await clickButton(page, "构建宝可梦");
await waitText(page, "构建新宝可梦");
await page.evaluate(() => {
  const cell = [...document.querySelectorAll(".species-cell")].find((c) => c.querySelector(".name")?.textContent === "Doduo");
  cell?.click();
});
await waitText(page, "个体配置");
await sleep(800);
await clickButton(page, "高级手动");
await waitText(page, "可学习招式");
await sleep(500);
const manualInfo = await page.evaluate(() => {
  const t = document.body.innerText;
  const i = t.indexOf("可学习招式");
  return t.slice(i, i + 80);
});
out("STEP8 manual browser:", JSON.stringify(manualInfo));
await page.screenshot({ path: `${OUT}/4g_06_manual_move_browser.png`, fullPage: true });
// search filter
await page.type('input[placeholder="搜索招式…"]', "sky");
await sleep(400);
const filtered = await page.evaluate(() => {
  const t = document.body.innerText;
  const i = t.indexOf("可学习招式");
  return t.slice(i, i + 100);
});
out("STEP8 after search 'sky':", JSON.stringify(filtered));
await clickButton(page, "取消");
await sleep(300);

await b.close();
console.log("=== VERIFY DONE ===");
console.log(log.join("\n"));
