import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { STEP4 } from "../test/step4.ts";
import { STEP5 } from "../test/step5.ts";
import { host, signIn } from "./helpers.ts";
import { pickLayout } from "./lib/table.ts";

// The clips of the videos page (/videos), recorded from Bike on the seeded companies, replaying the AI answers the
// flows recorded (each in the same order as its own flow: step5, customize, build). Each clip is every frame Chrome
// paints, with its time, in VIDEOS_DIR/<clip>; marketing/bike-home-g/video/src/make-videos.py cuts them to the voice.
// A 1440 × 810 window at 4/3, so each frame is 1920 × 1080. The pointer is drawn in the page (pointer.js below).
const DIR = process.env.VIDEOS_DIR;
test.skip(!DIR, "only when recording the videos page's clips");
test.use({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 4 / 3 });
test.describe.configure({ mode: "serial" });

const FILES = path.join(import.meta.dirname, "..", "test", "files");
const AI = { timeout: 60_000 };

// A pointer drawn in the page, following the mouse, with a ring on each press; kept where it was across pages.
const POINTER = `(() => {
  const at = JSON.parse(sessionStorage.getItem("vp") || '{"x":720,"y":600}');
  const put = () => {
    if (!document.body || document.getElementById("vp")) return;
    const p = document.createElement("div");
    p.id = "vp";
    p.style.cssText = "position:fixed;left:0;top:0;width:22px;height:28px;z-index:2147483647;pointer-events:none;transform:translate(" + at.x + "px," + at.y + "px)";
    p.innerHTML = '<svg width="22" height="28" viewBox="0 0 22 28"><path d="M2 2 L2 22 L7.5 17 L11 25.5 L14.5 24 L11 15.8 L18.5 15.8 Z" fill="#111" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    document.body.appendChild(p);
  };
  document.addEventListener("DOMContentLoaded", put);
  put();
  addEventListener("mousemove", (e) => {
    at.x = e.clientX; at.y = e.clientY; sessionStorage.setItem("vp", JSON.stringify(at));
    const p = document.getElementById("vp"); if (p) p.style.transform = "translate(" + at.x + "px," + at.y + "px)";
  }, true);
  addEventListener("mousedown", (e) => {
    const r = document.createElement("div");
    r.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;width:34px;height:34px;border-radius:50%;border:3px solid rgba(30,144,255,0.85);left:" + (e.clientX - 17) + "px;top:" + (e.clientY - 17) + "px;transition:transform .45s ease-out,opacity .45s ease-out";
    document.body.appendChild(r);
    requestAnimationFrame(() => { r.style.transform = "scale(1.8)"; r.style.opacity = "0"; });
    setTimeout(() => r.remove(), 600);
  }, true);
})();`;

let at = { x: 720, y: 600 };
test.beforeEach(async ({ page }) => {
  at = { x: 720, y: 600 };
  await page.addInitScript(`sessionStorage.removeItem("vp")`);
  await page.addInitScript(POINTER);
});

// Records the page while `run` goes: every frame Chrome paints, with its time.
async function record(page: Page, name: string, run: () => Promise<void>) {
  const dir = `${DIR}/${name}`;
  mkdirSync(dir, { recursive: true });
  const frames: { file: string; t: number }[] = [];
  let running = true;
  const shoot = (async () => {
    while (running) {
      const t = Date.now() / 1000;
      const file = `f${String(frames.length).padStart(5, "0")}.jpg`;
      // A page between two addresses can't be taken; the last frame stays until the next one.
      const shot = await page.screenshot({ type: "jpeg", quality: 90 }).catch(() => null);
      if (!shot) { await page.waitForTimeout(30); continue; }
      writeFileSync(`${dir}/${file}`, shot);
      frames.push({ file, t });
    }
  })();
  await page.waitForTimeout(700);
  await run();
  await page.waitForTimeout(900);
  running = false;
  await shoot;
  writeFileSync(`${dir}/frames.json`, JSON.stringify(frames));
}

async function glide(page: Page, x: number, y: number) {
  await page.mouse.move(x, y, { steps: 14 });
  at = { x, y };
  await page.waitForTimeout(150);
}
// Glides to the middle of what it clicks (brought into view smoothly first), then clicks it there.
async function press(page: Page, locator: Locator) {
  await show(page, locator);
  const b = (await locator.boundingBox())!;
  await glide(page, b.x + b.width / 2, b.y + b.height / 2);
  await locator.click();
}
async function show(page: Page, locator: Locator) {
  const shown = await locator.evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; });
  if (!shown) {
    await locator.evaluate((el) => el.scrollIntoView({ behavior: "smooth", block: "center" }));
    await page.waitForTimeout(900);
  }
}
async function hover(page: Page, locator: Locator, wait = 1200) {
  await show(page, locator);
  const b = (await locator.boundingBox())!;
  await glide(page, b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(wait);
}
// Scrolls what holds the chat (or the page) smoothly to the bottom, or by `by` pixels.
async function scroll(page: Page, by: number, wait = 1400) {
  await page.mouse.wheel(0, by);
  await page.waitForTimeout(wait);
}
async function typeIn(page: Page, box: Locator, text: string, delay = 22) {
  await press(page, box);
  await page.keyboard.type(text, { delay });
  await page.waitForTimeout(400);
}
const attach = async (page: Page, files: string[]) => {
  const chooser = page.waitForEvent("filechooser");
  await press(page, page.getByLabel("Attach files").last());
  await (await chooser).setFiles(files);
  for (const f of files) await expect(page.getByRole("button", { name: `Remove ${path.basename(f)}` })).toBeVisible();
  await page.waitForTimeout(500);
};

// ── Build from your documents ──────────────────────────────────────────────────────────────────────────────────────

test("build: the write-up, policies and old export become a plan", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "fernwood-pack", "wade@fernwood.dev");
  await page.goto(host("fernwood-pack", "/home"));
  const box = page.getByLabel("Message to Bike");
  await expect(box).toBeVisible();
  await record(page, "build-plan", async () => {
    await attach(page, STEP4.files);
    await typeIn(page, box, STEP4.message);
    await press(page, page.getByRole("button", { name: "Send" }));
    await page.waitForURL(/\/home\?chat=/);
    await expect(page.getByText(/I read your (.*)?write-up/)).toBeVisible(AI);
    await page.waitForTimeout(1500);
    for (let i = 0; i < 6; i++) await scroll(page, 380, 1300);
    await hover(page, page.getByRole("button", { name: "Build all" }), 1800);
  });
});

test("build: a plan, changed by a reply with the contract policy", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "fernwood-new", "wade@fernwood.dev");
  await page.goto(host("fernwood-new", "/home"));
  const box = page.getByLabel("Message to Bike");
  await expect(box).toBeVisible();
  await record(page, "build-reply", async () => {
    await typeIn(page, box, STEP5.contracts, 14);
    await press(page, page.getByRole("button", { name: "Send" }));
    await page.waitForURL(/\/home\?chat=/);
    await expect(page.getByText(/^None of your 5 apps track (customer )?contracts/)).toBeVisible(AI);
    await page.waitForTimeout(1500);
    await attach(page, [`${FILES}/Fernwood-contract-policy.pdf`]);
    await typeIn(page, page.getByLabel("Message"), STEP5.tweak);
    await press(page, page.getByRole("button", { name: "Send" }));
    await expect(page.getByText(/^v1 of 2 · /)).toBeVisible(AI);
    await page.waitForTimeout(1200);
    await hover(page, page.getByText(/Legal review/).last(), 2500);
  });
});

test("build: today's contracts checked, created and imported", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "fernwood-new", "wade@fernwood.dev");
  await page.goto(host("fernwood-new", "/home"));
  const box = page.getByLabel("Message to Bike");
  await expect(box).toBeVisible();
  await box.fill(STEP5.contracts);
  await page.getByRole("button", { name: "Send" }).click();
  await page.waitForURL(/\/home\?chat=/);
  await expect(page.getByText(/^None of your 5 apps track (customer )?contracts/)).toBeVisible(AI);
  await record(page, "build-import", async () => {
    await attach(page, [`${FILES}/contracts.csv`]);
    await typeIn(page, page.getByLabel("Message"), STEP5.importNote);
    await press(page, page.getByRole("button", { name: "Send" }));
    await expect(page.getByText("I checked contracts.csv.")).toBeVisible(AI);
    await page.waitForTimeout(1500);
    await hover(page, page.getByText(/Set Renews on to Start \+ 1 year/).last(), 1800);
    await press(page, page.getByRole("button", { name: "Create and import 12 contracts" }));
    const open = page.getByRole("link", { name: "Open Customer contracts" });
    await expect(open).toBeVisible(AI);
    await page.waitForTimeout(1000);
    await press(page, open);
    await expect(page.getByRole("row", { name: "Count 12 Sum $296,400" })).toBeVisible();
    await page.waitForTimeout(2500);
  });
});

// ── Everyday work ──────────────────────────────────────────────────────────────────────────────────────────────────

const contracts = async (page: Page, sub: string) => {
  await page.goto(host(sub, "/home"));
  await page.getByRole("link", { name: "Customer contracts" }).first().click();
  await expect(page.getByRole("cell", { name: "Lumen Retail", exact: true })).toBeVisible();
};

test("work: a cell changed, a contract moved on from its record", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await contracts(page, "fernwood-shots");
  await record(page, "work-table", async () => {
    const row = page.getByRole("row", { name: /Lumen Retail/ });
    await press(page, row.getByRole("cell", { name: "60 days" }));
    const input = page.locator("input:focus");
    await expect(input).toBeVisible();
    await input.selectText();
    await page.keyboard.type("45", { delay: 180 });
    await page.keyboard.press("Enter");
    await expect(row.getByRole("cell", { name: "45 days" })).toBeVisible();
    await page.waitForTimeout(900);
    await press(page, page.getByRole("link", { name: "Sable Analytics", exact: true }).first());
    const panel = page.getByRole("complementary", { name: "Sable Analytics" });
    const step = panel.getByRole("button", { name: "Signed", exact: true });
    await expect(step).toBeVisible();
    await page.waitForTimeout(900);
    await press(page, step);
    await page.waitForTimeout(500);
    await press(page, page.getByRole("menuitem", { name: "Active" }));
    await expect(panel.getByRole("button", { name: "Active", exact: true })).toBeVisible();
    await page.waitForTimeout(1500);
  });
});

test("work: contracts as a board, one dragged on", async ({ page }) => {
  await signIn(page, "fernwood-20", "wade@fernwood.dev");
  await contracts(page, "fernwood-20");
  await record(page, "work-board", async () => {
    await pickLayout(page, "Board");
    await page.waitForTimeout(1200);
    const card = page.getByRole("article", { name: "Sable Analytics", exact: true });
    const to = page.getByRole("region", { name: "Active", exact: true });
    const from = (await card.boundingBox())!;
    const target = (await to.boundingBox())!;
    await glide(page, from.x + 40, from.y + 15);
    await page.mouse.down();
    await page.mouse.move(target.x + 60, from.y + 10, { steps: 25 });
    await page.waitForTimeout(400);
    await page.mouse.move(target.x + 70, from.y + 20, { steps: 3 });
    await page.mouse.up();
    await expect(to.getByRole("article", { name: "Sable Analytics" })).toBeVisible();
    await page.waitForTimeout(2000);
  });
});

test("work: Priya approves Maya's time off from her Inbox", async ({ page }) => {
  await signIn(page, "fernwood-31", "priya@fernwood.dev");
  await page.goto(host("fernwood-31", "/home"));
  await record(page, "work-inbox", async () => {
    await press(page, page.getByRole("link", { name: /^Inbox/ }));
    await expect(page.getByRole("heading", { level: 1, name: "Inbox" })).toBeVisible();
    await page.waitForTimeout(1500);
    await press(page, page.getByRole("link", { name: /Maya Chen · Approve or decline/ }));
    const panel = page.locator("aside#panel").and(page.getByRole("complementary", { name: "Maya Chen", exact: true }));
    await expect(panel).toBeVisible();
    await page.waitForTimeout(1200);
    await press(page, panel.getByRole("button", { name: "Approve" }));
    await expect(panel.getByText("Approved", { exact: true })).toBeVisible();
    await page.waitForTimeout(2000);
  });
});

test("work: a report, asked in words", async ({ page }) => {
  await signIn(page, "fernwood-12", "wade@fernwood.dev");
  await page.goto(host("fernwood-12", "/chats"));
  await record(page, "work-report", async () => {
    await press(page, page.getByRole("link", { name: "Spend by team, Q4" }));
    await expect(page.getByText(/This quarter so far \(Oct 1–26\), teams have spent/)).toBeVisible();
    await page.waitForTimeout(1500);
    await press(page, page.getByRole("button", { name: "Open" }));
    await expect(page.getByText("How it was worked out")).toBeVisible();
    await page.waitForTimeout(2000);
    await hover(page, page.getByText("How it was worked out"), 2000);
  });
});

// ── Customize ──────────────────────────────────────────────────────────────────────────────────────────────────────

test("customize: a legal review for big contracts, previewed and applied", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "fernwood-6", "wade@fernwood.dev");
  await contracts(page, "fernwood-6");
  await record(page, "customize", async () => {
    await press(page, page.getByRole("navigation", { name: "Data or Customize" }).getByRole("link", { name: "Customize" }));
    await expect(page.getByText("How Customer contracts works")).toBeVisible();
    await page.waitForTimeout(1200);
    const box = page.getByRole("textbox", { name: /^Tell Bike what to change in / });
    await typeIn(page, box, "Contracts over $50,000 need a legal review by Lena before they’re Active. Also remind owners 90 days before the notice date.", 16);
    await press(page, page.getByRole("button", { name: "Send" }));
    const apply = page.getByRole("button", { name: /^Apply \d+ changes$/ });
    await expect(apply).toBeVisible(AI);
    await page.waitForTimeout(1200);
    const legal = page.getByRole("listitem", { name: "Legal review" }).last();
    await hover(page, legal, 2500);
    await press(page, apply);
    await expect(page.getByText("Done. Customer contracts is at version 4.")).toBeVisible(AI);
    await page.waitForTimeout(2500);
  });
});

test("customize: the Audit log", async ({ page }) => {
  await signIn(page, "fernwood-shots", "wade@fernwood.dev");
  await page.goto(host("fernwood-shots", "/home"));
  await record(page, "audit", async () => {
    await press(page, page.getByRole("link", { name: "Audit log" }));
    await expect(page.getByLabel("Search the log")).toBeVisible();
    await page.waitForTimeout(1500);
    await press(page, page.getByRole("combobox", { name: "App" }));
    await page.getByRole("combobox", { name: "App" }).selectOption({ label: "Customer contracts" });
    await expect(page.getByRole("cell", { name: "Customer contracts", exact: true }).first()).toBeVisible();
    await page.waitForTimeout(2500);
  });
});

// ── Agents and approvals ───────────────────────────────────────────────────────────────────────────────────────────

test("agents: a key, an agent's rows, a delete that waits, approved", async ({ page, request }) => {
  test.setTimeout(180_000);
  const SUB = "fernwood-mcp";
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/settings/mcp"));
  let key = "";
  const call = (name: string, args: Record<string, unknown> = {}) =>
    request.post(host(SUB, "/mcp"), {
      headers: { authorization: `Bearer ${key}`, accept: "application/json, text/event-stream" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    });
  await record(page, "agents-key", async () => {
    await page.waitForTimeout(800);
    await press(page, page.getByRole("button", { name: "Make a key" }));
    const line = page.locator("code").filter({ hasText: "claude mcp add" });
    await expect(line).toBeVisible();
    key = (await line.textContent())!.match(/Bearer (bike_\S+?)"/)![1]!;
    await hover(page, line, 2500);
  });
  // The agent adds three expenses and asks to delete two: the delete waits for Wade.
  const ids: string[] = [];
  for (const [what, amount] of [["Taxi from the airport", 42], ["Team lunch", 86], ["Train to the client", 31]] as const) {
    const res = await (await call("add_row", { app: "Spend", sheet: "Expenses", values: { "What for": what, Date: "2026-10-26", Amount: amount, Category: "Travel" } })).json();
    expect(res.result.isError, res.result.content[0].text).toBeFalsy();
    const id = res.result.content[0].text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0];
    if (id) ids.push(id);
  }
  const held = await (await call("delete_rows", { row_ids: ids.slice(0, 2) })).json();
  expect(held.result.content[0].text).toContain("waits");
  await page.goto(host(SUB, "/home"));
  await record(page, "agents-inbox", async () => {
    await press(page, page.getByRole("link", { name: /^Inbox/ }));
    await page.waitForTimeout(1800);
    const agents = page.getByRole("region", { name: "Agents" });
    await hover(page, agents.getByText("delete 2 expenses in Expenses"), 2200);
    await press(page, agents.getByRole("button", { name: "Approve" }));
    await expect(agents).toHaveCount(0);
    await page.waitForTimeout(2000);
  });
  await record(page, "agents-audit", async () => {
    await press(page, page.getByRole("link", { name: "Audit log" }));
    await expect(page.getByLabel("Search the log")).toBeVisible();
    await typeIn(page, page.getByLabel("Search the log"), "Claude Code", 60);
    await page.keyboard.press("Enter");
    await expect(page.getByText(/via Claude Code/).first()).toBeVisible();
    await page.waitForTimeout(2500);
  });
  await page.goto(host(SUB, "/settings/mcp"));
  await record(page, "agents-auto", async () => {
    const auto = page.getByText(/Auto-approve from AI agents/).first();
    await hover(page, auto, 2500);
  });
});

// ── Accounts ───────────────────────────────────────────────────────────────────────────────────────────────────────

test("accounts: an invoice, its journal, a reversal, a month closed, the statements", async ({ page }) => {
  test.setTimeout(180_000);
  const BOOKS = "fernwood-books-shots";
  await signIn(page, BOOKS, "wade@fernwood.dev");
  await page.goto(host(BOOKS, "/accounts"));
  const tab = (name: string) => page.getByRole("navigation", { name: "Accounts" }).getByRole("link", { name, exact: true });
  await record(page, "accounts-invoice", async () => {
    await page.waitForTimeout(1200);
    await press(page, tab("Sales"));
    await page.waitForTimeout(1200);
    await press(page, page.getByText("INV/26-27/0001").first());
    await expect(page.getByText(/CGST/).first()).toBeVisible();
    await page.waitForTimeout(2500);
    await scroll(page, 400, 2000);
  });
  await record(page, "accounts-journal", async () => {
    await press(page, tab("Journals"));
    await page.waitForTimeout(1500);
    const first = page.getByRole("link", { name: /^JV\// }).first();
    await press(page, first);
    await page.waitForTimeout(1500);
    await press(page, page.getByRole("button", { name: "Reverse" }));
    await page.waitForTimeout(800);
    await press(page, page.getByRole("form", { name: /^Reverse / }).getByRole("button", { name: "Reverse" }));
    await expect(page.getByRole("link", { name: /^Reverses / })).toBeVisible();
    await page.waitForTimeout(2200);
  });
  await record(page, "accounts-months", async () => {
    await press(page, tab("Months"));
    await page.waitForTimeout(1500);
    await press(page, page.getByRole("table", { name: "Months" }).getByRole("button", { name: "Close November" }));
    await page.waitForTimeout(2200);
  });
  await record(page, "accounts-statements", async () => {
    await page.goto(host(BOOKS, "/accounts/statements/trial-balance?from=2026-10-01&to=2026-10-31"));
    await page.waitForTimeout(2200);
    await press(page, page.getByRole("navigation", { name: "Statements" }).getByRole("link", { name: /Profit and loss/i }));
    await page.waitForTimeout(2200);
    await press(page, page.getByRole("navigation", { name: "Statements" }).getByRole("link", { name: /Balance sheet/i }));
    await page.waitForTimeout(2500);
  });
});
