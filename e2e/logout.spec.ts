import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

test("the name at the bottom of the sidebar opens a menu: email, then Log out", async ({ page }) => {
  await signIn(page, "fernwood", "maya@fernwood.dev");
  const trigger = page.getByRole("button", { name: /Maya Chen/ });

  // Esc closes it.
  await trigger.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(page.getByRole("menu").getByText("maya@fernwood.dev")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // Log out ends this address's session and goes to 1a.
  await trigger.click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.waitForURL(host("fernwood", "/login"));
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();

  // A protected page now sends you to 1a.
  await page.goto(host("fernwood", "/home"));
  await page.waitForURL(host("fernwood", "/login"));
});
