import { test, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";

/**
 * Two-client PvP smoke (invite lobby -> live battle -> one resolved round on
 * both seats -> host reload/reconnect).
 *
 * Opt-in: it needs a real FastAPI backend, which the regular E2E job does not
 * install. Start one, then point this suite at it:
 *
 *   python -m uvicorn src.server.app:app --host 127.0.0.1 --port 8791
 *   PVP_E2E_BACKEND=http://127.0.0.1:8791 npx playwright test e2e/pvp-two-clients.spec.ts
 *
 * Without PVP_E2E_BACKEND the test is skipped so the default `test:e2e` run in
 * CI stays hermetic. The browser talks to the Vite preview origin; every
 * /api/v1 request is forwarded to the backend by `proxyApi`.
 */

const BACKEND = process.env.PVP_E2E_BACKEND ?? "";
const SHOTS = process.env.PVP_E2E_SHOTS ?? "";

test.skip(!BACKEND, "Set PVP_E2E_BACKEND to a running FastAPI server to run the two-client PvP smoke.");

function titleCase(value: string): string {
  return value
    .split("-")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.screenshot({ path: `${SHOTS}/${name}.png` }).catch(() => undefined);
}

async function proxyApi(context: BrowserContext) {
  await context.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const response = await route.fetch({ url: `${BACKEND}${url.pathname}${url.search}` });
    await route.fulfill({ response });
  });
}

async function register(request: import("@playwright/test").APIRequestContext, prefix: string) {
  const username = `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const res = await request.post(`${BACKEND}/api/v1/auth/register`, {
    data: { username, password: "pvp-e2e-password-1", displayName: username },
  });
  expect(res.status(), await res.text()).toBe(201);
  const body = (await res.json()) as { token: string };
  return { username, token: body.token };
}

async function openClient(browser: Browser, token: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript((authToken) => {
    localStorage.setItem("pokemon-battle:auth-token", authToken);
    localStorage.setItem("pokemon-battle:brandIntroSeen", "1");
    localStorage.setItem("pokemon-battle:onboarding", JSON.stringify({ starter: "bulbasaur", seen: true }));
  }, token);
  await proxyApi(context);
  const page = await context.newPage();
  await page.goto("/");
  return { context, page };
}

/** From the landing page: build a 6-mon squad in Team Builder, then open the PvP lobby. */
async function buildSquadAndOpenLobby(page: Page) {
  await page.getByRole("button", { name: "Team Builder", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "Prepare Your Team" })).toBeVisible({ timeout: 20_000 });

  // Wizard step 3 "Your Team".
  await page.getByRole("button", { name: /Your Team/ }).first().click();
  const quickSquad = page.getByRole("button", { name: /Quick Starter Squad/i }).first();
  await expect(quickSquad).toBeVisible({ timeout: 15_000 });
  // Each roll adds a random batch (3 mons for an empty squad); roll until 6/6.
  for (let i = 0; i < 4; i += 1) {
    if (await page.getByText("My Team · 6/6").isVisible().catch(() => false)) break;
    await quickSquad.click({ timeout: 5_000 }).catch(() => undefined);
    await page.waitForTimeout(900);
  }
  await expect(page.getByText("My Team · 6/6")).toBeVisible({ timeout: 10_000 });

  // Back to step 1 "Battle Mode" and enter the PvP card.
  await page.getByRole("button", { name: /Battle Mode/ }).first().click();
  const pvpCard = page.getByRole("button").filter({ hasText: "Online · Invite" }).first();
  await expect(pvpCard).toBeVisible({ timeout: 10_000 });
  await pvpCard.click();

  // PvpPage: needs both the signed-in account and a squad before it offers the forms.
  await expect(page.getByRole("button", { name: "Create private lobby" }).first()).toBeVisible({
    timeout: 20_000,
  });
}

/** Land one move with a seat: Fight -> first usable move -> Use. */
async function submitFirstMove(page: Page) {
  await page.locator("button.command-card.command-fight").first().click({ timeout: 15_000 });
  const move = page.locator("button.command-card.command-move:not(.disabled)").first();
  await expect(move).toBeVisible({ timeout: 10_000 });
  await move.click();
  const use = page.getByRole("button", { name: /^Execute / }).first();
  await expect(use).toBeEnabled({ timeout: 10_000 });
  await use.click();
}

async function fetchState(request: import("@playwright/test").APIRequestContext, battleId: string, token: string) {
  const res = await request.get(`${BACKEND}/api/v1/battles/${battleId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as {
    turn_count: number;
    status: string;
    winner: string | null;
    player_active: { name: string; current_hp: number };
    opponent_active: { name: string; current_hp: number };
    player_team: { name: string }[];
    opponent_team: { name: string }[];
  };
}

test("two browsers: host opens invite lobby, guest joins, both seats play and one seat reconnects after reload", async ({
  browser,
  request,
}) => {
  test.setTimeout(180_000);
  const host = await register(request, "p3host");
  const guest = await register(request, "p3guest");

  const a = await openClient(browser, host.token);
  const b = await openClient(browser, guest.token);
  try {
    await Promise.all([buildSquadAndOpenLobby(a.page), buildSquadAndOpenLobby(b.page)]);
    await shot(a.page, "pvp-01-host-lobby");

    // Host opens the lobby and reads the invite code rendered by the UI.
    await a.page.getByRole("button", { name: "Create private lobby" }).click();
    const codeEl = a.page.locator('[data-testid="pvp-invite-code"]');
    await expect(codeEl).toBeVisible({ timeout: 15_000 });
    const code = ((await codeEl.innerText()) || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    expect(code).toMatch(/^[A-Z0-9]{6}$/);
    await shot(a.page, "pvp-02-host-waiting");

    // Guest joins through the UI with that code.
    const codeInput = b.page.locator('input[placeholder="ABC-DEF"]');
    await expect(codeInput).toBeVisible({ timeout: 10_000 });
    await codeInput.fill(code);
    await b.page.getByRole("button", { name: "Join lobby" }).click();

    // Both seats land on the same battle route.
    await Promise.all([
      a.page.waitForURL(/#\/pvp\/battle\/[^/]+/, { timeout: 30_000 }),
      b.page.waitForURL(/#\/pvp\/battle\/[^/]+/, { timeout: 30_000 }),
    ]);
    const battleId = (url: string) => decodeURIComponent(url.split("#/pvp/battle/")[1] ?? "");
    expect(battleId(a.page.url())).toBeTruthy();
    expect(battleId(a.page.url())).toBe(battleId(b.page.url()));

    const id = battleId(a.page.url());
    const first = await fetchState(request, id, host.token);
    expect(first.turn_count).toBe(1);
    expect(first.status).toBe("waiting_for_action");

    // Both clients render the same two leads (title-cased by the arena shell).
    for (const seat of [a.page, b.page]) {
      await expect(seat.locator("body")).toContainText(titleCase(first.player_active.name), { timeout: 20_000 });
      await expect(seat.locator("body")).toContainText(titleCase(first.opponent_active.name), { timeout: 20_000 });
    }
    await shot(a.page, "pvp-03-host-turn1");
    await shot(b.page, "pvp-04-guest-turn1");

    // Both seats submit a move for the same round.
    await Promise.all([submitFirstMove(a.page), submitFirstMove(b.page)]);

    await expect
      .poll(async () => (await fetchState(request, id, host.token)).turn_count, { timeout: 30_000 })
      .toBe(2);
    const second = await fetchState(request, id, host.token);
    // A resolved round lands on the next turn (normal, switch-forced or finished).
    expect(["waiting_for_action", "waiting_for_switch", "finished"]).toContain(second.status);
    // Seat-specific commands are back with both clients on the next turn.
    await expect(a.page.locator("body")).toContainText(/TURN\s*2/i, { timeout: 20_000 });
    await expect(b.page.locator("body")).toContainText(/TURN\s*2/i, { timeout: 20_000 });
    await shot(a.page, "pvp-05-host-turn2");
    await shot(b.page, "pvp-06-guest-turn2");

    // Host reloads mid-battle: the persisted session + token must restore the seat.
    await a.page.reload();
    const afterReload = await fetchState(request, id, host.token);
    await expect(a.page.locator("body")).toContainText(titleCase(afterReload.player_active.name), { timeout: 30_000 });
    await expect(a.page.locator("body")).toContainText(/TURN\s*2/i, { timeout: 30_000 });
    await shot(a.page, "pvp-07-host-after-reload");
  } finally {
    await a.context.close();
    await b.context.close();
  }
});
