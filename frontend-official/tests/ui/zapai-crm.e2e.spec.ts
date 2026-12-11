import { test, expect, type Page } from "@playwright/test";

async function login(page: Page) {
  const response = await page.request.post("http://127.0.0.1:4025/api/auth/login", {
    data: {
      username: "zapadmin",
      password: "zapadmin123",
      tenantId: "default",
    },
    headers: {
      "x-tenant-id": "default",
    },
  });

  expect(response.ok()).toBeTruthy();
  const payload = await response.json();
  const token = payload?.token ?? payload?.accessToken ?? payload?.data?.token;
  const expiresAtSeconds = payload?.expiresAt ?? payload?.data?.expiresAt ?? null;

  expect(token).toBeTruthy();

  await page.goto("/login");
  await page.evaluate(({ token: authToken, expiresAt }) => {
    const session = {
      token: authToken,
      username: "zapadmin",
      role: "admin",
      tenantId: "default",
      companyId: "default",
      issuedAt: Date.now(),
      expiresAt: typeof expiresAt === "number" && Number.isFinite(expiresAt)
        ? (expiresAt > 1_000_000_000_000 ? expiresAt : expiresAt * 1000)
        : Date.now() + 1000 * 60 * 60 * 8,
      remember: true,
    };
    localStorage.setItem("zapai_admin_auth_session", JSON.stringify(session));
    window.dispatchEvent(new CustomEvent("zapai-admin-auth-changed"));
  }, { token, expiresAt: expiresAtSeconds });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard/);
}

async function waitForHydration(page: Page, routePath: string) {
  await page.waitForLoadState("networkidle");
  await expect(page).toHaveURL(new RegExp(`${routePath.replaceAll("/", "\\/")}(?:[?#].*)?$`));
  await expect(page.locator("main.h-screen")).toBeVisible();
  await expect(page.locator("main.h-screen")).not.toBeEmpty();
  await page.waitForTimeout(350);
}

async function expectRouteRendered(page: Page) {
  const screenshot = await page.locator("main.h-screen").screenshot();
  expect(screenshot.byteLength).toBeGreaterThan(10_000);
}

test.describe("ZapAI CRM canonical route rendering", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (msg) => {
      console.log(`[BROWSER CONSOLE] [${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => {
      console.error(`[BROWSER ERROR] ${err.name}: ${err.message}\nStack:\n${err.stack}`);
    });
    await login(page);
  });

  test("dashboard route renders", async ({ page }) => {
    await page.goto("/dashboard?tab=map");
    await waitForHydration(page, "/dashboard");
    await expectRouteRendered(page);
  });

  test("inbox route renders", async ({ page }) => {
    await page.goto("/inbox");
    await waitForHydration(page, "/inbox");
    await expectRouteRendered(page);
  });

  test("campaigns route renders", async ({ page }) => {
    await page.goto("/campaigns");
    await waitForHydration(page, "/campaigns");
    await expectRouteRendered(page);
  });

  test("connections route renders", async ({ page }) => {
    await page.goto("/connections");
    await waitForHydration(page, "/connections");
    await expectRouteRendered(page);
  });

  test("analytics canonical route renders", async ({ page }) => {
    await page.goto("/dashboard?tab=analytics");
    await waitForHydration(page, "/dashboard");
    await expectRouteRendered(page);
  });

  test("contacts route renders", async ({ page }) => {
    await page.goto("/contacts");
    await waitForHydration(page, "/contacts");
    await expectRouteRendered(page);
  });

  test("flows canonical route renders", async ({ page }) => {
    await page.goto("/ai?tab=flows");
    await waitForHydration(page, "/ai");
    await expectRouteRendered(page);
  });

  test("AI route renders", async ({ page }) => {
    await page.goto("/ai");
    await waitForHydration(page, "/ai");
    await expectRouteRendered(page);
  });

  test("settings route renders", async ({ page }) => {
    await page.goto("/settings");
    await waitForHydration(page, "/settings");
    await expectRouteRendered(page);
  });
});
