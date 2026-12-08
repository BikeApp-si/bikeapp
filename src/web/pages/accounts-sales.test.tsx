import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { dayIn } from "../../lib/format.ts";
import { pdfText } from "../../lib/pdf.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// Sales, Purchases, payments, parties and Setup through the service (F15), on India's pack: only admins and the books'
// people see them; a viewer reads; an accountant writes and posts; a posted document downloads as its PDF.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
const host = () => `${address}.${ROOT}`;
const ID = { priya: "00000000-0000-4000-8000-0000000000b2", rita: "00000000-0000-4000-8000-0000000000b3", omar: "00000000-0000-4000-8000-0000000000b4" };
let ada: Browser;
let priya: Browser;
let rita: Browser;
let omar: Browser;
let today = "";
let bank = "";
let customer = "";
let invoice = "";

const redirectOf = (r: { res: Response }) => r.res.headers.get("hx-redirect");
const lines = (rows: [string, string, string, string, string][], extra: Record<string, string>) => {
  const p = new URLSearchParams(extra);
  for (const [description, itemCode, quantity, price, taxRate] of rows) {
    for (const [k, v] of Object.entries({ description, itemCode, quantity, unit: "", price, taxRate, lineAccount: "" })) p.append(k, v);
  }
  return p;
};

beforeAll(async () => {
  await resetAuth(sql, "tsal");
  const co = await freshCompany(sql, "tsal", "ada@books.dev");
  address = co.address;
  today = dayIn(new Date(), "America/Chicago");
  const s = `"${schemaFor(address)}"`;
  await sql.unsafe(`update ${s}.company set country = 'IN', currency = 'INR', number_grouping = 'indian', fiscal_year_start = 4`);
  await sql.unsafe(`insert into ${s}.people (id, name, email, books_role) values ($1, 'Priya Shah', 'priya@books.dev', 'accountant'), ($2, 'Rita Gomez', 'rita@books.dev', 'viewer'), ($3, 'Omar Haddad', 'omar@books.dev', null)`, [ID.priya, ID.rita, ID.omar]);
  ada = new Browser(app, "10.45.0.1");
  priya = new Browser(app, "10.45.0.2");
  rita = new Browser(app, "10.45.0.3");
  omar = new Browser(app, "10.45.0.4");
  await ada.signIn(address, "ada@books.dev");
  await priya.signIn(address, "priya@books.dev");
  await rita.signIn(address, "rita@books.dev");
  await omar.signIn(address, "omar@books.dev");
  expect(redirectOf(await ada.part(address, "/accounts/start", {}))).toBe("/accounts");
  [{ id: bank }] = await sql.unsafe<{ id: string }[]>(`select id from ${s}.book_accounts where role = 'bank'`) as unknown as [{ id: string }];
});

const PAGES = ["/accounts/sales", "/accounts/sales/parties", "/accounts/sales/payments", "/accounts/purchases", "/accounts/purchases/parties", "/accounts/purchases/payments", "/accounts/setup"];

describe("who sees Sales and Purchases", () => {
  it("shows someone without a books role nothing", async () => {
    for (const path of PAGES) expect((await omar.go(host(), path)).status, path).toBe(404);
    expect((await omar.part(address, "/accounts/sales/payments/open?party=x")).status).toBe(404);
  });

  it("lets a viewer read, with no New, Add or Record and no changes in Setup", async () => {
    for (const path of PAGES) expect((await rita.go(host(), path)).status, path).toBe(200);
    expect((await rita.go(host(), "/accounts/sales?new=1")).html).not.toContain("New invoice");
    expect((await rita.go(host(), "/accounts/purchases?new=1")).html).not.toContain("New bill");
    expect((await rita.go(host(), "/accounts/sales/parties?new=1")).html).not.toContain("Add customer");
    expect((await rita.go(host(), "/accounts/sales/payments?new=1")).html).not.toContain("Record receipt");
    const setup = await rita.go(host(), "/accounts/setup");
    expect(setup.html).toContain("GSTIN");
    expect(setup.html).not.toContain("Who sees the books");
    expect(setup.html).not.toContain('name="taxNumber"');
    expect((await rita.part(address, "/accounts/sales/parties/save", { name: "Nobody" })).html).toBe("You can read the books, but not post to them.");
    expect((await rita.part(address, "/accounts/setup/change", { region: "29" })).html).toBe("Only admins can do that.");
  });

  it("shows the tabs, with the pack's words", async () => {
    const page = await priya.go(host(), "/accounts/sales?new=1");
    for (const word of ["Sales", "Purchases", "Setup", 'aria-label="New invoice"', "Place of supply", "HSN or SAC", "GST"]) expect(page.html).toContain(word);
  });
});

describe("Setup", () => {
  it("lets an admin set the state and give the books", async () => {
    expect((await ada.go(host(), "/accounts/setup")).html).toContain("Who sees the books");
    expect(redirectOf(await ada.part(address, "/accounts/setup/change", { region: "29" }))).toBe("/accounts/setup");
    expect((await ada.part(address, "/accounts/setup/change", { taxNumber: "27AAPFU0939F1ZV" })).html).toContain("Karnataka");
    expect(redirectOf(await ada.part(address, `/accounts/setup/role?person=${ID.omar}`, { role: "viewer" }))).toBe("/accounts/setup");
    expect((await omar.go(host(), "/accounts/sales")).status).toBe(200);
    expect(redirectOf(await ada.part(address, `/accounts/setup/role?person=${ID.omar}`, { role: "none" }))).toBe("/accounts/setup");
    expect((await omar.go(host(), "/accounts/sales")).status).toBe(404);
  });
});

describe("an accountant sells", () => {
  it("adds a customer", async () => {
    expect(redirectOf(await priya.part(address, "/accounts/sales/parties/save", { name: "Asha Traders", region: "29", address: "12 MG Road, Bengaluru" }))).toBe("/accounts/sales/parties");
    [{ id: customer }] = (await sql.unsafe<{ id: string }[]>(`select id from "${schemaFor(address)}".book_parties where name = 'Asha Traders'`)) as unknown as [{ id: string }];
    const list = await rita.go(host(), "/accounts/sales/parties");
    expect(list.html).toContain("Asha Traders");
    expect(list.html).toContain("Karnataka");
    expect((await priya.go(host(), `/accounts/sales/parties?party=${customer}`)).html).toContain('aria-label="Asha Traders"');
  });

  it("works out the figures as you type", async () => {
    const part = await priya.part(address, "/accounts/sales/figures", lines([["Consulting", "998311", "10", "2,500", "1800"]], { kind: "invoice", party: customer, date: today }));
    expect(part.status).toBe(200);
    expect(part.html).toContain("CGST and SGST: supplied in Karnataka");
    expect(part.html).toContain("₹2,250");
    expect(part.html).toContain("₹29,500");
  });

  it("posts an invoice through the form, and shows it with its parts of the tax", async () => {
    const bad = await priya.part(address, "/accounts/sales/post", lines([["Consulting", "998311", "10", "2500", ""]], { kind: "invoice", party: customer, date: today }));
    expect(bad.status).toBe(400);
    expect(bad.html).toContain("Line 1: GST is one of");
    const done = await priya.part(address, "/accounts/sales/post", lines([["Consulting", "998311", "10", "2500", "1800"], ["", "", "1", "", ""]], { kind: "invoice", party: customer, date: today }));
    invoice = redirectOf(done)!;
    expect(invoice).toMatch(/^\/accounts\/sales\/[0-9a-f-]{36}$/);
    const page = await priya.go(host(), invoice);
    for (const word of ["INV/", "CGST", "SGST", "₹29,500", "Download PDF", "Record receipt", "Credit note", "Open"]) expect(page.html).toContain(word);
    const viewer = await rita.go(host(), invoice);
    expect(viewer.html).toContain("Download PDF");
    expect(viewer.html).not.toContain("Record receipt");
    expect((await rita.go(host(), "/accounts/sales")).html).toContain("INV/");
    expect((await priya.go(host(), invoice.replace("sales", "purchases"))).status).toBe(404);
  });

  it("downloads the posted invoice as a PDF, for the books' people only", async () => {
    const got = await rita.go(host(), `${invoice}/pdf`);
    expect(got.status).toBe(200);
    expect(got.res.headers.get("content-type")).toBe("application/pdf");
    expect(got.html.startsWith("%PDF")).toBe(true);
    const text = pdfText(new Uint8Array(Buffer.from(got.html, "latin1"))).join("\n");
    for (const word of ["Tax invoice", "Asha Traders", "Karnataka (29)", "HSN or SAC", "CGST", "SGST", "Authorised signatory"]) expect(text).toContain(word);
    expect((await omar.go(host(), `${invoice}/pdf`)).status).toBe(404);
  });

  it("refuses a PDF for a draft, and removes the draft", async () => {
    const saved = await priya.part(address, "/accounts/sales/save", lines([["Advice", "998311", "1", "100", "1800"]], { kind: "invoice", party: customer, date: today }));
    const draft = redirectOf(saved)!;
    const page = await priya.go(host(), draft);
    expect(page.html).toContain("Remove draft");
    expect(page.html).not.toContain("Download PDF");
    expect((await priya.go(host(), `${draft}?edit=1`)).html).toContain('aria-label="Change draft invoice"');
    const pdf = await priya.go(host(), `${draft}/pdf`);
    expect(pdf.status).toBe(400);
    expect(pdf.html).toBe("Only a posted document has a PDF.");
    expect(redirectOf(await priya.part(address, `/accounts/sales/delete?id=${draft.split("/").pop()}`, {}))).toBe("/accounts/sales");
    expect((await priya.go(host(), draft)).status).toBe(404);
  });

  it("records a receipt that settles the invoice, and reverses it", async () => {
    const id = invoice.split("/").pop()!;
    const open = await priya.part(address, `/accounts/sales/payments/open?party=${customer}`);
    expect(open.html).toContain('data-open="29500"');
    expect((await priya.go(host(), `/accounts/sales/payments?new=1&party=${customer}`)).html).toContain('aria-label="Record receipt"');
    const rec = await priya.part(address, "/accounts/sales/payments/record", { party: customer, date: today, account: bank, amount: "29,500", withheld: "", memo: "", doc: id, settle: "29500" });
    expect(redirectOf(rec)).toBe("/accounts/sales/payments");
    expect((await priya.go(host(), invoice)).html).toContain("Paid");
    const list = await priya.go(host(), "/accounts/sales/payments");
    expect(list.html).toContain("RCT/");
    const [{ id: pay }] = (await sql.unsafe<{ id: string }[]>(`select id from "${schemaFor(address)}".book_payments`)) as unknown as [{ id: string }];
    expect(redirectOf(await priya.part(address, `/accounts/sales/payments/reverse?id=${pay}`, {}))).toBe("/accounts/sales/payments");
    expect((await priya.go(host(), "/accounts/sales/payments")).html).toContain("Reversed");
    expect((await priya.go(host(), invoice)).html).toContain("Open");
  });
});

describe("an accountant buys", () => {
  it("posts a bill with TDS withheld", async () => {
    expect(redirectOf(await priya.part(address, "/accounts/purchases/parties/save", { name: "Lex Partners", region: "29", withholdingSection: "professional" }))).toBe("/accounts/purchases/parties");
    const [{ id: supplier }] = (await sql.unsafe<{ id: string }[]>(`select id from "${schemaFor(address)}".book_parties where name = 'Lex Partners'`)) as unknown as [{ id: string }];
    const form = await priya.go(host(), `/accounts/purchases?new=1&party=${supplier}`);
    expect(form.html).toContain("TDS section");
    const done = await priya.part(address, "/accounts/purchases/post", lines([["Legal advice", "998211", "1", "50000", "1800"]], { kind: "bill", party: supplier, date: today, partyRef: "LP-7", withholdingSection: "professional", withheld: "" }));
    const to = redirectOf(done)!;
    expect(to).toMatch(/^\/accounts\/purchases\/[0-9a-f-]{36}$/);
    const page = await priya.go(host(), to);
    for (const word of ["BILL/", "TDS", "₹5,000", "Payable", "Record payment"]) expect(page.html).toContain(word);
    expect((await priya.go(host(), "/accounts/purchases/parties")).html).toContain("₹54,000");
  });
});
