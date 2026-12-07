import { tmpdir } from "node:os";
import { expect, test, type Page } from "@playwright/test";
import { host, ROOT, signIn } from "./helpers.ts";

// G2 · The gallery, with the sample set kept with the tests (GALLERY_DIR). On bikeapp.si: the gallery and the set's
// page, its text as it gets added, Start free. In Bike, on fernwood-g2 (Fernwood's people, no
// apps): Wade goes from Home's empty state to the set, keeps the people suggested by job title, reads the plan and
// adds it; adding it again is refused and writes nothing. Maya can't reach any of it.
test.describe.configure({ mode: "serial" });

const SUB = "fernwood-g2";
const shot = (page: Page, code: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/${code}.png` });
const shotFull = (page: Page, code: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/${code}.png`, fullPage: true });

test("the public gallery and the set's page (g2-a, g2-b)", async ({ page }) => {
  await page.goto(`${ROOT}/apps`);
  await page.getByRole("link", { name: "Start from a ready-made app set →" }).click();
  await expect(page).toHaveURL(`${ROOT}/gallery`);
  await expect(page.getByRole("heading", { name: "Ready the day you add them" })).toBeVisible();
  await shotFull(page, "g2-built-a-gallery");

  await page.getByRole("link", { name: /Sample office/ }).click();
  await expect(page).toHaveURL(`${ROOT}/gallery/sample`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Requests, approvals and allowances for a small office");
  const requests = page.getByRole("article", { name: "Requests" });
  await expect(requests.getByText("Submitted requests wait on the approver.")).toBeVisible();
  await expect(requests.getByText("Approver sees every request, edit and move them.")).toBeVisible();
  await expect(requests.getByText("Requests over $1,000 are sent to the team leads.")).toBeVisible();
  await expect(requests.getByText("Changed in Ontology › Company rules.")).toHaveCount(0);
  await expect(page.getByRole("article", { name: "Categories" }).getByText("Team leads see every category, add and edit them.")).toBeVisible();
  await expect(page.getByText("Bike suggests people whose job title is “Office manager” or “Operations”.")).toBeVisible();
  await expect(page.getByText("Paying suppliers: Bike doesn't connect to banks yet.")).toBeVisible();
  await shotFull(page, "g2-built-b-set");

  await expect(page.locator("main").getByRole("link", { name: "Start free" }).last()).toHaveAttribute("href", "/signup");
});

test("a set that isn't listed, or isn't there, is a 404", async ({ page }) => {
  for (const p of ["/gallery/draft", "/gallery/nothing", "/gallery/..%2Fsample"]) expect((await page.goto(`${ROOT}${p}`))!.status(), p).toBe(404);
});

// Deferred: adding a ready app set in a company isn't built in Freewheel yet (plan §9j F17, default 1: "adding a
// ready app set (not built in Freewheel yet)"); the site's gallery pages are.
test.skip("Wade adds the set to an empty company (g2-c to g2-h)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await expect(page.getByRole("heading", { name: "What should Bike run for you next, Wade?" })).toBeVisible();
  await shot(page, "g2-built-c-home");
  await page.getByRole("link", { name: "Or start from an app set" }).click();
  await expect(page).toHaveURL(host(SUB, "/gallery"));
  await shot(page, "g2-built-c2-gallery");

  await page.getByRole("link", { name: /Sample office/ }).click();
  await expect(page).toHaveURL(host(SUB, "/gallery/sample"));
  await expect(page.getByRole("checkbox")).toHaveCount(3);
  await expect(page.getByText("Needs Categories")).toBeVisible();
  await expect(page.getByText("3 of 3 apps")).toBeVisible();
  await shot(page, "g2-built-d-apps");

  // Suggested from People's job titles: Krishna (Operations); Priya (Engineering lead) and Dev (Growth lead).
  await page.getByRole("button", { name: "Next: People" }).click();
  const approver = page.getByRole("group", { name: "Approver" });
  await expect(approver.getByRole("button", { name: "Approver" })).toContainText("Krishna");
  await expect(approver.getByText("One person. Approves or declines requests.")).toBeVisible();
  const leads = page.getByRole("group", { name: "Team leads" });
  await expect(leads.getByRole("button", { name: /^Remove / })).toHaveCount(2);
  await expect(leads.getByText("Priya Nair")).toBeVisible();
  await expect(leads.getByText("Dev Kumar")).toBeVisible();
  await expect(leads.getByText("Suggested from job titles")).toBeVisible();
  await shot(page, "g2-built-e-people");

  await page.getByRole("button", { name: "Next: Plan" }).click();
  await expect(page.getByRole("region", { name: "Categories" }).getByText("Priya Nair and Dev Kumar see every category, add and edit them.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Requests" }).getByText("Krishna sees every request, edit and move them.")).toBeVisible();
  await expect(page.getByText("Ontology › Company rules: adds “Requests over $1,000 are sent to the team leads.”")).toBeVisible();
  await expect(page.getByText("People: Krishna, Priya Nair and Dev Kumar get roles in these apps.")).toBeVisible();
  await expect(page.getByText("3 apps · no AI used")).toBeVisible();
  await shot(page, "g2-built-f-plan");

  await page.getByRole("button", { name: "Add these apps" }).click();
  await expect(page.getByRole("heading", { name: "Sample office is added" })).toBeVisible();
  await expect(page.getByText("3 apps, 2 roles and 1 company rule, added by you just now.", { exact: false })).toBeVisible();
  const sidebar = page.getByRole("navigation").first();
  for (const name of ["Categories", "Requests", "Allowances"]) await expect(sidebar.getByRole("link", { name, exact: true })).toBeVisible();
  await shot(page, "g2-built-h-added");

  await page.getByRole("link", { name: "See it in the Audit log →" }).click();
  await expect(page.getByText(/Sample office/).first()).toBeVisible();
});

// Deferred: adding a ready app set in a company isn't built in Freewheel yet (plan §9j F17, default 1: "adding a
// ready app set (not built in Freewheel yet)"); the site's gallery pages are.
test.skip("adding it again is refused in the kernel's words, and nothing is added (g2-g)", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/gallery/sample"));
  await page.getByRole("button", { name: "Next: People" }).click();
  await page.getByRole("button", { name: "Next: Plan" }).click();
  const alert = page.getByRole("alert").filter({ hasText: "You already have" });
  await expect(alert).toContainText("You already have an app called Categories.");
  await expect(alert).toContainText("You already have an app called Requests.");
  await expect(page.getByRole("button", { name: "Add these apps" })).toBeDisabled();
  await shot(page, "g2-built-g-refused");
  await expect(page.getByRole("navigation").first().getByRole("link", { name: "Categories", exact: true })).toHaveCount(1);
});

// Deferred: adding a ready app set in a company isn't built in Freewheel yet (plan §9j F17, default 1: "adding a
// ready app set (not built in Freewheel yet)"); the site's gallery pages are.
test.skip("Maya can't reach the gallery or its way in", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await expect(page.getByRole("link", { name: "Or start from an app set" })).toHaveCount(0);
  for (const p of ["/gallery", "/gallery/sample"]) expect((await page.goto(host(SUB, p)))!.status(), p).toBe(404);
});
