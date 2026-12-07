import { expect, test } from "@playwright/test";
import { ROOT, host } from "./helpers.ts";

// Bike's violet B as the browser tab and bookmark icon, on bikeapp.si and on every company's address.
test("the favicon and icons are served on the root and a company's address, and named by each page", async ({ page, request }) => {
  for (const base of [ROOT, host("fernwood", "")]) {
    for (const [path, type] of [
      ["/favicon.ico", "image/x-icon"],
      ["/icon.svg", "image/svg+xml"],
      ["/apple-icon.png", "image/png"],
    ]) {
      const res = await request.get(`${base}${path}`);
      expect(res.status(), `${base}${path}`).toBe(200);
      expect(res.headers()["content-type"], `${base}${path}`).toContain(type);
    }
  }
  for (const url of [ROOT, host("fernwood", "/login")]) {
    await page.goto(url);
    await expect(page.locator('head link[rel="icon"][href^="/icon.svg"]')).toHaveCount(1);
    await expect(page.locator('head link[rel="apple-touch-icon"]')).toHaveCount(1);
  }
});
