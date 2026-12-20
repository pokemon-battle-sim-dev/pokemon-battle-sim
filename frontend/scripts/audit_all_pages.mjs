// Automated responsive layout audit across EVERY page & viewport.
// Visits Landing, Wizard Steps 1-4 (Mode, AI, Player Team, AI Squad + Custom),
// Pokédex, Account Modal, Desktop Arena, and Mobile Arena at:
//   - Desktop wide:   1440x900
//   - Desktop laptop: 1280x720
//   - Mobile phone:    390x844
// Checks horizontal overflow, battle arena HUD/sprite overlap + zero vertical
// scroll, header control overlap, and saves screenshots to `--out` for visual review.

import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(__dirname, "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 4174;
const BASE = `http://127.0.0.1:${PORT}`;

const outIdx = process.argv.indexOf("--out");
const OUT = outIdx >= 0 && process.argv[outIdx + 1]
  ? path.resolve(process.argv[outIdx + 1])
  : path.resolve(FRONTEND, "..", "audit_shots");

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

function overlaps(a, b) {
  if (!a || !b) return false;
  return !(a.right <= b.left + 1 || a.left >= b.right - 1 || a.bottom <= b.top + 1 || a.top >= b.bottom - 1);
}

async function clickText(page, text, selector = "button") {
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
  if (!ok) throw new Error(`Button not found: "${text}" (${selector})`);
}

async function auditPage(page, label, { shot, checkArena = false } = {}) {
  const report = await page.evaluate(() => {
    const headerItems = [...document.querySelectorAll("header button")].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        label: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24),
        left: r.left, top: r.top, right: r.right, bottom: r.bottom,
      };
    });

    const pick = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };

    const wideOffenders = [];
    if (document.documentElement.scrollWidth > window.innerWidth + 2) {
      for (const el of document.querySelectorAll("body *")) {
        const r = el.getBoundingClientRect();
        const st = getComputedStyle(el);
        if (r.right > window.innerWidth + 2 && r.width > 0 && st.position !== "fixed" && st.overflow !== "hidden") {
          wideOffenders.push(`${el.tagName}.${(el.className || "").toString().split(" ")[0]}(+${Math.round(r.right - window.innerWidth)}px)`);
          if (wideOffenders.length >= 5) break;
        }
      }
    }

    const headerRightOverflow = headerItems.filter((h) => h.right > window.innerWidth + 2).map((h) => h.label);

    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      headerItems,
      headerRightOverflow,
      wideOffenders,
      arena: {
        enemyHud: pick(".fighter-hud-enemy"),
        playerHud: pick(".fighter-hud-player"),
        enemyMon: pick(".stage-mon-enemy"),
        playerMon: pick(".stage-mon-player"),
      },
      hudOverflow: [...document.querySelectorAll(".fighter-hud")]
        .map((el) => ({ cls: el.className, diff: el.scrollHeight - el.clientHeight }))
        .filter((x) => x.diff > 2),
    };
  });

  const headerCollisions = [];
  for (let i = 0; i < report.headerItems.length; i += 1) {
    for (let j = i + 1; j < report.headerItems.length; j += 1) {
      const a = report.headerItems[i];
      const b = report.headerItems[j];
      // Ignore parent/child containment (e.g. nothing expected inside header buttons)
      if (overlaps(a, b)) headerCollisions.push(`${a.label}<->${b.label}`);
    }
  }

  const arenaCollisions = [];
  if (checkArena) {
    const keys = ["enemyHud", "playerHud", "enemyMon", "playerMon"];
    for (let i = 0; i < keys.length; i += 1) {
      for (let j = i + 1; j < keys.length; j += 1) {
        if (overlaps(report.arena[keys[i]], report.arena[keys[j]])) {
          arenaCollisions.push(`${keys[i]}<->${keys[j]}`);
        }
      }
    }
  }

  const hDiff = report.scrollWidth - report.innerWidth;
  const vDiff = report.scrollHeight - report.innerHeight;
  const issues = [];
  if (hDiff > 2) issues.push(`hOverflow=+${hDiff}px [${report.wideOffenders.join(", ")}]`);
  if (report.headerRightOverflow.length) issues.push(`headerClip=[${report.headerRightOverflow.join(", ")}]`);
  if (headerCollisions.length) issues.push(`headerOverlap=[${headerCollisions.join(", ")}]`);
  if (checkArena && vDiff > 2) issues.push(`arenaVOverflow=+${vDiff}px`);
  if (checkArena && arenaCollisions.length) issues.push(`arenaOverlap=[${arenaCollisions.join(", ")}]`);
  if (checkArena && report.hudOverflow.length) issues.push(`hudOverflow=${JSON.stringify(report.hudOverflow)}`);

  console.log(
    `[AUDIT ${label}] ${report.innerWidth}x${report.innerHeight} hDiff=${hDiff} vDiff=${vDiff} ` +
      (issues.length ? `ISSUES: ${issues.join(" | ")}` : "OK")
  );

  if (shot) {
    await page.screenshot({ path: path.join(OUT, shot), fullPage: false });
  }
  return { label, issues };
}

async function runSuite(browser, vpName, vp) {
  const failures = [];
  const page = await browser.newPage();
  page.on("pageerror", (err) => console.error(`[PAGEERROR ${vpName}]`, err.message));
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem("pokemon-battle:lang", "en"); } catch { /* ignore */ }
  });
  await page.setViewport(vp);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector(".home-hero-v3", { timeout: 15000 });
  await sleep(1800);

  const check = async (name, opts) => {
    const res = await auditPage(page, `${vpName}:${name}`, opts);
    if (res.issues.length) failures.push(res);
  };

  // 1. Landing Page (with LoadingVisualizer)
  await check("landing", { shot: `${vpName}-01-landing.png` });

  // 2. Account Modal
  await page.click(".acct-trigger-btn");
  await sleep(250);
  await check("account-modal", { shot: `${vpName}-02-account.png` });
  await page.keyboard.press("Escape");
  await sleep(200);

  // 3. Wizard Step 1: Battle Mode
  await clickText(page, "Team", "nav button");
  await page.waitForSelector(".wizard-stepper", { timeout: 15000 });
  await sleep(300);
  await check("wizard-mode", { shot: `${vpName}-03-mode.png` });

  // 4. Wizard Step 2: AI Difficulty
  await clickText(page, "AI Difficulty", ".wizard-step-btn");
  await sleep(250);
  await check("wizard-ai", { shot: `${vpName}-04-ai.png` });

  // 5. Wizard Step 3: Your Team (generate 3 mons via Quick Starter)
  await clickText(page, "Your Team", ".wizard-step-btn");
  await sleep(300);
  await clickText(page, "Quick Starter");
  await page.waitForFunction(() => document.querySelectorAll(".mon-card").length >= 3, { timeout: 15000 });
  await sleep(400);
  await check("wizard-team", { shot: `${vpName}-05-team.png` });

  // 6. Wizard Step 4: AI Squad (generate Balanced Match)
  await clickText(page, "AI Squad", ".wizard-step-btn");
  await sleep(250);
  await clickText(page, "Balanced Match", ".wizard-choice-card");
  await sleep(400);
  await check("wizard-opp", { shot: `${vpName}-06-opp.png` });

  // 7. Pokédex (verify above-the-fold images actually decode!)
  await clickText(page, "Pokédex", "nav button");
  await page.waitForSelector(".species-cell img", { timeout: 15000 });
  await page.waitForFunction(
    () => {
      const vis = [...document.querySelectorAll(".species-cell img")].slice(0, 6);
      return vis.length >= 6 && vis.every((img) => img.complete && img.naturalWidth > 0);
    },
    { timeout: 10000 }
  );
  await sleep(300);
  await check("pokedex", { shot: `${vpName}-07-pokedex.png` });

  // 8. Battle Arena (Local — verify both sprites decode & render cleanly!)
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll("nav button")];
    btns[btns.length - 1]?.click();
  });
  await page.waitForSelector(".battlefield-grid", { timeout: 15000 });
  await page.waitForFunction(
    () => {
      const imgs = [...document.querySelectorAll(".stage-mon img")];
      return imgs.length === 2 && imgs.every((img) => img.complete && img.naturalWidth > 0 && img.style.visibility !== "hidden");
    },
    { timeout: 10000 }
  );
  await sleep(300);
  await check("arena-main", { shot: `${vpName}-08-arena.png`, checkArena: true });

  await clickText(page, "Fight");
  await sleep(250);
  await check("arena-moves", { checkArena: true });

  await page.close();
  return failures;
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

    const viewports = [
      ["desktop1440", { width: 1440, height: 900, deviceScaleFactor: 1 }],
      ["desktop1280", { width: 1280, height: 720, deviceScaleFactor: 1 }],
      ["mobile390", { width: 390, height: 844, deviceScaleFactor: 2 }],
    ];

    const allFailures = [];
    for (const [name, vp] of viewports) {
      allFailures.push(...(await runSuite(browser, name, vp)));
    }

    console.log(`\nSummary: ${allFailures.length === 0 ? "ALL 27 VIEWPORT AUDITS PASSED" : `${allFailures.length} ISSUES FOUND`}`);
    if (allFailures.length > 0) {
      for (const f of allFailures) console.log(`  - ${f.label}: ${f.issues.join(" | ")}`);
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
