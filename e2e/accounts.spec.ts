import { tmpdir } from "node:os";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { host, signIn } from "./helpers.ts";

// The Accounts area (0.7, A2), on fernwood-a2 (rupees, April to March). Wade, an admin, starts the books, sets the
// GSTIN, makes Priya a viewer, writes a journal that doesn't balance (Post says why), fixes it and posts it as
// JV/26-27/0001; the trial balance agrees and the bank's ledger runs; he reverses it and closes the month. Priya reads
// but can't post; Maya sees no Accounts at all.

const SUB = "fernwood-a2";
const shot = (page: Page, name: string) => page.screenshot({ path: `${tmpdir()}/freewheel-screens/a2-${name}.png` });

test.describe.configure({ mode: "serial" });

// Freewheel: an account is a select in each journal line ("Account"), the lines counted from the top.
async function pickAccount(page: Page, line: number, name: string) {
  await page.getByLabel("Account", { exact: true }).nth(line - 1).selectOption({ label: name });
}
// Freewheel: the Accounts tabs are links in a row named "Accounts", each its own page.
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Accounts" }).getByRole("link", { name, exact: true });
// Freewheel: an invoice's or bill's party is a select, and its first line's cells are named by their column
// ("Price" for Bike 1's rate). A line's GST is picked: Bike 1's editor started each line at 18%, Freewheel's packs
// start none when the country has several rates (no §9j line found).
const line = (page: Page) => ({
  customer: (name: string) => page.getByRole("combobox", { name: "Customer", exact: true }).selectOption({ label: name }),
  supplier: (name: string) => page.getByRole("combobox", { name: "Supplier", exact: true }).selectOption({ label: name }),
  fill: async (cells: Record<string, string>) => {
    for (const [label, value] of Object.entries(cells))
      if (label === "GST") await page.getByRole("combobox", { name: label, exact: true }).first().selectOption({ label: value });
      else await page.getByLabel(label, { exact: true }).first().fill(value);
  },
});
// Freewheel: a choice is a select; it reads the option chosen.
const chosen = (select: Locator) => select.locator("option:checked");

test("Wade starts the books, sets them up, and posts, reverses and closes", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/home"));
  await page.getByRole("link", { name: "Accounts" }).click();
  await expect(page.getByRole("heading", { name: "The books haven't started" })).toBeVisible();
  await page.getByRole("button", { name: "Start the books" }).click();
  const chart = page.getByRole("table", { name: "Chart of accounts" });
  await expect(chart.getByRole("row", { name: /1200 Trade receivables/ })).toBeVisible();
  await shot(page, "chart");

  // Setup: a GSTIN with a typo is refused; the right one sets the state. Freewheel: a value saves when it changes
  // (Tab leaves the box), and the state is a select.
  await tab(page, "Setup").click();
  await page.getByLabel("GSTIN").fill("27AAPFU0939F1ZW");
  await page.getByLabel("GSTIN").press("Tab");
  await expect(page.getByText("That GSTIN's last character doesn't match the rest. Check it for a typo.")).toBeVisible();
  await page.getByLabel("GSTIN").fill("27AAPFU0939F1ZV");
  await page.getByLabel("GSTIN").press("Tab");
  await expect(chosen(page.getByLabel("State", { exact: true }))).toHaveText(/Maharashtra/);
  await page.getByLabel("Priya Nair's access to the books").selectOption({ label: "Viewer" });
  await expect(chosen(page.getByLabel("Priya Nair's access to the books"))).toHaveText(/Viewer/);
  await shot(page, "setup");

  // A journal: 1,00,000 into the bank from share capital, first typed wrong.
  await tab(page, "Journals").click();
  await page.getByRole("link", { name: "New journal" }).click();
  await page.getByLabel("Memo", { exact: true }).fill("Founders' capital");
  await pickAccount(page, 1, "1110 · Bank");
  await page.getByLabel("Debit", { exact: true }).nth(0).fill("100000");
  await pickAccount(page, 2, "3100 · Share capital");
  await page.getByLabel("Credit", { exact: true }).nth(1).fill("10000");
  // Freewheel: the difference is written as a plain number, without the currency (no §9j line found).
  await expect(page.getByText(/^Difference ₹?90,000$/)).toBeVisible();
  await page.getByRole("button", { name: "Post" }).click();
  await expect(page.getByText("Debits and credits must be equal: debits ₹1,00,000, credits ₹10,000.")).toBeVisible();
  await shot(page, "unbalanced");
  await page.getByLabel("Credit", { exact: true }).nth(1).fill("100000");
  await page.getByRole("button", { name: "Post" }).click();
  await expect(page.getByText("JV/26-27/0001", { exact: true })).toBeVisible();
  await shot(page, "posted");

  // The trial balance agrees, and the bank's ledger runs.
  await tab(page, "Statements").click();
  // Freewheel: Statements opens on the profit and loss; the trial balance is its own link.
  await page.getByRole("navigation", { name: "Statements" }).getByRole("link", { name: "Trial balance" }).click();
  const tb = page.getByRole("table", { name: "Trial balance" });
  await expect(tb.getByRole("row", { name: /1110 Bank ₹1,00,000/ })).toBeVisible();
  await expect(tb.getByRole("row", { name: /Total ₹1,00,000 ₹1,00,000/ })).toBeVisible();
  await tab(page, "Chart of accounts").click();
  await page.getByRole("table", { name: "Chart of accounts" }).getByRole("link", { name: "Bank", exact: true }).click();
  await expect(page.getByRole("table", { name: "Bank ledger" }).getByRole("row", { name: /JV\/26-27\/0001 Founders' capital ₹1,00,000 ₹1,00,000/ })).toBeVisible();
  await shot(page, "ledger");

  // Reverse it: JV/26-27/0002, every line on the other side. Freewheel: Reverse asks for the date in a small form.
  await page.getByRole("link", { name: "JV/26-27/0001" }).click();
  await page.getByRole("button", { name: "Reverse" }).click();
  await page.getByRole("form", { name: "Reverse JV/26-27/0001" }).getByRole("button", { name: "Reverse" }).click();
  await expect(page.getByText("JV/26-27/0002", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reverses JV/26-27/0001" })).toBeVisible();

  // Close this month; then nothing posts into it.
  await tab(page, "Months").click();
  await page.getByRole("table", { name: "Months" }).getByRole("button", { name: /^Close/ }).first().click();
  await expect(page.getByRole("table", { name: "Months" }).getByRole("row").nth(1)).toContainText("Closed");
  await shot(page, "months");
});

test("Priya, a viewer, reads the books but can't post; Maya sees no Accounts", async ({ page, browser }) => {
  await signIn(page, SUB, "priya@fernwood.dev");
  await page.goto(host(SUB, "/accounts/journals"));
  await expect(page.getByRole("table", { name: "Journals" }).getByRole("link", { name: "JV/26-27/0001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "New journal" })).toHaveCount(0);
  // Freewheel: a viewer reads Setup but can't change it (src/web/pages/accounts-sales.test.tsx, "no changes in Setup";
  // Bike 1 hid the tab; no §9j line found).
  await tab(page, "Setup").click();
  await expect(page.getByText("GSTIN").first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: "GSTIN" })).toHaveCount(0);
  await tab(page, "Journals").click();
  await page.getByRole("link", { name: "JV/26-27/0001" }).click();
  await expect(page.getByRole("button", { name: "Reverse" })).toHaveCount(0);

  const maya = await (await browser.newContext()).newPage();
  await signIn(maya, SUB, "maya@fernwood.dev");
  await maya.goto(host(SUB, "/home"));
  await expect(maya.getByRole("link", { name: "Home" })).toBeVisible();
  await expect(maya.getByRole("link", { name: "Accounts" })).toHaveCount(0);
  const r = await maya.goto(host(SUB, "/accounts"));
  expect(r?.status()).toBe(404);
});

// Sales (A3): December is closed above, so these are dated in November. The company is in Maharashtra.
test("Wade invoices a customer in Maharashtra with CGST and SGST, credits an hour, and is paid less TDS", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/accounts/sales/parties"));
  // Freewheel: Add customer is a link to the side panel; the state is a select.
  for (const [name, gstin, state] of [
    ["Mehta & Sons", "", "Maharashtra"],
    ["Asha Traders", "29ABCDE1234F1ZW", ""],
  ] as const) {
    await page.getByRole("link", { name: "Add customer" }).click();
    const d = page.getByRole("dialog", { name: "Add customer" });
    await d.getByLabel("Name", { exact: true }).fill(name);
    if (gstin) await d.getByLabel("GSTIN", { exact: true }).fill(gstin);
    if (state) await d.getByRole("combobox", { name: "State", exact: true }).selectOption({ label: state });
    await d.getByRole("button", { name: "Add" }).click();
    await expect(d).toHaveCount(0);
  }
  await expect(page.getByRole("table", { name: "Customers" }).getByRole("row", { name: /Asha Traders 29ABCDE1234F1ZW Karnataka/ })).toBeVisible();

  await page.getByRole("navigation", { name: "Sales" }).getByRole("link", { name: "Invoices" }).click();
  await page.getByRole("link", { name: "New invoice" }).click();
  await line(page).customer("Mehta & Sons");
  await page.getByLabel("Date", { exact: true }).fill("2026-11-20");
  await line(page).fill({ Description: "Consulting", "HSN or SAC": "998311", Quantity: "10", Unit: "hours", Price: "2500", GST: "18%" });
  const totals = page.getByLabel("Totals");
  await expect(totals).toContainText(/CGST\s*₹2,250/);
  await expect(totals).toContainText(/SGST\s*₹2,250/);
  await expect(totals).toContainText(/Total\s*₹29,500/);
  await shot(page, "invoice-new");
  await page.getByRole("button", { name: "Post" }).click();
  await expect(page.getByText("INV/26-27/0001", { exact: true })).toBeVisible();
  const pdf = await page.request.get(host(SUB, `${new URL(page.url()).pathname}/pdf`));
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await shot(page, "invoice");

  // A credit note for an hour not worked.
  await page.getByRole("link", { name: "Credit note" }).click();
  await page.getByLabel("Date", { exact: true }).fill("2026-11-22");
  await line(page).fill({ Description: "Hour not worked", "HSN or SAC": "998311", Price: "2500", GST: "18%" });
  await page.getByRole("button", { name: "Post" }).click();
  await expect(page.getByText("CN/26-27/0001", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Against INV/26-27/0001" }).click();
  await expect(page.getByText(/₹26,550 open/)).toBeVisible();

  // Paid ₹23,895 into the bank, the customer deducting ₹2,655 TDS: settled. Freewheel: "Record receipt" opens the
  // receipt in a side panel.
  await page.getByRole("link", { name: "Record receipt" }).click();
  const r = page.getByRole("dialog", { name: "Record receipt" });
  await r.getByLabel("Date").fill("2026-11-28");
  await r.getByLabel("Amount").fill("23895");
  await r.getByLabel("TDS deducted").fill("2655");
  await expect(r.getByLabel("Settle INV/26-27/0001")).toHaveValue(/^26,?550$/);
  await shot(page, "receipt");
  await r.getByRole("button", { name: "Record" }).click();
  await expect(page.getByRole("table", { name: "Receipts" }).getByRole("row", { name: /RCT\/26-27\/0001 Mehta & Sons/ })).toBeVisible();
  await page.getByRole("navigation", { name: "Sales" }).getByRole("link", { name: "Invoices" }).click();
  await expect(page.getByRole("table", { name: "Invoices" }).getByRole("row", { name: /INV\/26-27\/0001 Invoice Mehta & Sons ₹29,500 Paid/ })).toBeVisible();

  // Asha Traders is in Karnataka: IGST.
  await page.getByRole("link", { name: "New invoice" }).click();
  await line(page).customer("Asha Traders");
  await line(page).fill({ Price: "10000", GST: "18%" });
  await expect(page.getByLabel("Totals")).toContainText(/IGST\s*₹1,800/);
  await expect(page.getByText("IGST: supplied in Karnataka")).toBeVisible();
});

// Purchases (A4): a lawyer's bill with input tax and TDS at 10%, and a payment of what's left.
test("Wade enters a lawyer's bill with TDS deducted and pays it", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/accounts/purchases/parties"));
  // Freewheel: Add supplier is a link to the side panel; the state and the TDS section are selects.
  await page.getByRole("link", { name: "Add supplier" }).click();
  const d = page.getByRole("dialog", { name: "Add supplier" });
  await d.getByLabel("Name", { exact: true }).fill("Rao Associates");
  await d.getByRole("combobox", { name: "State", exact: true }).selectOption({ label: "Maharashtra" });
  await d.getByLabel("PAN", { exact: true }).fill("AAAFR1234K");
  await d.getByRole("combobox", { name: "TDS section", exact: true }).selectOption({ label: "Professional fees (10%)" });
  await d.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("table", { name: "Suppliers" }).getByRole("row", { name: /Rao Associates/ })).toBeVisible();

  await page.getByRole("navigation", { name: "Purchases" }).getByRole("link", { name: "Bills" }).click();
  await page.getByRole("link", { name: "New bill" }).click();
  await line(page).supplier("Rao Associates");
  await page.getByLabel("Date", { exact: true }).fill("2026-11-10");
  await page.getByLabel("Supplier's number").fill("RA/101");
  await line(page).fill({ Description: "Legal advice", "HSN or SAC": "998211", Price: "50000", GST: "18%" });
  await page.getByRole("combobox", { name: "Account", exact: true }).first().selectOption({ label: "5310 · Professional fees" });
  const totals = page.getByLabel("Totals");
  await expect(totals).toContainText(/Total\s*₹59,000/);
  await expect(totals).toContainText(/TDS\s*-₹5,000/);
  await expect(totals).toContainText(/Payable\s*₹54,000/);
  await shot(page, "bill-new");
  await page.getByRole("button", { name: "Post" }).click();
  await expect(page.getByText("BILL/26-27/0001", { exact: true })).toBeVisible();
  await expect(page.getByText(/₹54,000 open/)).toBeVisible();

  // Freewheel: "Record payment" opens the payment in a side panel.
  await page.getByRole("link", { name: "Record payment" }).click();
  const p = page.getByRole("dialog", { name: "Record payment" });
  await p.getByLabel("Date").fill("2026-11-25");
  await p.getByLabel("Amount").fill("54000");
  await expect(p.getByLabel("Settle BILL/26-27/0001")).toHaveValue(/^54,?000$/);
  await p.getByRole("button", { name: "Record" }).click();
  await expect(page.getByRole("table", { name: "Payments" }).getByRole("row", { name: /PAY\/26-27\/0001 Rao Associates/ })).toBeVisible();
  await page.getByRole("navigation", { name: "Purchases" }).getByRole("link", { name: "Bills" }).click();
  // Freewheel: the supplier's number sits under the bill's number, so the row reads them without a space.
  await expect(page.getByRole("table", { name: "Bills" }).getByRole("row", { name: /BILL\/26-27\/0001 ?RA\/101 Bill Rao Associates ₹59,000 Settled/ })).toBeVisible();
  await shot(page, "bills");
});

// Statements (A5), from what the tests above posted in November.
test("Wade reads the statements and November's GST figures, and downloads them", async ({ page }) => {
  await signIn(page, SUB, "wade@fernwood.dev");
  await page.goto(host(SUB, "/accounts/statements/profit-and-loss?from=2026-11-01&to=2026-11-30"));
  const pl = page.getByRole("table", { name: "Statement of profit and loss" });
  // ₹25,000 invoiced less a ₹2,500 credit note; the lawyer's ₹50,000.
  await expect(pl.getByRole("row", { name: /^Total income ₹22,500$/ })).toBeVisible();
  await expect(pl.getByRole("row", { name: /^Loss for the period -₹27,500$/ })).toBeVisible();
  await shot(page, "profit-and-loss");

  await page.getByRole("link", { name: "Balance sheet" }).click();
  await expect(page.getByRole("table", { name: "Assets" })).toBeVisible();
  const total = async (name: string) => (await page.getByRole("table", { name }).getByRole("row").last().innerText()).replace(/\s+/g, " ");
  expect((await total("Assets")).split(" ").pop()).toBe((await total("Equity and liabilities")).split(" ").pop());

  await page.getByRole("link", { name: "GST returns" }).click();
  // The span carries over from the page before: November.
  // Freewheel: the tax statement's address is the same in every country's pack (tax, not gst).
  await expect(page).toHaveURL(/\/accounts\/statements\/tax\?from=2026-11-01&to=2026-11-30/);
  await expect(page.getByRole("table", { name: "GSTR-3B" }).getByRole("row", { name: /3\.1\(a\) Outward taxable supplies ₹22,500/ })).toBeVisible();
  // Freewheel: "HSN or SAC" in plain words, as the invoice's column reads.
  await expect(page.getByRole("table", { name: "GSTR-1 · HSN or SAC summary" }).getByRole("row", { name: /998311 18%/ })).toBeVisible();
  await shot(page, "gst");
  const csv = await page.request.get(host(SUB, "/accounts/statements/tax/csv?from=2026-11-01&to=2026-11-30"));
  expect(await csv.text()).toContain("3.1(a) Outward taxable supplies,22500.00");

  await page.getByRole("link", { name: "TDS" }).click();
  await expect(page.getByRole("table", { name: "TDS deducted" }).getByRole("row", { name: /Professional fees \(10%\) Rao Associates AAAFR1234K ₹50,000 ₹5,000/ })).toBeVisible();

  // Last year had nothing in it to close.
  // Freewheel: closing the year is on Statements, under the span (Bike 1 had it on Months).
  await tab(page, "Statements").click();
  await page.getByRole("button", { name: "Close the year 25-26" }).click();
  await expect(page.getByText("Nothing was posted to income or expenses in 25-26.")).toBeVisible();
});
