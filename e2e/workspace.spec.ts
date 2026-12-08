import { expect, test } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// Maya (employee) and Wade (admin) on Home, People and the Workspace pages.
// Freewheel: Settings' tabs are a segmented control of links (not tabs).

test("Maya: her three actions, People, and nothing an admin has", async ({ page }) => {
  await signIn(page, "fernwood", "maya@fernwood.dev");
  await expect(page.getByRole("heading", { name: /^Good (morning|afternoon|evening), Maya$/ })).toBeVisible();
  const actions = page.getByRole("link", { name: /Spend|Time off/ }).filter({ hasText: /Add an expense|Request a purchase|Request time off/ });
  await expect(actions).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Customer contracts" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Audit log" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);

  // Do it yourself opens the capability with the form in the side panel.
  // Freewheel (plan §9j F9, decided default 5): a new row is added in the table, so the form is the table's new row.
  await page.getByRole("link", { name: /Add an expense/ }).click();
  await expect(page.getByRole("row", { name: "New expense" })).toBeVisible();
  await expect(page.getByRole("button", { name: "More" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Customize" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: /^People/ }).first().click();
  await expect(page.getByRole("button", { name: "Add a person" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Import CSV" })).toHaveCount(0);
  // Freewheel: a person opens from their name, a link in the row (as a row's name opens its record, plan §9j F10).
  await page.getByRole("row").filter({ has: page.getByRole("cell", { name: "Backend engineer", exact: true }) }).getByRole("link", { name: "Maya Chen" }).click();
  const panel = page.getByRole("dialog", { name: "Maya Chen" });
  await expect(panel.getByText("maya@fernwood.dev")).toBeVisible();
  await expect(panel.getByText(/Requesters in Spend/)).toBeVisible();

  // Admin pages and a capability she can't see are refused by the server.
  for (const path of ["/audit", "/settings", "/audit/csv"]) {
    const res = await page.goto(host("fernwood", path));
    expect(res?.status()).toBe(404);
  }
});

test("Wade: Settings shows the Owner and Lena; an admin is added and removed", async ({ page }) => {
  await signIn(page, "fernwood", "wade@fernwood.dev");
  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Fernwood Labs");
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Admins" }).click();
  await expect(page.getByText("Owner")).toBeVisible();
  await expect(page.getByText("Lena Ortiz")).toBeVisible();

  // Freewheel: Add an admin is a plain select, and each admin but the Owner has a Remove button on their row (no
  // Admin menu with Remove admin).
  await page.getByLabel("Add an admin").selectOption({ label: "Rita Gomez" });
  // (Rita is also an option of the closed select until she is added, and again after: only what shows counts.)
  const rita = page.getByText("Rita Gomez").filter({ visible: true });
  await expect(rita).toBeVisible();
  // Rita's own row (admins after the Owner are in People's order, so she comes before Lena).
  await page.locator("div").filter({ has: rita }).filter({ has: page.getByRole("button", { name: "Remove" }) }).last().getByRole("button", { name: "Remove" }).click();
  await expect(rita).toHaveCount(0);
  await expect(page.getByText("Lena Ortiz")).toBeVisible();

  await page.getByRole("link", { name: "Audit log" }).click();
  await page.getByLabel("Search the log").fill("rita@fernwood.dev");
  await expect(page.getByRole("cell", { name: "admin.removed" }).first()).toBeVisible();
  await expect(page.getByRole("cell", { name: "admin.added" }).first()).toBeVisible();
});
