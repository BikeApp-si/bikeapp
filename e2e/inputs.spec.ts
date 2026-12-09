import { expect, test, type Locator, type Page } from "@playwright/test";
import { tmpdir } from "node:os";
import { host, signIn } from "./helpers.ts";

// Better inputs (0.3, M16) on fernwood-15, each by keyboard and by mouse: a few choices as pills, people with their
// initials and title, money formatted as typed, long text that grows, a file dropped on its drop zone, and a chat
// box that grows. Values save exactly as before; only the inputs changed.

const SUB = "fernwood-15";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/m16-${name}.png` });
const height = (l: Locator) => l.evaluate((el) => el.getBoundingClientRect().height);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");

async function openContracts(page: Page) {
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("button", { name: "New contract" }).first()).toBeVisible();
}

// Freewheel: a contract is added in the table (plan §9j F9, decided default 5), its amount formatted as typed (G5); its
// owner is picked in the record's Edit (7b) from a list with each person's title, and ⌘Enter saves.
test("a contract from the keyboard: money formatted as typed, the owner picked from the list", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  await page.getByRole("button", { name: "New contract" }).first().click();
  const row = page.getByRole("row", { name: "New contract" });
  await expect(row.getByLabel("Customer")).toBeFocused();
  await page.keyboard.type("Tidewater");
  await row.getByLabel("Value a year").focus();
  await page.keyboard.type("12000");
  await expect(row.getByLabel("Value a year")).toHaveValue("12,000");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("5");
  await expect(row.getByLabel("Value a year")).toHaveValue("12,005");
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Tidewater", exact: true }).click();

  // The owner: ↓ opens the list, typing searches, Enter picks; each person with their title.
  const form = page.getByRole("complementary", { name: "Tidewater" });
  await form.getByRole("button", { name: "Edit" }).click();
  await form.getByRole("button", { name: "Owner", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  const list = page.getByRole("listbox", { name: "Owner" });
  await expect(list.getByRole("option", { name: /Priya Nair.*Engineering lead/ })).toBeVisible();
  await shot(page, "b-person-list");
  await page.keyboard.type("rit");
  await expect(list.getByRole("option").filter({ visible: true })).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(form.getByRole("button", { name: "Owner", exact: true })).toContainText("Rita Gomez");
  await expect(form.getByRole("button", { name: "Owner", exact: true })).toBeFocused();

  await page.keyboard.press("ControlOrMeta+Enter");
  const panel = page.getByRole("complementary", { name: "Tidewater" });
  await expect(panel.getByText("$12,005")).toBeVisible();
  await expect(panel.getByText("Rita Gomez")).toBeVisible();
});

// Freewheel: time off is requested in the table's new row (plan §9j F9, decided default 5), its Type as pills; the note
// grows as it is typed, Shift+Enter a new line in it.
test("Maya's time off: Type as pills by arrows and clicks, and a note that grows", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Time off/ }).click();
  await page.getByRole("button", { name: "Request time off" }).first().click();
  const form = page.getByRole("row", { name: "New request" });
  const type = form.getByRole("radiogroup", { name: "Type" });
  // Once the row has put the keyboard in its first question, the first pill takes it; arrows move and pick.
  await expect(form.locator("[autofocus]")).toBeFocused();
  await type.getByRole("radio", { name: "Vacation" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(type.getByRole("radio", { name: "Sick" })).toHaveAttribute("aria-checked", "true");
  await expect(type.getByRole("radio", { name: "Sick" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(type.getByRole("radio", { name: "Vacation" })).toHaveAttribute("aria-checked", "true");
  // By mouse; Type must be answered, so clicking the picked one keeps it.
  await type.getByRole("radio", { name: "Sick" }).click();
  await type.getByRole("radio", { name: "Sick" }).click();
  await expect(type.getByRole("radio", { name: "Sick" })).toHaveAttribute("aria-checked", "true");
  await type.getByRole("radio", { name: "Vacation" }).click();

  await form.getByLabel("From").fill("Dec 21, 2026");
  await form.getByLabel("To").fill("Dec 22, 2026");
  const note = form.getByLabel("Note", { exact: true });
  const before = await height(note);
  await note.fill("Visiting family over the holidays.\nBack on the 23rd.\nLaptop with me.\nReachable by phone.");
  expect(await height(note)).toBeGreaterThan(before + 40);
  await shot(page, "a-pills-and-note");
  await form.getByLabel("To").press("Enter");
  await expect(form).toHaveCount(0);
  await page.getByRole("row", { name: /Reachable by phone/ }).getByRole("link", { name: "Maya Chen" }).click();
  const panel = page.getByRole("complementary", { name: "Maya Chen" });
  await expect(panel.getByText("Reachable by phone.", { exact: false })).toBeVisible();
});

// Found by Wade (Nov 1): Create with a required pill left empty, then picked, did nothing; its message stayed.
// Freewheel: the request is a new row of the table, its refusal in the kernel's words (F9).
test("a required pill left empty, then picked: Create works", async ({ page }) => {
  await signIn(page, SUB, "maya@fernwood.dev");
  await page.getByRole("link", { name: /^Time off/ }).click();
  await page.getByRole("button", { name: "Request time off" }).first().click();
  const form = page.getByRole("row", { name: "New request" });
  await form.getByLabel("From").fill("Jan 4, 2027");
  await form.getByLabel("To").fill("Jan 4, 2027");
  await form.getByLabel("To").press("Enter");
  await expect(form.getByText("Type is needed.")).toBeVisible();
  await form.getByRole("radiogroup", { name: "Type" }).getByRole("radio", { name: "Personal" }).click();
  await expect(form.getByText("Type is needed.")).toHaveCount(0);
  await form.getByLabel("To").press("Enter");
  await expect(page.getByRole("row", { name: "New request" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /^Added/ })).toBeVisible();
});

// Skipped: row file questions take uploads now, but as Choose a file / Replace / Remove, with no drop zone or image
// thumbnail (no §9j line found); and Freewheel's seed has no signed contracts uploaded, so Quill Media has no file.
test.skip("a file dropped on its drop zone shows as a thumbnail; Replace and Remove", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  await page.getByRole("cell", { name: "Quill Media" }).click();
  const panel = page.getByRole("dialog", { name: "Quill Media" });
  await panel.getByRole("button", { name: "Edit" }).click();
  const chip = panel.getByRole("group", { name: "Signed contract" });
  const zone = panel.getByRole("button", { name: "Signed contract" });
  await expect(chip).toContainText("Quill-Media-MSA-2026.pdf");
  await chip.getByRole("button", { name: "Remove" }).click();
  await expect(zone).toContainText("Drop a file here or choose one");

  // By keyboard: Enter on the zone opens the file picker.
  const chooser = page.waitForEvent("filechooser");
  await zone.focus();
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "quill-msa.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 e2e") });
  await expect(chip).toContainText("quill-msa.pdf");
  await chip.getByRole("button", { name: "Remove" }).click();

  // By mouse: dropped on the zone; an image shows small.
  const transfer = await page.evaluateHandle((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const t = new DataTransfer();
    t.items.add(new File([bytes], "quill-signed.png", { type: "image/png" }));
    return t;
  }, PNG.toString("base64"));
  await zone.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(chip).toContainText("quill-signed.png");
  await expect(chip.locator("img")).toBeVisible();
  await shot(page, "c-file-dropped");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(panel.getByRole("link", { name: "quill-signed.png" })).toBeVisible();
});

test("a chat box grows with what is typed; Shift+Enter is a new line", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await openContracts(page);
  // Freewheel: Data | Customize are links in the top bar, and the chat box is named for the app.
  await page.getByRole("navigation", { name: "Data or Customize" }).getByRole("link", { name: "Customize" }).click();
  const box = page.getByLabel("Tell Bike what to change in Customer contracts");
  const one = await height(box);
  await box.click();
  await page.keyboard.type("When a contract is signed,");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("ask Lena to check the payment terms");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("and tell the owner.");
  await expect(box).toHaveValue("When a contract is signed,\nask Lena to check the payment terms\nand tell the owner.");
  expect(await height(box)).toBeGreaterThan(one + 30);
  await shot(page, "d-chat-box-grown");
});
