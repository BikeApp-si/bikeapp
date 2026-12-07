import { expect, test } from "@playwright/test";
import { ROOT, mailTo } from "./helpers.ts";

const shot = (name: string) => test.info().outputPath(name);

// Contact in the site's menu opens a short form; sending it emails APPLY_TO (wade@bikeapp.si in the tests) with the
// sender as Reply-To, and a thank-you takes the form's place. The old /apply address leads here. A bot filling the
// hidden field gets the thank-you and sends nothing.

test("the contact form emails the message to Wade, ready to answer with Reply", async ({ page }) => {
  const run = Date.now().toString(36);
  const before = new Set((await mailTo("wade@bikeapp.si")).map((m) => m.id));
  // The dark home page's footer has only its own words (plan §9j F17, default 3); the site's menu of pages, with
  // Contact, is on every inner page.
  await page.goto(`${ROOT}/why-bike`);
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Contact" }).click();
  await page.waitForURL(`${ROOT}/contact`);
  await expect(page.getByRole("heading", { level: 1, name: "Contact us" })).toBeVisible();
  await page.getByLabel("Your name").fill("Rosa Park");
  await page.getByLabel("Email").fill(`rosa-${run}@gmail.com`);
  await page.getByLabel("Company (optional)").fill(`Parkside ${run}`);
  await page.getByLabel("Message").fill("We run three clinics. Can Bike handle shifts?");
  await page.screenshot({ path: shot("contact-form.png"), fullPage: true });
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Thanks, Rosa." })).toBeVisible();
  await expect(page.getByText(`We’ll reply to rosa-${run}@gmail.com within a few days.`)).toBeVisible();
  await page.screenshot({ path: shot("contact-thanks.png"), fullPage: true });

  // The outbox in place of Mailpit: the email as sent.
  let mail: Awaited<ReturnType<typeof mailTo>>[number] | undefined;
  await expect.poll(async () => (mail = (await mailTo("wade@bikeapp.si")).find((m) => !before.has(m.id) && m.subject === `Contact: Rosa Park, Parkside ${run}`))).toBeTruthy();
  expect([mail!.replyTo]).toEqual([`rosa-${run}@gmail.com`]);
  for (const line of ["Name: Rosa Park", `Company: Parkside ${run}`, "Message: We run three clinics. Can Bike handle shifts?"]) expect(mail!.text).toContain(line);
});

test("the old /apply address leads to Contact; a missing message is asked for, and a bot's form sends nothing", async ({ page }) => {
  await page.goto(`${ROOT}/apply`);
  await page.waitForURL(`${ROOT}/contact`);
  await page.getByLabel("Your name").fill("Rosa Park");
  await page.getByLabel("Email").fill("rosa@gmail.com");
  await page.getByLabel("Message").fill(" ");
  await page.getByLabel("Message").evaluate((el) => el.removeAttribute("required"));
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Please write your message.")).toBeVisible();

  const run = Date.now().toString(36);
  const before = (await mailTo("wade@bikeapp.si")).length;
  await page.getByLabel("Message").fill("Hello");
  await page.getByLabel("Company (optional)").fill(`Botco ${run}`);
  await page.locator('input[name="website"]').evaluate((el: HTMLInputElement) => (el.value = "http://spam.test"));
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Thanks, Rosa." })).toBeVisible();
  await page.waitForTimeout(1000);
  expect((await mailTo("wade@bikeapp.si")).filter((m) => m.subject === `Contact: Rosa Park, Botco ${run}`)).toHaveLength(0);
  expect((await mailTo("wade@bikeapp.si")).length).toBe(before);
});
