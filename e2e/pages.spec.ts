import { tmpdir } from "node:os";
import { expect, test } from "@playwright/test";
import { ROOT, host, signIn } from "./helpers.ts";

// The pages for when something isn't there or goes wrong, in plain words with the way back, and the preview
// a link to bikeapp.si shows.
const shot = (name: string) => `${tmpdir()}/freewheel-screens/${name}.png`;

test("an address with no page: the website's 404 on bikeapp.si, the card on a company's address", async ({ page }) => {
  const res = await page.goto(`${ROOT}/no-such-page`);
  expect(res?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1, name: "Page not found" })).toBeVisible();
  await expect(page.getByText("There’s nothing at this address.")).toBeVisible();
  // Freewheel's site footer names Security twice (its own line and the extra row of inner pages).
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Security" }).first()).toBeVisible();
  await page.screenshot({ path: shot("site-404") });
  await page.getByRole("link", { name: "Go to bikeapp.si" }).click();
  await page.waitForURL(`${ROOT}/`);

  await signIn(page, "fernwood", "wade@fernwood.dev");
  expect((await page.goto(host("fernwood", "/no-such-page")))?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  await page.getByRole("link", { name: "Go to Home" }).click();
  await page.waitForURL(host("fernwood", "/home"));
});

test("something going wrong says so plainly, with Try again (and Sign in again on a company's address)", async ({ page }) => {
  await page.goto(`${ROOT}/e2e-error`);
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByText("Please try again.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await page.screenshot({ path: shot("site-error") });

  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.goto(host("fernwood", "/e2e-error"));
  await expect(page.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in again" })).toHaveAttribute("href", "/login");
  await page.screenshot({ path: shot("app-error") });
});

test("a link to bikeapp.si shows Bike's preview image", async ({ page, request }) => {
  for (const path of ["/", "/why-bike", "/security"]) {
    await page.goto(`${ROOT}${path}`);
    // Freewheel's site names its preview image at bikeapp.si itself (src/hosted/site/chrome.tsx), whatever address
    // serves the page, so a link's preview always loads; the image is checked on this address below.
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", /\/og\.png$/);
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute("content", "summary_large_image");
  }
  const img = await request.get(`${ROOT}/og.png`);
  expect(img.status()).toBe(200);
  expect(img.headers()["content-type"]).toBe("image/png");
});
