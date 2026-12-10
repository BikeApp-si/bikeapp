import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, setBooksRole, type Tx, type Who } from "./access.ts";
import { listAccounts, startBooks, type Account } from "./accounts.ts";
import { postNewDocument, type DocInput } from "./documents.ts";
import { postNew } from "./journals.ts";
import { saveParty, type PartyInput } from "./parties.ts";
import { changeBookSettings } from "./setup.ts";
import { statementTables, toCsv } from "./statement-tables.ts";
import { balanceSheet, closedYears, closeYear, profitAndLoss, salesDetail, taxReturn, withholdingSummary } from "./statements.ts";

// Statements and tax figures (Bike 1's server/kernel/books/statements.test.ts, 0.7 A5), checked against April 2026
// worked by hand (a company in Karnataka):
//   Apr 1   capital ₹1,00,000 into the bank
//   Apr 10  invoice, a registered customer in Karnataka: 10 h × ₹2,500 at 18%       CGST 2,250 SGST 2,250 = ₹29,500
//   Apr 15  invoice, an unregistered customer in Maharashtra: ₹10,000 at 18%        IGST 1,800           = ₹11,800
//   Apr 20  credit note on the first: 1 h                                            CGST 225 SGST 225     = ₹2,950
//   Apr 25  bill, lawyers in Karnataka: ₹50,000 at 18%, TDS 10%                      CGST 4,500 SGST 4,500 = ₹59,000, TDS 5,000
//   Apr 28  bill, the landlord: rent ₹20,000 at 18%, TDS 10%                         CGST 1,800 SGST 1,800 = ₹23,600, TDS 2,000
// Income 25,000 + 10,000 − 2,500 = 32,500; expenses 50,000 + 20,000 = 70,000; a loss of 37,500.
// Bike 1's GSTR-3B and GSTR-1 are taxReturn and salesDetail here, read from the India pack; its gstin, hsn,
// placeOfSupply, pan and tds are taxNumber, itemCode, place, ownNumber and withheld.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-statements";
const S = q(schemaFor(C));
const ID = {
  ada: "00000000-0000-4000-8000-000000000f01",
  maya: "00000000-0000-4000-8000-000000000f03",
  rita: "00000000-0000-4000-8000-000000000f05",
};
const NOW = new Date("2026-10-20T06:00:00Z");
const as = <T,>(n: keyof typeof ID, fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, { company: C, person: ID[n], now: NOW }, fn);

let acc: Record<string, Account>;
const APRIL = { from: "2026-04-01", to: "2026-04-30" };

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@statements.example", admin: true },
    { id: ID.maya, name: "Maya Chen", email: "maya@statements.example" },
    { id: ID.rita, name: "Rita Gomez", email: "rita@statements.example" },
  ]);
  await sql.unsafe(`update ${S}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian', country = 'IN'`);
  await as("ada", (tx, w) => startBooks(tx, w, "india"));
  await as("ada", (tx, w) => changeBookSettings(tx, w, { region: "29" }));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.rita, "viewer"));
  acc = Object.fromEntries((await as("ada", (tx, w) => listAccounts(tx, w))).map((a) => [a.role ?? a.code, a]));
  const party = (kind: "customer" | "supplier", input: PartyInput) => as("ada", (tx, w) => saveParty(tx, w, kind, input)).then((r) => r.id);
  const asha = await party("customer", { name: "Asha Traders", taxNumber: "29ABCDE1234F1ZW" });
  const walkIn = await party("customer", { name: "Mumbai walk-in", region: "27" });
  const rao = await party("supplier", { name: "Rao Associates", region: "29", withholdingSection: "professional" });
  const landlord = await party("supplier", { name: "Landlord", region: "29", withholdingSection: "rent_building" });
  const post = (input: DocInput) => as("ada", (tx, w) => postNewDocument(tx, w, input));
  await as("ada", (tx, w) => postNew(tx, w, { date: "2026-04-01", memo: "Capital", lines: [{ accountId: acc.bank!.id, debit: 100000_00 }, { accountId: acc["3100"]!.id, credit: 100000_00 }] }));
  const inv = await post({ kind: "invoice", partyId: asha, date: "2026-04-10", lines: [{ description: "Consulting", itemCode: "998311", quantity: 10, price: 2500_00, taxRate: 1800 }] });
  await post({ kind: "invoice", partyId: walkIn, date: "2026-04-15", lines: [{ description: "Workshop", itemCode: "998222", quantity: 1, price: 10000_00, taxRate: 1800 }] });
  await post({ kind: "credit_note", partyId: asha, date: "2026-04-20", againstId: inv.id, lines: [{ description: "Hour not worked", itemCode: "998311", quantity: 1, price: 2500_00, taxRate: 1800 }] });
  await post({ kind: "bill", partyId: rao, date: "2026-04-25", partyRef: "RA/1", withholdingSection: "professional", lines: [{ description: "Legal advice", itemCode: "998211", quantity: 1, price: 50000_00, taxRate: 1800, accountId: acc["5310"]!.id }] });
  await post({ kind: "bill", partyId: landlord, date: "2026-04-28", partyRef: "APR-26", withholdingSection: "rent_building", lines: [{ description: "Office rent, April", itemCode: "997212", quantity: 1, price: 20000_00, taxRate: 1800, accountId: acc["5300"]!.id }] });
  // March 2026, the year before: office expenses of ₹1,000, for the year-end close.
  await as("ada", (tx, w) => postNew(tx, w, { date: "2026-03-15", memo: "Stationery", lines: [{ accountId: acc["5330"]!.id, debit: 1000_00 }, { accountId: acc.cash!.id, credit: 1000_00 }] }));
});

describe("the statement of profit and loss", () => {
  it("shows April's income and expenses under Schedule III's headings, and the loss", async () => {
    const pl = await as("rita", (tx, w) => profitAndLoss(tx, w, APRIL));
    expect(pl.income!.lines).toEqual([expect.objectContaining({ heading: "Revenue from operations", amount: 32500_00 })]);
    expect(pl.expenses!.lines.map((l) => [l.heading, l.amount])).toEqual([["Other expenses", 70000_00]]);
    expect(pl).toMatchObject({ totalIncome: 32500_00, totalExpenses: 70000_00, profit: -37500_00 });
  });
});

describe("the balance sheet", () => {
  it("balances, with the loss not yet carried to reserves shown under them", async () => {
    const bs = await as("rita", (tx, w) => balanceSheet(tx, w, "2026-04-30"));
    const line = (sections: typeof bs.assets, heading: string) => sections.flatMap((s) => s.lines).find((l) => l.heading === heading)?.amount;
    expect(line(bs.assets, "Cash and cash equivalents")).toBe(100000_00 - 1000_00);
    expect(line(bs.assets, "Trade receivables")).toBe(38350_00);
    expect(line(bs.assets, "Other current assets")).toBe(12600_00);
    expect(line(bs.equityAndLiabilities, "Share capital")).toBe(100000_00);
    expect(line(bs.equityAndLiabilities, "Reserves and surplus")).toBe(-38500_00);
    expect(line(bs.equityAndLiabilities, "Trade payables")).toBe(75600_00);
    expect(line(bs.equityAndLiabilities, "Other current liabilities")).toBe(2025_00 + 2025_00 + 1800_00 + 7000_00);
    expect(bs.equityAndLiabilities.map((s) => s.title)).toEqual(["Shareholders' funds", "Current liabilities"]);
    expect(bs.totalAssets).toBe(149950_00);
    expect(bs.totalEquityAndLiabilities).toBe(bs.totalAssets);
  });
});

describe("GST figures", () => {
  it("gives GSTR-3B's outward tax, input tax credit and what's left", async () => {
    const r = await as("rita", (tx, w) => taxReturn(tx, w, APRIL));
    expect(r.outward).toEqual({ taxable: 32500_00, igst: 1800_00, cgst: 2025_00, sgst: 2025_00 });
    expect(r.itc).toEqual({ igst: 0, cgst: 6300_00, sgst: 6300_00 });
    expect(r.net).toEqual({ igst: 1800_00, cgst: -4275_00, sgst: -4275_00 });
    // The pack's return boxes, from the tagged lines.
    expect(r.name).toBe("GSTR-3B");
    expect(Object.fromEntries(r.boxes.map((b) => [b.id, b.amount]))).toEqual({ "3.1a_cgst": 2025_00, "3.1a_sgst": 2025_00, "3.1a_igst": 1800_00, "4a5_cgst": 6300_00, "4a5_sgst": 6300_00, "4a5_igst": 0 });
  });

  it("gives the tax payable once input tax credit is set off: April's IGST is paid from CGST credit, nothing is left to pay", async () => {
    const r = await as("rita", (tx, w) => taxReturn(tx, w, APRIL));
    expect(r.paid!.used.cgst).toEqual({ cgst: 2025_00, igst: 1800_00 });
    expect(r.paid!.cash).toEqual({ igst: 0, cgst: 0, sgst: 0 });
    expect(r.paid!.carried).toEqual({ igst: 0, cgst: 2475_00, sgst: 4275_00 });
  });

  it("gives GSTR-1's B2B invoices, B2C by place and rate, credit notes and the HSN summary", async () => {
    const r = await as("rita", (tx, w) => salesDetail(tx, w, APRIL));
    expect(r.b2b).toEqual([expect.objectContaining({ taxNumber: "29ABCDE1234F1ZW", number: "INV/26-27/0001", value: 29500_00, place: "29", rate: 1800, taxable: 25000_00, cgst: 2250_00, sgst: 2250_00 })]);
    expect(r.b2c).toEqual([{ place: "27", rate: 1800, taxable: 10000_00, igst: 1800_00, cgst: 0, sgst: 0 }]);
    expect(r.notes).toEqual([expect.objectContaining({ number: "CN/26-27/0001", against: "INV/26-27/0001", taxable: 2500_00 })]);
    expect(r.items).toEqual([
      { itemCode: "998222", rate: 1800, quantity: 1, taxable: 10000_00, igst: 1800_00, cgst: 0, sgst: 0 },
      { itemCode: "998311", rate: 1800, quantity: 9, taxable: 22500_00, igst: 0, cgst: 2025_00, sgst: 2025_00 },
    ]);
  });
});

describe("TDS", () => {
  it("sums what was deducted by section and supplier", async () => {
    const r = await as("rita", (tx, w) => withholdingSummary(tx, w, APRIL));
    expect(r.rows).toEqual([
      { section: "professional", party: "Rao Associates", ownNumber: "", taxable: 50000_00, withheld: 5000_00 },
      { section: "rent_building", party: "Landlord", ownNumber: "", taxable: 20000_00, withheld: 2000_00 },
    ]);
  });
});

describe("the year-end close", () => {
  it("carries a finished year's profit to reserves, once; a year not yet over can't be closed", async () => {
    await expect(as("rita", (tx, w) => closeYear(tx, w, 2025))).rejects.toThrow("Only admins can do that.");
    await expect(as("ada", (tx, w) => closeYear(tx, w, 2026))).rejects.toThrow("The year 26-27 hasn't ended yet.");
    const r = await as("ada", (tx, w) => closeYear(tx, w, 2025));
    expect(r).toMatchObject({ number: "YE/25-26/0001", profit: -1000_00 });
    await expect(as("ada", (tx, w) => closeYear(tx, w, 2025))).rejects.toThrow("The year 25-26 is already closed, by YE/25-26/0001.");
    // The year's P&L still reads; its balance sheet shows the loss in reserves, nothing left unclosed.
    expect((await as("ada", (tx, w) => profitAndLoss(tx, w, { from: "2025-04-01", to: "2026-03-31" }))).profit).toBe(-1000_00);
    const bs = await as("ada", (tx, w) => balanceSheet(tx, w, "2026-03-31"));
    const reserves = bs.equityAndLiabilities.flatMap((s) => s.lines).find((l) => l.heading === "Reserves and surplus")!;
    expect(reserves.accounts).toEqual([expect.objectContaining({ code: "3200", amount: -1000_00 })]);
    expect(bs.totalAssets).toBe(bs.totalEquityAndLiabilities);
    // New here: the closed years read back, and the close is in the Audit log.
    expect(await as("rita", (tx, w) => closedYears(tx, w))).toEqual([2025]);
    const [e] = await eventsOf(sql, C, { event: ["year.closed"] });
    expect(e!.details).toEqual({ year: "25-26", profit: -1000_00, number: "YE/25-26/0001" });
  });

  it("is the same figures every time", async () => {
    const a = await as("rita", (tx, w) => salesDetail(tx, w, APRIL));
    const b = await as("rita", (tx, w) => salesDetail(tx, w, APRIL));
    expect(b).toEqual(a);
    await expect(as("maya", (tx, w) => profitAndLoss(tx, w, APRIL))).rejects.toThrow("You can't see the books.");
  });
});

// New here: the tables the page, and its CSV, draw.
describe("a statement's tables", () => {
  it("refuses a statement that isn't there or a span that isn't one, and writes CSV in rupees", async () => {
    await expect(as("rita", (tx, w) => statementTables(tx, w, "cash-flow", APRIL))).rejects.toThrow("There's no such statement.");
    await expect(as("rita", (tx, w) => statementTables(tx, w, "profit-and-loss", { from: "", to: "2026-04-30" }))).rejects.toThrow("Pick a span.");
    await expect(as("rita", (tx, w) => profitAndLoss(tx, w, { from: "2026-05-01", to: "2026-04-30" }))).rejects.toThrow("Pick a span: From on or before To.");
    await expect(as("rita", (tx, w) => balanceSheet(tx, w, "someday"))).rejects.toThrow("Pick a day.");
    await expect(as("ada", (tx, w) => closeYear(tx, w, Number.NaN))).rejects.toThrow("Pick a year.");
    const tds = await as("rita", (tx, w) => statementTables(tx, w, "withholding", APRIL));
    expect(toCsv(tds, "INR")).toBe(
      ["TDS deducted", "Section,Supplier,PAN,Taxable value,TDS", "Professional fees (10%),Rao Associates,,50000.00,5000.00", "\"Rent of land, building or furniture (10%)\",Landlord,,20000.00,2000.00", "Total,,,70000.00,7000.00"].join("\n"),
    );
    const gst = await as("rita", (tx, w) => statementTables(tx, w, "tax", APRIL));
    expect(gst.map((t) => t.title)).toEqual(["GSTR-3B", "GSTR-1 · B2B invoices", "GSTR-1 · B2C", "GSTR-1 · Credit notes to registered customers", "GSTR-1 · HSN or SAC summary"]);
    // The tax payable after set-off, under each tax less its own credit (Dec 10).
    expect(toCsv([gst[0]!], "INR").split("\n").slice(4)).toEqual([
      "\"Output tax less input tax credit, before set-off\",,-4275.00,-4275.00,1800.00",
      "CGST credit used,,2025.00,0.00,1800.00",
      "SGST credit used,,0.00,2025.00,0.00",
      "Tax payable after set-off,,0.00,0.00,0.00",
      "Input tax credit carried forward,,2475.00,4275.00,0.00",
    ]);
  });
});
