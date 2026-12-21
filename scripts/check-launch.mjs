/** Local-only customer smoke check. No database, mail, payment or supplier keys. */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readdir } from "node:fs/promises";

assert.equal(process.env.PRYVA_ISOLATED_PREVIEW, "1", "Confirm an isolated local server before creating a test account");
const origin = "http://localhost:3000";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const routes = (await readdir("src/app", { recursive: true }))
  .filter(file => file.endsWith("/page.tsx") && !file.startsWith("admin/") && !file.includes("["))
  .map(file => "/" + file.replace(/^\([^/]+\)\//, "").replace(/\/?page\.tsx$/, ""));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const page = await browser.newPage({ baseURL: origin, serviceWorkers: "block" });
  const problems = new Set();
  const links = new Set();
  page.on("pageerror", () => problems.add(`JS error: ${new URL(page.url()).pathname}`));
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  async function inspect(path, width) {
    const response = await page.goto(path, { waitUntil: "networkidle", timeout: 20000 });
    const final = new URL(page.url());
    const state = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      error: !document.body.innerText.trim() || /Something went wrong|Application error:|Internal Server Error/i.test(document.body.innerText),
      links: [...document.links].filter(a => a.origin === location.origin).map(a => a.pathname + a.search),
    }));
    if (!response.ok() || state.error || state.width > width || (path.startsWith("/dashboard") && final.pathname === "/login")) {
      problems.add(`${path} at ${width}: HTTP ${response.status()}, final ${final.pathname}, width ${state.width}, error ${state.error}`);
    }
    for (const href of state.links) if (!/^\/(api|admin)(\/|\?|$)/.test(href)) links.add(href);
  }
  for (const dashboard of [false, true]) {
    if (dashboard) {
      await page.goto("/signup");
      const result = await page.evaluate(async () => {
        const email = `launch-${crypto.randomUUID()}@example.com`;
        const password = crypto.randomUUID();
        const post = async (action, body) => (await fetch(`/api/auth/${action}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, redirect: "error", body: JSON.stringify(body),
        })).status;
        return [await post("signup", { name: "Preview Shopper", email, password }), await post("logout", {}),
          await post("forgot", { email }), await post("login", { email, password })];
      });
      console.log("Signup / logout / recovery request / login", result);
      assert.deepEqual(result, [200, 200, 503, 200], "Mail must be disabled in this isolated preview");
    }
    for (const width of [375, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      for (const path of routes.filter(route => route.startsWith("/dashboard") === dashboard)) await inspect(path, width);
    }
  }
  for (const href of links) {
    const res = await page.request.head(href, { maxRedirects: 0 });
    if (res.status() >= 400) problems.add(`Link ${href.split("?")[0]}: ${res.status()}`);
    await res.dispose();
  }
  console.log({ routes: routes.length, widths: 2, links: links.size, problems: [...problems] });
  assert.equal(problems.size, 0);
} finally { await browser.close(); }
