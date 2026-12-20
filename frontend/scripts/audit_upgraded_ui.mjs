// Visual & geometry audit for the upgraded Account Hub (GitHub-style dropdown,
// full-page customizable Profile, pokemonbuilder.app-inspired 6-slot Saved Teams)
// and Battle Summary (Your MVP + Enemy MVP) across Desktop and Mobile.
// Runs directly against Vite dev server so builds/tests stay on GitHub Actions.

import puppeteer from "puppeteer-core";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.resolve(__dirname, "..");
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 4179;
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
  throw new Error(`Dev server did not start at ${url}`);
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

async function assertNoHOverflow(page, label, shot) {
  const r = await page.evaluate(() => ({
    iw: window.innerWidth,
    ih: window.innerHeight,
    sw: document.documentElement.scrollWidth,
    sh: document.documentElement.scrollHeight,
    ddClip: (() => {
      const dd = document.querySelector(".acct-dropdown");
      if (!dd) return null;
      const b = dd.getBoundingClientRect();
      return b.right > window.innerWidth + 2 || b.left < -2 ? { left: b.left, right: b.right } : null;
    })(),
  }));
  const hDiff = r.sw - r.iw;
  console.log(`[UI-AUDIT ${label}] ${r.iw}x${r.ih} hDiff=${hDiff} sh=${r.sh}${r.ddClip ? ` DD_CLIP=${JSON.stringify(r.ddClip)}` : ""}`);
  if (hDiff > 2) throw new Error(`[${label}] Horizontal overflow: +${hDiff}px`);
  if (r.ddClip) throw new Error(`[${label}] Dropdown clipped: ${JSON.stringify(r.ddClip)}`);
  if (shot) await page.screenshot({ path: path.join(OUT, shot), fullPage: shot.includes("summary") });
}

async function runViewport(browser, vpName, vp) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error(`[PAGEERROR ${vpName}]`, e.message));
  await page.evaluateOnNewDocument(() => {
    try { localStorage.setItem("pokemon-battle:lang", "en"); } catch { /* ignore */ }
  });
  await page.setViewport(vp);
  await page.goto(BASE, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector(".home-hero-v3", { timeout: 20000 });
  await sleep(600);

  // 1. Register local account (@red) if not already signed in (pages share IDB/localStorage)
  const needsAuth = await page.$(".acct-trigger-btn");
  if (needsAuth) {
    await page.click(".acct-trigger-btn");
    await page.waitForSelector(".acct-dialog[open]", { timeout: 10000 });
    await clickText(page, "Create Account", ".acct-dialog button");
    await page.type('.acct-dialog input[placeholder*="red"]', "red");
    await page.type('.acct-dialog input[placeholder*="Red"]', "Champion Red");
    await page.type('.acct-dialog input[type="password"]', "secret123");
    await page.click('.acct-dialog button[type="submit"]');
  }
  await page.waitForSelector(".acct-avatar-trigger", { timeout: 10000 });
  await sleep(250);

  // 2. Build 3-mon team & save team + 1 Pokémon via Wizard
  await clickText(page, "Team", "nav button");
  await page.waitForSelector(".wizard-stepper", { timeout: 15000 });
  await clickText(page, "Your Team", ".wizard-step-btn");
  await page.waitForSelector(".acct-squad-bar", { timeout: 10000 });
  await clickText(page, "Quick Starter");
  await page.waitForFunction(() => document.querySelectorAll(".mon-card").length >= 3, { timeout: 15000 });
  await page.type(".acct-squad-bar input", "Kanto Core");
  await clickText(page, "Save Team", ".acct-squad-bar button");
  await sleep(250);
  await page.click('.card-tools button[title="Save Pokémon"]');
  await sleep(250);

  // 3. Play quick local battle to completion -> inspect Battle Summary with BOTH MVPs!
  await clickText(page, "AI Squad", ".wizard-step-btn");
  await clickText(page, "Underdog", ".wizard-choice-card");
  await sleep(250);
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll("header nav button")];
    btns[btns.length - 1]?.click();
  });
  await page.waitForSelector(".battlefield-grid", { timeout: 15000 });
  // Switch to Fast mode
  await page.evaluate(() => document.querySelector(".arena-speed-toggle button")?.click());
  for (let i = 0; i < 80; i += 1) {
    const done = await page.evaluate(() => Boolean(document.querySelector(".battle-summary-card")));
    if (done) break;
    await page.evaluate(() => {
      const sw = [...document.querySelectorAll(".switch-grid button")].find((b) => !b.disabled);
      if (sw) { sw.click(); return; }
      const moveCards = [...document.querySelectorAll(".command-move")].filter((b) => !b.disabled);
      if (moveCards.length > 0) {
        moveCards[0].click();
        const useBtn = [...document.querySelectorAll(".arena-command-box .nav-btn-primary")].find((b) => !b.disabled);
        if (useBtn) useBtn.click();
        return;
      }
      const fightBtn = [...document.querySelectorAll(".command-fight")].find((b) => !b.disabled);
      if (fightBtn) fightBtn.click();
    });
    await sleep(90);
  }
  await page.waitForSelector(".battle-summary-card", { timeout: 20000 });
  await sleep(300);
  const mvpBadges = await page.evaluate(() =>
    [...document.querySelectorAll(".summary-mvp-badge")].map((el) => el.textContent?.trim())
  );
  console.log(`[MVP CHECK ${vpName}] badges=${JSON.stringify(mvpBadges)}`);
  if (!mvpBadges.includes("YOUR MVP") || !mvpBadges.includes("ENEMY MVP")) {
    throw new Error(`[${vpName}] Missing side MVP badges: ${JSON.stringify(mvpBadges)}`);
  }
  await assertNoHOverflow(page, `${vpName}:summary`, `${vpName}-summary.png`);

  // 4. Open GitHub-style Account Dropdown
  await page.click(".acct-avatar-trigger");
  await page.waitForSelector(".acct-dropdown", { timeout: 5000 });
  await sleep(250);
  await assertNoHOverflow(page, `${vpName}:dropdown`, `${vpName}-dropdown.png`);

  // 5. Open Full-Page Profile Overview
  await clickText(page, "Your Profile", ".acct-dropdown button");
  await page.waitForSelector(".acct-hub-layout", { timeout: 10000 });
  await sleep(500);
  await assertNoHOverflow(page, `${vpName}:profile-overview`, `${vpName}-profile.png`);

  // 6. Open Saved Teams (pokemonbuilder.app 6-slot visual deck card!)
  await clickText(page, "Saved Teams", ".acct-hub-tabs button");
  await page.waitForSelector(".pb-deck-card", { timeout: 10000 });
  await sleep(500);
  await assertNoHOverflow(page, `${vpName}:saved-teams`, `${vpName}-saved-teams.png`);

  await page.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const viteBin = path.join(FRONTEND, "node_modules", "vite", "bin", "vite.js");
  const server = spawn(
    process.execPath,
    [viteBin, "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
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
    await runViewport(browser, "desktop1440", { width: 1440, height: 900, deviceScaleFactor: 1 });
    await runViewport(browser, "mobile390", { width: 390, height: 844, deviceScaleFactor: 2 });
    console.log("ALL UPGRADED UI AUDITS PASSED!");
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
