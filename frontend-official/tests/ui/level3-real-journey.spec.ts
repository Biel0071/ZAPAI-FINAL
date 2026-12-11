import { test, expect } from "@playwright/test";

test.describe("Enterprise Level 3: authenticated route journey", () => {
  test("opens the core CRM workspaces with the seeded authenticated session", async ({ page }) => {
    for (const route of ["/dashboard", "/contacts", "/inbox", "/flows", "/memory"]) {
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(`${route.replaceAll("/", "\\/")}(?:[?#].*)?$`));
      const main = page.locator("main.h-screen");
      await expect(main).toBeVisible();
      await expect(main).not.toBeEmpty();
    }
  });
});
