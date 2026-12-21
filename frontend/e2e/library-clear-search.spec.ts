import { expect, test } from "@playwright/test";

test.describe("Library search clear", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("pokemon-battle:brandIntroSeen", "1");
      localStorage.setItem(
        "pokemon-battle:onboarding",
        JSON.stringify({ starter: "bulbasaur", seen: true })
      );
      localStorage.setItem("pokemon-battle:lang", "en");
    });

    // Production preview has no API behind it; offline-first Library must
    // still clear the search without relying on any network response.
    await page.route("**/api/**", (route) =>
      route.fulfill({ status: 204, body: "" })
    );
  });

  test("mouse press stays on the clear button and clears the thunder query", async ({
    page,
  }) => {
    await page.goto("/#/ref/library");

    const search = page.getByTestId("library-search");
    const clear = page.getByTestId("library-clear-search");
    const count = page.getByTestId("library-filter-count");

    await expect(search).toBeVisible();
    await search.fill("thunder");
    await expect(search).toHaveValue("thunder");
    await expect(count).toContainText("10 of 10");
    await expect(clear).toBeVisible();

    // Reproduce a real mouse press: the pressed style must not shift the
    // button away from the pointer between mousedown and mouseup.
    const box = await clear.boundingBox();
    expect(box).not.toBeNull();
    if (!box) return;
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    const stillUnderPointer = await page.evaluate(
      ({ x, y }) =>
        document
          .elementFromPoint(x, y)
          ?.closest('[data-testid="library-clear-search"]') !== null,
      point
    );
    expect(
      stillUnderPointer,
      "clear button must remain under the pointer while pressed"
    ).toBe(true);
    await page.mouse.up();

    await expect(search).toHaveValue("");
    await expect(count).toContainText("40 of 937");
    await expect(clear).toHaveCount(0);
  });
});
