import { expect, test } from "@playwright/test";
import { ROOT, host } from "./helpers.ts";

const shot = (name: string) => test.info().outputPath(name);

// The root address: what Bike is, Start free to sign up, Log in for
// everyone else. Its screenshots load through the host routing. Workspaces don't show it.
// Freewheel's home page is the dark one chosen Dec 6, word for word (plan §9j F17): its words are checked here.
test("the landing page on the root, and its ways in", async ({ page }) => {
  await page.goto(ROOT);
  await expect(page.getByRole("heading", { level: 1, name: "The ERP built for AI to run, and for you to control" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Fast because it does less work\./ })).toBeVisible();
  await expect(page.getByText("AI does the busywork, you make the calls", { exact: false }).first()).toBeVisible();
  // Start free: the header's and the closing one go down to the email box (#start) or to sign-up; the hero's is the
  // email box's button, which takes the email to sign-up.
  const start = page.getByRole("link", { name: /^Start free/ });
  await expect(start.first()).toBeVisible();
  for (const a of await start.all()) await expect(a).toHaveAttribute("href", /^(\/signup|#start)$/);
  await expect(page.getByRole("link", { name: /Request access/ })).toHaveCount(0);
  await page.getByLabel("Work email").first().fill("rosa@parkside.test");
  await page.getByRole("button", { name: "Start free" }).first().click();
  await page.waitForURL(`${ROOT}/signup?email=rosa%40parkside.test`);
  await expect(page.getByLabel("Work email")).toHaveValue("rosa@parkside.test");
  await page.goto(ROOT);
  // The pictures (the design draws its windows; none are loaded).
  for (const img of await page.locator("img").all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  // From the top, so the sticky header is drawn where it sits.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: shot("landing.png"), fullPage: true });
  // The dark header says "Sign in" (the design's words, F17).
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.waitForURL(`${ROOT}/login`);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  // A workspace's address doesn't show it.
  await page.goto(host("fernwood", "/"));
  await expect(page.getByRole("heading", { level: 1, name: /built for AI to run/ })).toHaveCount(0);
});

// Not on the dark home page chosen Dec 6 (plan §9j F17): its hero has no "point and click" line to keep together.
test.skip("the hero's last line doesn't leave \"click\" alone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(ROOT);
  const line = (word: string) =>
    page.getByText("Your team works in it by point and click.").evaluate((p, w) => {
      const text = p.firstChild!;
      const at = text.textContent!.lastIndexOf(w);
      const r = document.createRange();
      r.setStart(text, at);
      r.setEnd(text, at + w.length);
      return r.getBoundingClientRect().top;
    }, word);
  expect(await line("click")).toBe(await line("point"));
  await page.screenshot({ path: shot("site-copy-hero.png") });
});
