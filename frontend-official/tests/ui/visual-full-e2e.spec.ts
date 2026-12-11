import { test, expect } from "@playwright/test";

const ROUTES = [
  "/dashboard",
  "/inbox",
  "/contacts",
  "/campaigns",
  "/flows",
  "/ai",
  "/memory",
  "/settings",
  "/connections",
];

test("essential product routes render in the isolated Playwright app", async ({ page, baseURL }) => {
  expect(baseURL).toBeTruthy();
  const appOrigin = new URL(baseURL!).origin;
  expect(["localhost", "127.0.0.1", "[::1]" ]).toContain(new URL(appOrigin).hostname);

  const pageErrors: string[] = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  for (const route of ROUTES) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.ok(), `${route} should return a successful document`).toBe(true);
    await expect.poll(() => page.locator("#root").evaluate(root => root.textContent?.trim().length || 0), {
      message: `${route} should render application content`,
    }).toBeGreaterThan(0);
    await expect(page).not.toHaveURL(/\/login(?:\?|$)/);
  }

  expect(pageErrors).toEqual([]);
});
