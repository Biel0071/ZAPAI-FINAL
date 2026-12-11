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

function visualMask(page: Page) {
  const content = page.locator("main.h-screen");
  return [
    content.locator(".font-display"),
    content.locator(".text-2xl"),
    content.locator(".text-3xl"),
    content.locator("canvas"),
    content.locator("svg.recharts-surface"),
  ];
}

async function expectRouteScreenshot(page: Page, name: string) {
  await expect(page.locator("body")).toHaveScreenshot(name, {
    fullPage: true,
    mask: visualMask(page),
  });
}

test.describe("ZapAI CRM UI visual regression", () => {
  test.beforeEach(async ({ page }) => {
    page.on("console", (msg) => {
      console.log(`[BROWSER CONSOLE] [${msg.type()}] ${msg.text()}`);
    });
    page.on("pageerror", (err) => {
      console.error(`[BROWSER ERROR] ${err.name}: ${err.message}\nStack:\n${err.stack}`);
    });
    await login(page);
  });

  test("dashboard visual baseline", async ({ page }) => {
    await page.goto("/dashboard?tab=map");
    await waitForHydration(page, "/dashboard");
    await expectRouteScreenshot(page, "dashboard-map.png");
  });

  test("inbox visual baseline", async ({ page }) => {
    await page.goto("/inbox");
    await waitForHydration(page, "/inbox");
    await expectRouteScreenshot(page, "inbox.png");
  });

  test("campaigns visual baseline", async ({ page }) => {
    await page.goto("/campaigns");
    await waitForHydration(page, "/campaigns");
    await expectRouteScreenshot(page, "campaigns.png");
  });

  test("connections visual baseline", async ({ page }) => {
    await page.goto("/connections");
    await waitForHydration(page, "/connections");
    await expectRouteScreenshot(page, "connections.png");
  });

  test("analytics visual baseline", async ({ page }) => {
    await page.goto("/analytics");
    await waitForHydration(page, "/analytics");
    await expectRouteScreenshot(page, "analytics.png");
  });

  test("contacts visual baseline", async ({ page }) => {
    await page.goto("/contacts");
    await waitForHydration(page, "/contacts");
    await expectRouteScreenshot(page, "contacts.png");
  });

  test("flows visual baseline", async ({ page }) => {
    await page.goto("/flows");
    await waitForHydration(page, "/flows");
    await expectRouteScreenshot(page, "flows.png");
  });

  test("ai visual baseline", async ({ page }) => {
    await page.goto("/ai");
    await waitForHydration(page, "/ai");
    await expectRouteScreenshot(page, "ai.png");
  });

  test("settings visual baseline", async ({ page }) => {
    await page.goto("/settings");
    await waitForHydration(page, "/settings");
    await expectRouteScreenshot(page, "settings.png");
  });
});
