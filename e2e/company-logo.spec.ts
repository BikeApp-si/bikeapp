import { expect, test, type Page } from "@playwright/test";
import { host, signUp } from "./helpers.ts";

// A company's own address shows Bike's B until an admin uploads a logo in Settings; then its sign-in page and
// browser tab show the company's logo, served without signing in (and only that image).

const run = Date.now().toString(36);
const who = { name: "Lina Park", email: `lina-${run}@logo.test`, company: `Logo ${run}`, sub: `logo${run}` };

async function signedOut(page: Page) {
  const ctx = await page.context().browser()!.newContext();
  return ctx.newPage();
}

test("the company's logo replaces Bike's B on its sign-in page and browser tab, once uploaded", async ({ page }) => {
  await signUp(page, who);

  // Before a logo: Bike's B, and no logo to fetch.
  const before = await signedOut(page);
  await before.goto(host(who.sub, "/login"));
  await expect(before.getByRole("img", { name: "Bike" })).toBeVisible();
  await expect(before.locator('head link[rel="icon"][href^="/icon.svg"]')).toHaveCount(1);
  expect((await before.request.get(host(who.sub, "/logo"))).status()).toBe(404);
  await before.context().close();

  // An admin uploads a logo in Settings.
  await page.goto(host(who.sub, "/settings"));
  await page.locator('input[type="file"]').setInputFiles("src/web/email-logo.png"); // Bike 1's public/email-logo.png
  await expect(page.getByRole("img", { name: "Logo" })).toBeVisible();

  // Signed out: the logo on the sign-in page, as the tab's icon, and served as an image.
  const after = await signedOut(page);
  await after.goto(host(who.sub, "/login"));
  await expect(after.getByRole("img", { name: "Bike" })).toHaveCount(0);
  const logo = after.locator('main img[src^="/logo?v="]');
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(after.locator('head link[rel="icon"][href^="/logo?v="]')).toHaveCount(1);
  const res = await after.request.get(host(who.sub, "/logo"));
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("image/png");
  await after.screenshot({ path: "tmp/screens/company-logo-login.png" });

  // Fernwood, with no logo, still shows Bike's B.
  await after.goto(host("fernwood", "/login"));
  await expect(after.getByRole("img", { name: "Bike" })).toBeVisible();
  await after.context().close();
});
