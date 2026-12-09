import { mkdirSync, writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { STEP5 } from "../test/step5.ts";
import { host, signIn } from "./helpers.ts";

// The home page's first-fold videos, recorded from Bike: building an app from documents (fernwood-new, replaying the
// answers recorded for Step 5) and point and click (fernwood-shots). Below, the point-and-click one: from fernwood-shots (reset each
// run, so nothing a test left behind). Wade changes a notice period in the table, then moves a contract on from its
// record. Each frame Chrome paints is kept with its time (HERO_VIDEO_DIR); hero-video.ts makes
// the video from them. 
const DIR = process.env.HERO_VIDEO_DIR;
test.skip(!DIR, "only when recording the home page's video");
// A 1,000 × 625 window at 2×, so the words read large and sharp. Chrome's own recording gives one pixel per point,
// so the frames are screenshots taken one after another while the steps run.
test.use({ viewport: { width: 1000, height: 625 }, deviceScaleFactor: 2 });

// The pointer is drawn afterwards, from where the mouse went
// and when (moves.json), at the video's own frame rate.
let moves: { t0: number; t1: number; x0: number; y0: number; x1: number; y1: number }[] = [];
let clicks: { t: number; x: number; y: number }[] = [];
let at = { x: 700, y: 550 };

// Records the page while it runs: every frame Chrome paints, with its time, then where the mouse went.
async function record(page: Page, name: string, run: () => Promise<void>) {
  const dir = `${DIR}/${name}`;
  mkdirSync(dir, { recursive: true });
  moves = []; clicks = [];
  const frames: { file: string; t: number }[] = [];
  let running = true;
  const shoot = (async () => {
    while (running) {
      const t = Date.now() / 1000;
      const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
      // A page between two addresses can't be taken; the last frame stays until the next one.
      const shot = await page.screenshot({ type: "jpeg", quality: 92 }).catch(() => null);
      if (!shot) { await page.waitForTimeout(30); continue; }
      writeFileSync(`${dir}/${file}`, shot);
      frames.push({ file, t });
    }
  })();
  await page.waitForTimeout(900);
  await run();
  running = false;
  await shoot;
  writeFileSync(`${dir}/frames.json`, JSON.stringify(frames));
  writeFileSync(`${dir}/moves.json`, JSON.stringify({ scale: 2, moves, clicks }));
}

async function glide(page: Page, x: number, y: number) {
  const t0 = Date.now() / 1000;
  await page.mouse.move(x, y, { steps: 12 });
  await page.waitForTimeout(Math.max(0, 750 - (Date.now() / 1000 - t0) * 1000));
  moves.push({ t0, t1: Date.now() / 1000, x0: at.x, y0: at.y, x1: x, y1: y });
  at = { x, y };
  await page.waitForTimeout(200);
}
// Glides to the middle of what it clicks, then clicks it there.
async function press(page: Page, locator: import("@playwright/test").Locator) {
  // Brought into view smoothly first, so the pointer goes where the click lands.
  const shown = await locator.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  if (!shown) {
    await locator.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    await page.waitForTimeout(900);
  }
  const b = (await locator.boundingBox())!;
  await glide(page, b.x + b.width / 2, b.y + b.height / 2);
  clicks.push({ t: Date.now() / 1000, ...at });
  await locator.click();
}

test("point and click, for the home page's video", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await page.goto(host("fernwood-shots", "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("cell", { name: "Lumen Retail", exact: true })).toBeVisible();
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(600);

  await record(page, "operate", async () => {
    // 1. A notice period changed in the table: 60 days to 45.
    const row = page.getByRole("row", { name: /Lumen Retail/ });
    const notice = row.getByRole("cell", { name: "60 days" });
    await press(page, notice);
    const box = page.locator("input:focus");
    await expect(box).toBeVisible();
    await box.selectText();
    await page.waitForTimeout(250);
    await page.keyboard.type("45", { delay: 180 });
    await page.waitForTimeout(400);
    await page.keyboard.press("Enter");
    await expect(row.getByRole("cell", { name: "45 days" })).toBeVisible();
    await page.waitForTimeout(900);

    // 2. Sable Analytics moved on from its record: Signed to Active, from its step's menu.
    const name = page.getByRole("link", { name: "Sable Analytics", exact: true }).first();
    await press(page, name);
    const panel = page.getByRole("complementary", { name: "Sable Analytics" });
    const step = panel.getByRole("button", { name: "Signed", exact: true });
    await expect(step).toBeVisible();
    await page.waitForTimeout(800);
    await press(page, step);
    const item = page.getByRole("menuitem", { name: "Active" });
    await expect(item).toBeVisible();
    await page.waitForTimeout(600);
    await press(page, item);
    await expect(panel.getByRole("button", { name: "Active", exact: true })).toBeVisible();
    await page.waitForTimeout(2200);
  });
});

const FILES = path.join(import.meta.dirname, "..", "test", "files");

test("building from documents, for the home page's video", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "fernwood-new", "wade@fernwood.dev");
  await page.goto(host("fernwood-new", "/home"));
  const box = page.getByLabel("Message to Bike");
  await expect(box).toBeVisible();
  await page.mouse.move(at.x, at.y);
  await page.waitForTimeout(600);
  await record(page, "build", async () => {
    // 1. Say what the app is for.
    await press(page, box);
    await page.keyboard.type(STEP5.contracts, { delay: 12 });
    await page.waitForTimeout(300);
    await press(page, page.getByRole("button", { name: "Send" }));
    await page.waitForURL(/\/home\?chat=/);
    await expect(page.getByText(/^None of your 5 apps track (customer )?contracts/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("button", { name: "Create Customer contracts", exact: true })).toBeVisible();
    await page.waitForTimeout(1800);
    // 2. Attach today's contracts, from the paperclip.
    const chooser = page.waitForEvent("filechooser");
    await press(page, page.getByLabel("Attach files").last());
    await (await chooser).setFiles([`${FILES}/contracts.csv`]);
    await expect(page.getByRole("button", { name: "Remove contracts.csv" })).toBeVisible();
    const msg = page.getByLabel("Message");
    await press(page, msg);
    await page.keyboard.type(STEP5.importNote, { delay: 14 });
    await press(page, page.getByRole("button", { name: "Send" }));
    await expect(page.getByText("I checked contracts.csv.")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1800);
    // 3. Create it, with the rows; then open it.
    await press(page, page.getByRole("button", { name: "Create and import 12 contracts" }));
    const open = page.getByRole("link", { name: "Open Customer contracts" });
    await expect(open).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(900);
    await press(page, open);
    await expect(page.getByRole("row", { name: "Count 12 Sum $296,400" })).toBeVisible();
    await page.waitForTimeout(2400);
  });
});
