import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, webkit, devices } from "@playwright/test";
import { isLoopback } from "./environment.mjs";

const screens = [
  [chromium, "Pixel 7"], [webkit, "iPhone 13"], [webkit, "iPhone SE", { width: 320, height: 568 }],
  [webkit, "iPad Mini"], [chromium, "Desktop Chrome"],
];

export async function checkScreens({ appBaseUrl, supabaseUrl }, seller) {
  const origins = [appBaseUrl, supabaseUrl].map(value => {
    const url = new URL(value);
    assert.ok(isLoopback(url.hostname) && url.port && url.protocol === "http:");
    return url.origin;
  });
  assert.match(seller.email, /^qa-[a-f0-9-]+-seller@example\.test$/);
  const evidence = [];
  await mkdir(".qa", { recursive: true });
  for (const [engine, name, viewport] of screens) {
    const result = { name, passed: [], failures: [], errors: 0 };
    evidence.push(result);
    let browser, stage = "launch";
    try {
      browser = await engine.launch();
      const context = await browser.newContext({
        ...devices[name], ...(viewport ? { viewport } : {}), baseURL: appBaseUrl, serviceWorkers: "block",
      });
      context.setDefaultTimeout(20000);
      context.on("weberror", event => {
        const error = event.error();
        result.errors++;
        const kind = /Load failed|cancelled|aborted|network error|fetch failed|hydration|Minified React error #\d+|timeout|undefined is not|script error|access control|InvalidStateError|ChunkLoadError|ResizeObserver|security error/i.exec(error.message)?.[0];
        const origin = origins.findIndex(url => error.message.includes(url));
        result.failures.push({ stage, kind: kind ?? "page error", origin });
      });
      await context.route("**/*", route => origins.includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
      async function check(route) {
        stage = route;
        // A separate tab per layout keeps hard navigations from cancelling another route's prefetch.
        const page = await context.newPage();
        const response = await page.goto(route);
        await page.locator("h1,main").first().waitFor();
        await page.waitForLoadState("networkidle");
        await page.evaluate(() => document.fonts.ready);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        const redirect = new URL(page.url()).pathname !== route;
        if (response.status() !== 200 || redirect || overflow > 1) {
          result.failures.push({ route, status: response.status(), overflow, redirect });
        } else result.passed.push(route);
        if (route !== "/login") await page.close();
        return page;
      }
      for (const route of ["/", "/policies", "/register", "/forgot-password"]) await check(route);
      const page = await check("/login");
      stage = "sign in";
      assert.equal(page.url(), origins[0] + "/login");
      await page.getByLabel("Email address", { exact: true }).fill(seller.email);
      await page.getByLabel("Password", { exact: true }).fill(seller.password);
      await page.getByRole("button", { name: "Log In", exact: true }).click();
      await page.waitForURL("**/marketplace**");
      await page.waitForLoadState("networkidle");
      await page.close();
      for (const route of ["/marketplace", "/sell", "/my-listings", "/favorites", "/messages",
        "/reservations", "/notifications", "/profile", "/profile/edit"]) await check(route);
    } catch {
      result.failures.push({ stage });
    } finally {
      await browser?.close();
      await writeFile(".qa/screen-results.json", JSON.stringify(evidence, null, 2));
    }
  }
  assert.ok(evidence.every(entry => !entry.failures.length && !entry.errors), "QA screen checks failed. See .qa/screen-results.json.");
}
