/** Cold mobile budget for an isolated local production build with an in-memory DB.
 * See CATALOGUE_RELIABILITY.md. Never point the signup fixture at a live service.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const origin = "http://localhost:3000";
assert.equal(process.env.PRYVA_ISOLATED_PREVIEW, "1", "Confirm the local server has no persistent DB or mail provider");
const { chromium } = createRequire(import.meta.url)("playwright-core");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ baseURL: origin, viewport: { width: 375, height: 812 }, serviceWorkers: "block" });
  const session = await page.context().newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.setCacheDisabled", { cacheDisabled: true });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/signup");
  assert.equal(new URL(page.url()).origin, origin);
  const signup = await page.evaluate(async () => {
    const response = await fetch("/api/auth/signup", {
      method: "POST", redirect: "error", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Budget Shopper", email: `budget-${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }),
    });
    return response.status;
  });
  assert.equal(signup, 200);
  for (const path of ["/dashboard", "/dashboard/services?country=ng"]) {
    const response = await page.goto(path, { waitUntil: "networkidle" });
    assert.equal(response.status(), 200);
    assert.equal(page.url(), origin + path);
    // Catch delayed prefetches and inventory fan-out after hydration.
    await page.waitForTimeout(2300);
    const rows = await page.evaluate(() => performance.getEntries()
      .filter(entry => ["navigation", "resource"].includes(entry.entryType))
      .map(entry => ({ path: new URL(entry.name).pathname, bytes: entry.transferSize })));
    const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
    const api = rows.filter(row => row.path.startsWith("/api/")).map(row => row.path);
    console.log(path, { bytes, requests: rows.length, api });
    assert.ok(bytes > 0 && bytes < 350 * 1024, "Cold transfer must be below 350 KiB");
    assert.ok(rows.length < 30, "Expected fewer than 30 requests");
    assert.deepEqual(api.filter(path => path !== "/api/version"), [], "Unexpected initial API traffic");
    assert.ok(await page.getByRole("button", { name: "Search the dashboard" }).isVisible());
  }
  await page.getByRole("button", { name: /Social promotion/ }).click();
  await page.waitForURL("**/*category=social");
  assert.equal(await page.locator("#service-category").inputValue(), "social");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
