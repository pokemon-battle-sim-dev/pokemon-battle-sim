import { expect, test } from "@playwright/test";

const SPECIES_TOTAL = 1025;

test.describe("deterministic happy path", () => {
  let pageErrors: string[] = [];
  let consoleErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    pageErrors = [];
    consoleErrors = [];

    page.on("pageerror", (error) => {
      pageErrors.push(error.stack ?? error.message);
    });
    page.on("console", (message) => {
      if (message.type() === "error") {
        consoleErrors.push(message.text());
      }
    });

    // Skip the marketing splash/onboarding and pin English labels so the
    // selectors below do not depend on the browser's persisted UI state.
    await page.addInitScript(() => {
      localStorage.setItem("pokemon-battle:brandIntroSeen", "1");
      localStorage.setItem(
        "pokemon-battle:onboarding",
        JSON.stringify({ starter: "bulbasaur", seen: true }),
      );
      localStorage.setItem("pokemon-battle:lang", "en");
    });

    // CI serves the production bundle standalone, with no FastAPI behind
    // Vite's /api proxy (which would answer 500 and emit a browser console
    // error). The app is offline-first: a 204 on background API probes is the
    // clean equivalent of "backend unavailable" and does not mask any real
    // frontend console error. Everything under test still comes from the build.
    await page.route("**/api/**", (route) =>
      route.fulfill({ status: 204, body: "" }),
    );
  });

  test.afterEach(() => {
    expect(pageErrors, "Uncaught page errors").toEqual([]);
    expect(consoleErrors, "Browser console errors").toEqual([]);
  });

  test("landing → type chart → Pokédex → team builder step 1", async ({
    page,
  }) => {
    await page.goto("/");

    // Landing: mascot + journeys card render once the catalog bootstraps.
    await expect(page).toHaveTitle("Pokémon Battle Simulator");
    await expect(
      page.getByRole("button", { name: "Open Team Builder", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("img", { name: "Ditto mascot" }).first(),
    ).toBeVisible();
    const journeys = page.locator(".journeys-card");
    await expect(journeys).toBeVisible();
    await expect(
      journeys.getByRole("heading", { name: "Trainer badges" }),
    ).toBeVisible();
    await expect(journeys.locator(".journey-badge")).toHaveCount(4);

    // Type chart: 18 × 18 grid, a row toggles its matchups on and back off.
    const mainNav = page.getByRole("navigation", { name: "Main navigation" });
    await mainNav
      .getByRole("button", { name: "Type Chart", exact: true })
      .click();
    const grid = page.locator(".tc-grid");
    await expect(grid).toBeVisible();
    await expect(grid.locator(".tc-rowhead")).toHaveCount(18);
    await expect(grid.locator(".tc-cell")).toHaveCount(324);

    const fireRow = grid.locator(".tc-rowhead").filter({ hasText: /^fire$/ });
    await expect(fireRow).toHaveCount(1);
    await expect(fireRow).toHaveAttribute("aria-pressed", "false");
    await fireRow.click();
    await expect(fireRow).toHaveAttribute("aria-pressed", "true");
    // 324 cells minus the selected fire row (18) and fire itself (17) are dimmed.
    await expect(grid.locator(".tc-dim")).toHaveCount(289);
    await expect(page.locator(".tc-reset")).toBeVisible();
    await fireRow.click();
    await expect(fireRow).toHaveAttribute("aria-pressed", "false");
    await expect(grid.locator(".tc-dim")).toHaveCount(0);
    await expect(page.locator(".tc-reset")).toHaveCount(0);

    // Pokédex: every species cell and every thumbnail loads without error.
    await mainNav
      .getByRole("button", { name: "Pokédex", exact: true })
      .click();
    const speciesGrid = page.locator(".species-grid");
    await expect(speciesGrid).toBeVisible();
    await expect(speciesGrid.locator(".species-cell")).toHaveCount(
      SPECIES_TOTAL,
    );
    await expect(page.locator(".filter-bar .count")).toHaveText(
      "1025 / 1025 species",
    );

    // Compact Grid is the app's dense thumbnail mode: same 1025 cells, ~1 MB
    // of images instead of ~19 MB of full-size artwork, so CI stays quick.
    await page
      .getByRole("button", { name: "Compact Grid", exact: true })
      .click();
    await expect(speciesGrid).toHaveClass(/\bdense\b/);
    await expect(speciesGrid.locator(".species-cell")).toHaveCount(
      SPECIES_TOTAL,
    );
    await expect(speciesGrid.locator("img")).toHaveCount(SPECIES_TOTAL);

    // Images are loading="lazy": sweep the document so every one is requested.
    const sweep = await page.evaluate(async () => {
      const pause = () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      const step = Math.max(200, Math.floor(window.innerHeight * 0.75));
      const maxScroll = document.documentElement.scrollHeight;
      for (let y = 0; y <= maxScroll; y += step) {
        window.scrollTo(0, y);
        await pause();
      }
      window.scrollTo(0, maxScroll);
      await pause();
      return document.querySelectorAll(".species-cell img").length;
    });
    expect(sweep).toBe(SPECIES_TOTAL);

    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const images = Array.from(
              document.querySelectorAll<HTMLImageElement>(
                ".species-cell img",
              ),
            );
            return {
              total: images.length,
              loaded: images.filter(
                (image) => image.complete && image.naturalWidth > 0,
              ).length,
              broken: images.filter(
                (image) => image.complete && image.naturalWidth === 0,
              ).length,
            };
          }),
        {
          timeout: 30_000,
          message: "all 1025 Pokédex thumbnails should finish loading",
        },
      )
      .toEqual({ total: SPECIES_TOTAL, loaded: SPECIES_TOTAL, broken: 0 });

    // Team builder opens on step 1 (Battle Mode), not on a random battle.
    await mainNav
      .getByRole("button", { name: "Team Builder", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Prepare Your Team", level: 1 }),
    ).toBeVisible();
    const stepper = page.getByRole("navigation", { name: "Setup steps" });
    const modeStep = stepper.getByRole("button", { name: /Battle Mode/ });
    await expect(modeStep).toBeVisible();
    await expect(modeStep.locator(".wizard-step-num")).toHaveText("1");
    await expect(modeStep).toHaveAttribute("aria-current", "step");
    await expect(
      page.getByRole("heading", { name: "Choose Your Battle Mode", level: 2 }),
    ).toBeVisible();
    await expect(
      page.locator(".wizard-panel").getByRole("button", { name: "PvE · Local" }),
    ).toHaveClass(/\bactive\b/);
  });
});
