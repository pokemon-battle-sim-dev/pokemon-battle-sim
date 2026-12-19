// Automated layout verification + Retina showcase screenshot generator.
//
// Starts `vite preview` against `frontend/dist`, verifies zero vertical scroll
// and zero HUD/sprite bounding-box overlap on BOTH Desktop and Mobile battle
// arenas, and saves updated 2x screenshots to `--out` (default: ../docs/assets).

import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirnameSafe();
const FRONTEND = path.resolve(__dirname, "..");
const DEFAULT_OUT = path.resolve(FRONTEND, "..", "docs", "assets");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 4173;
const BASE = `http://127.0.0.1:${PORT}`;

function dirnameSafe() {
  return path.dirname(fileURLToPath(import.meta.url));
}

function getArg(flag, fallback) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const OUT = path.resolve(getArg("--out", DEFAULT_OUT));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(250);
  }
  throw new Error(`Preview server did not start at ${url}`);
}

async function clickByText(page, text, selector = "button") {
  const ok = await page.evaluate(
    ({ t, sel }) => {
      const el = [...document.querySelectorAll(sel)].find(
        (x) => !x.disabled && (x.textContent || "").includes(t)
      );
      if (!el) return false;
      el.click();
      return true;
    },
    { t: text, sel: selector }
  );
  if (!ok) throw new Error(`Button not found: "${text}"`);
}

function boxesOverlap(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function assertBattleGeometry(page, label) {
  const report = await page.evaluate(() => {
    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    return {
      innerHeight: window.innerHeight,
      scrollHeight: document.documentElement.scrollHeight,
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      enemyHud: pick(".fighter-hud-enemy"),
      playerHud: pick(".fighter-hud-player"),
      enemyMon: pick(".stage-mon-enemy"),
      playerMon: pick(".stage-mon-player"),
      hudOverflow: [...document.querySelectorAll(".fighter-hud")]
        .map((el) => ({ cls: el.className, diff: el.scrollHeight - el.clientHeight }))
        .filter((x) => x.diff > 2),
      wideOffenders:
        document.documentElement.scrollWidth > window.innerWidth + 2
          ? [...document.querySelectorAll("body *")]
              .filter((el) => {
                const r = el.getBoundingClientRect();
                return r.right > window.innerWidth + 2 && getComputedStyle(el).position !== "fixed";
              })
              .slice(0, 5)
              .map((el) => `${el.tagName}.${(el.className || "").toString().slice(0, 30)}`)
          : [],
    };
  });

  const pairs = [
    ["enemyHud", "enemyMon"],
    ["enemyHud", "playerMon"],
    ["enemyHud", "playerHud"],
    ["playerHud", "enemyMon"],
    ["playerHud", "playerMon"],
    ["enemyMon", "playerMon"],
  ];
  const collisions = [];
  for (const [k1, k2] of pairs) {
    if (boxesOverlap(report[k1], report[k2])) collisions.push(`${k1} <-> ${k2}`);
  }
  const vOverflow = report.scrollHeight - report.innerHeight;
  const hOverflow = report.scrollWidth - report.innerWidth;
  console.log(
    `[GEOMETRY ${label}] viewport=${report.innerWidth}x${report.innerHeight} ` +
      `scroll=${report.scrollWidth}x${report.scrollHeight} (vDiff=${vOverflow}, hDiff=${hOverflow}) ` +
      `collisions=${collisions.length ? collisions.join(", ") : "NONE"}` +
      (report.hudOverflow.length ? ` hudOverflow=${JSON.stringify(report.hudOverflow)}` : "") +
      (report.wideOffenders.length ? ` wide=${report.wideOffenders.join(", ")}` : "")
  );
  if (vOverflow > 2) throw new Error(`[${label}] Vertical overflow detected: +${vOverflow}px`);
  if (hOverflow > 2) throw new Error(`[${label}] Horizontal overflow detected: +${hOverflow}px`);
  if (collisions.length > 0) throw new Error(`[${label}] Overlaps detected: ${collisions.join(", ")}`);
  if (report.hudOverflow.length > 0) throw new Error(`[${label}] HUD internal overflow: ${JSON.stringify(report.hudOverflow)}`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const viteBin = path.join(FRONTEND, "node_modules", "vite", "bin", "vite.js");
  const server = spawn(
    process.execPath,
    [viteBin, "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { cwd: FRONTEND, stdio: "pipe" }
  );

  let browser;
  try {
    await waitForServer(BASE);
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: "new",
      args: ["--no-sandbox", "--disable-gpu"],
    });

    const page = await browser.newPage();
    page.on("pageerror", (err) => console.error("[PAGEERROR]", err.message));
    await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 });

    // Force English for consistent portfolio screenshots.
    await page.evaluateOnNewDocument(() => {
      try {
        localStorage.setItem("pokemon-battle:lang", "en");
      } catch {
        // ignore
      }
    });

    // 1. Landing Page
    await page.goto(BASE, { waitUntil: "networkidle2", timeout: 30000 });
    await page.waitForSelector(".home-hero-v3", { timeout: 15000 });
    await sleep(1000);
    await page.screenshot({ path: path.join(OUT, "screenshot-landing.png"), fullPage: false });
    console.log("[SHOT] screenshot-landing.png");

    // 2. Team Builder (generate 3-mon squad via greedy Quick Starter + pick MCTS AI)
    await clickByText(page, "Team", "nav button");
    await page.waitForSelector(".ai-tier-picker", { timeout: 15000 });
    await clickByText(page, "Quick Starter");
    await page.waitForFunction(() => document.querySelectorAll(".mon-card").length >= 3, { timeout: 15000 });
    await clickByText(page, "MCTS", ".ai-tier-btn");
    await sleep(600);
    await page.screenshot({ path: path.join(OUT, "screenshot-team-builder.png"), fullPage: false });
    console.log("[SHOT] screenshot-team-builder.png");

    // 3. Pokédex
    await clickByText(page, "Pokédex", "nav button");
    await page.waitForSelector(".dex-card, .species-card, .pokedex-grid", { timeout: 15000 }).catch(() => {});
    await sleep(900);
    await page.screenshot({ path: path.join(OUT, "screenshot-pokedex.png"), fullPage: false });
    console.log("[SHOT] screenshot-pokedex.png");

    // 4. Desktop Battle Arena (1280x720) — Zero scroll + Zero overlap
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll("nav button")];
      const battleBtn = btns[btns.length - 1];
      if (battleBtn) battleBtn.click();
    });
    await page.waitForSelector(".battlefield-grid", { timeout: 15000 });
    await sleep(500);
    // Turn on Fast mode so turn execution is crisp for screenshots, then play 1 turn!
    await page.evaluate(() => {
      const btn = document.querySelector('.arena-speed-toggle button');
      if (btn) btn.click();
    });
    await assertBattleGeometry(page, "Desktop-1280x720-main");

    // Open Coach mode + Fight -> Move Selector and verify zero scroll & zero overlap!
    await clickByText(page, "Coach");
    await sleep(400);
    await clickByText(page, "Fight");
    await sleep(300);
    await assertBattleGeometry(page, "Desktop-1280x720-moves-coach");
    await page.screenshot({ path: path.join(OUT, "screenshot-battle.png"), fullPage: false });
    console.log("[SHOT] screenshot-battle.png");

    // 5. Mobile Battle Arena (390x844) — Zero scroll + Zero overlap
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await sleep(400);
    await assertBattleGeometry(page, "Mobile-390x844-moves");
    await page.screenshot({ path: path.join(OUT, "screenshot-battle-mobile.png"), fullPage: false });
    console.log("[SHOT] screenshot-battle-mobile.png");

    // 6. Finish battle quickly in Fast mode on Desktop -> capture full Summary Screen
    await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 2 });
    await clickByText(page, "Coach"); // toggle off for instant turn execution
    // Click the Reset button so we also show a clean fast match against Easy/MCTS -> actually just spam Scald (index 1, 100% acc)!
    for (let i = 0; i < 60; i += 1) {
      const isDone = await page.evaluate(() => Boolean(document.querySelector(".battle-summary-card")));
      if (isDone) break;
      const acted = await page.evaluate(() => {
        const sw = [...document.querySelectorAll(".switch-grid button")].find((b) => !b.disabled);
        if (sw) { sw.click(); return true; }
        const moveCards = [...document.querySelectorAll(".command-move")].filter((b) => !b.disabled);
        if (moveCards.length > 0) {
          // Prefer a 100% acc non-Bounce move card if available
          const pick = moveCards.find((b) => !b.textContent.includes("Bounce")) || moveCards[0];
          pick.click();
          const useBtn = [...document.querySelectorAll(".arena-command-box .nav-btn-primary")].find((b) => !b.disabled);
          if (useBtn) useBtn.click();
          return true;
        }
        const fightBtn = [...document.querySelectorAll(".command-fight")].find((b) => !b.disabled);
        if (fightBtn) { fightBtn.click(); return true; }
        return false;
      });
      if (!acted) break;
      await sleep(140);
    }
    await page.waitForSelector(".battle-summary-card", { timeout: 20000 });
    await sleep(400);
    await page.screenshot({ path: path.join(OUT, "screenshot-battle-summary.png"), fullPage: true });
    console.log("[SHOT] screenshot-battle-summary.png");

    console.log("ALL SCREENSHOTS & GEOMETRY ASSERTIONS PASSED!");
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
