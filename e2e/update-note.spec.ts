import { expect, test, type Page } from "@playwright/test";
import { schemaFor } from "../src/tables/apply.ts";
import { db, host, signIn } from "./helpers.ts";
import { ADA, ADA_NOTE, MAYA, MAYA_NOTE } from "./seeds/update-note.ts";

// H1 · Update from a note (plan §9l), on notes-h1 (e2e/seeds/update-note.ts). Home's Update from a note starts a chat
// with the note; Bike's preview lists each change with a tick, what it couldn't place and its questions; Apply writes
// the ticked ones as the person, with an Undo, and the Audit log says they came from an update note. The previews here
// were read before the flow (the seed), as the reading's request names today (§9l question 8).
test.describe.configure({ mode: "serial" });
const SUB = "notes-h1";

const deal = async (name: string) => {
  const sql = db();
  try {
    const [r] = await sql.unsafe(`select value::int as value, stage from ${schemaFor(SUB)}."deals__deals" where name = $1`, [name]);
    return r;
  } finally {
    await sql.end();
  }
};
const openChat = async (page: Page, first: string) => {
  await page.goto(host(SUB, "/chats"));
  await page.getByRole("link", { name: first.slice(0, 30) }).click();
};

test("Update from a note on Home starts a chat with the note", async ({ page }) => {
  await signIn(page, SUB, MAYA);
  const box = page.getByRole("textbox", { name: "Message to Bike" });
  await box.fill("Lumen is a new lead, about 5,000.");
  await page.getByRole("button", { name: "Update from a note" }).click();
  await expect(page.locator("#chat-messages").getByText("Lumen is a new lead, about 5,000.")).toBeVisible();
  await page.goto(host(SUB, "/chats"));
  await expect(page.getByRole("row", { name: /Lumen is a new lead.*Update from a note/ })).toBeVisible();
});

test("Maya keeps one change of her note's two, applies it, and undoes it", async ({ page }) => {
  await signIn(page, SUB, MAYA);
  await openChat(page, MAYA_NOTE);
  await expect(page.getByText("Here’s what your note changes:")).toBeVisible();
  await expect(page.getByText("Kova Labs · Stage: Lead → Proposal")).toBeVisible();
  await expect(page.getByText("Kova Labs · Value: $10,000 → $12,000")).toBeVisible();
  await expect(page.getByText("Couldn’t place")).toBeVisible();
  await expect(page.getByText("No column records calls.")).toBeVisible();
  await expect(page.getByText("Which deal is the 4,000 for?")).toBeVisible();

  await page.getByRole("checkbox", { name: /Value: \$10,000 → \$12,000/ }).uncheck();
  await page.getByRole("button", { name: "Apply 1 change" }).click();
  await expect(page.getByText("Done: 1 change made.")).toBeVisible();
  expect(await deal("Kova Labs")).toEqual({ value: 1_000_000, stage: "proposal" });
  await expect(page.getByRole("button", { name: /^Apply/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Undo" }).click();
  await expect(page.getByText("Undo this change you made from an update note?")).toBeVisible();
  await expect(page.getByText("Moved Kova Labs in Deals")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone.")).toBeVisible();
  expect(await deal("Kova Labs")).toEqual({ value: 1_000_000, stage: "lead" });
});

test("Ada's note for the team names whose deal it is, and the Audit log says where the change came from", async ({ page }) => {
  await signIn(page, SUB, ADA);
  await openChat(page, ADA_NOTE);
  await expect(page.getByText("Orbit Foods · Stage: Lead → Proposal")).toBeVisible();
  await expect(page.getByText("Maya Chen’s")).toBeVisible();
  await page.getByRole("button", { name: "Apply 1 change" }).click();
  await expect(page.getByText("Done: 1 change made.")).toBeVisible();
  expect(await deal("Orbit Foods")).toEqual({ value: 300_000, stage: "proposal" });

  await page.goto(host(SUB, "/audit"));
  await expect(page.getByText(/Deals\/Orbit Foods · Lead → Proposal · via an update note/)).toBeVisible();
});
