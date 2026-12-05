import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { workspaces } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { setBooksRole } from "./access";
import { listAccounts, startBooks, type Account } from "./accounts";
import { postNewDocument } from "./documents";
import { postNew } from "./journals";
import { saveParty } from "./parties";
import { balanceSheet, closeYear, gstr1, gstr3b, profitAndLoss, tdsSummary } from "./statements";
import { changeBookSettings } from "./setup";

// Statements and tax figures (0.7, A5), checked against April 2026 worked by hand (a company in Karnataka):
//   Apr 1   capital ₹1,00,000 into the bank
//   Apr 10  invoice, a registered customer in Karnataka: 10 h × ₹2,500 at 18%       CGST 2,250 SGST 2,250 = ₹29,500
//   Apr 15  invoice, an unregistered customer in Maharashtra: ₹10,000 at 18%        IGST 1,800           = ₹11,800
//   Apr 20  credit note on the first: 1 h                                            CGST 225 SGST 225     = ₹2,950
//   Apr 25  bill, lawyers in Karnataka: ₹50,000 at 18%, TDS 10%                      CGST 4,500 SGST 4,500 = ₹59,000, TDS 5,000
//   Apr 28  bill, the landlord: rent ₹20,000 at 18%, TDS 10%                         CGST 1,800 SGST 1,800 = ₹23,600, TDS 2,000
// Income 25,000 + 10,000 − 2,500 = 32,500; expenses 50,000 + 20,000 = 70,000; a loss of 37,500.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let acc: Record<string, Account>;
const APRIL = { from: "2026-04-01", to: "2026-04-30" };

beforeAll(async () => {
  k = await kernelWorkspace();
  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => changeBookSettings(tx, c, { state: "29" }));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.rita, "viewer"));
  acc = Object.fromEntries((await k.as("ada", (tx, c) => listAccounts(tx, c))).map((a) => [a.taxRole ?? a.code, a]));
  const party = (kind: "customer" | "supplier", input: Parameters<typeof saveParty>[3]) => k.as("ada", (tx, c) => saveParty(tx, c, kind, input)).then((r) => r.id);
  const asha = await party("customer", { name: "Asha Traders", gstin: "29ABCDE1234F1ZW" });
  const walkIn = await party("customer", { name: "Mumbai walk-in", state: "27" });
  const rao = await party("supplier", { name: "Rao Associates", state: "29", tdsSection: "professional" });
  const landlord = await party("supplier", { name: "Landlord", state: "29", tdsSection: "rent_building" });
  const post = (input: Parameters<typeof postNewDocument>[2]) => k.as("ada", (tx, c) => postNewDocument(tx, c, input));
  await k.as("ada", (tx, c) => postNew(tx, c, { date: "2026-04-01", memo: "Capital", lines: [{ accountId: acc.bank!.id, debit: 100000_00 }, { accountId: acc["3100"]!.id, credit: 100000_00 }] }));
  const inv = await post({ kind: "invoice", partyId: asha, date: "2026-04-10", lines: [{ description: "Consulting", hsn: "998311", quantity: 10, rate: 2500_00, gstRate: 1800 }] });
  await post({ kind: "invoice", partyId: walkIn, date: "2026-04-15", lines: [{ description: "Workshop", hsn: "998222", quantity: 1, rate: 10000_00, gstRate: 1800 }] });
  await post({ kind: "credit_note", partyId: asha, date: "2026-04-20", againstId: inv.id, lines: [{ description: "Hour not worked", hsn: "998311", quantity: 1, rate: 2500_00, gstRate: 1800 }] });
  await post({ kind: "bill", partyId: rao, date: "2026-04-25", partyRef: "RA/1", tdsSection: "professional", lines: [{ description: "Legal advice", hsn: "998211", quantity: 1, rate: 50000_00, gstRate: 1800, accountId: acc["5310"]!.id }] });
  await post({ kind: "bill", partyId: landlord, date: "2026-04-28", partyRef: "APR-26", tdsSection: "rent_building", lines: [{ description: "Office rent, April", hsn: "997212", quantity: 1, rate: 20000_00, gstRate: 1800, accountId: acc["5300"]!.id }] });
  // March 2026, the year before: office expenses of ₹1,000, for the year-end close.
  await k.as("ada", (tx, c) => postNew(tx, c, { date: "2026-03-15", memo: "Stationery", lines: [{ accountId: acc["5330"]!.id, debit: 1000_00 }, { accountId: acc.cash!.id, credit: 1000_00 }] }));
});

describe("the statement of profit and loss", () => {
  it("shows April's income and expenses under Schedule III's headings, and the loss", async () => {
    const pl = await k.as("rita", (tx, c) => profitAndLoss(tx, c, APRIL));
    expect(pl.income!.lines).toEqual([expect.objectContaining({ heading: "Revenue from operations", amount: 32500_00 })]);
    expect(pl.expenses!.lines.map((l) => [l.heading, l.amount])).toEqual([["Other expenses", 70000_00]]);
    expect(pl).toMatchObject({ totalIncome: 32500_00, totalExpenses: 70000_00, profit: -37500_00 });
  });
});

describe("the balance sheet", () => {
  it("balances, with the loss not yet carried to reserves shown under them", async () => {
    const bs = await k.as("rita", (tx, c) => balanceSheet(tx, c, "2026-04-30"));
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
    const r = await k.as("rita", (tx, c) => gstr3b(tx, c, APRIL));
    expect(r.outward).toEqual({ taxable: 32500_00, igst: 1800_00, cgst: 2025_00, sgst: 2025_00 });
    expect(r.itc).toEqual({ igst: 0, cgst: 6300_00, sgst: 6300_00 });
    expect(r.net).toEqual({ igst: 1800_00, cgst: -4275_00, sgst: -4275_00 });
  });

  it("gives GSTR-1's B2B invoices, B2C by place and rate, credit notes and the HSN summary", async () => {
    const r = await k.as("rita", (tx, c) => gstr1(tx, c, APRIL));
    expect(r.b2b).toEqual([expect.objectContaining({ gstin: "29ABCDE1234F1ZW", number: "INV/26-27/0001", value: 29500_00, placeOfSupply: "29", rate: 1800, taxable: 25000_00, cgst: 2250_00, sgst: 2250_00 })]);
    expect(r.b2c).toEqual([{ placeOfSupply: "27", rate: 1800, taxable: 10000_00, igst: 1800_00, cgst: 0, sgst: 0 }]);
    expect(r.notes).toEqual([expect.objectContaining({ number: "CN/26-27/0001", against: "INV/26-27/0001", taxable: 2500_00 })]);
    expect(r.hsn).toEqual([
      { hsn: "998222", rate: 1800, quantity: 1, taxable: 10000_00, igst: 1800_00, cgst: 0, sgst: 0 },
      { hsn: "998311", rate: 1800, quantity: 9, taxable: 22500_00, igst: 0, cgst: 2025_00, sgst: 2025_00 },
    ]);
  });
});

describe("TDS", () => {
  it("sums what was deducted by section and supplier", async () => {
    const r = await k.as("rita", (tx, c) => tdsSummary(tx, c, APRIL));
    expect(r.rows).toEqual([
      { section: "professional", party: "Rao Associates", pan: "", taxable: 50000_00, tds: 5000_00 },
      { section: "rent_building", party: "Landlord", pan: "", taxable: 20000_00, tds: 2000_00 },
    ]);
  });
});

describe("the year-end close", () => {
  it("carries a finished year's profit to reserves, once; a year not yet over can't be closed", async () => {
    await expect(k.as("rita", (tx, c) => closeYear(tx, c, 2025))).rejects.toThrow("Only admins can do that.");
    await expect(k.as("ada", (tx, c) => closeYear(tx, c, 2026))).rejects.toThrow("The year 26-27 hasn't ended yet.");
    const r = await k.as("ada", (tx, c) => closeYear(tx, c, 2025));
    expect(r).toMatchObject({ number: "YE/25-26/0001", profit: -1000_00 });
    await expect(k.as("ada", (tx, c) => closeYear(tx, c, 2025))).rejects.toThrow("The year 25-26 is already closed, by YE/25-26/0001.");
    // The year's P&L still reads; its balance sheet shows the loss in reserves, nothing left unclosed.
    expect((await k.as("ada", (tx, c) => profitAndLoss(tx, c, { from: "2025-04-01", to: "2026-03-31" }))).profit).toBe(-1000_00);
    const bs = await k.as("ada", (tx, c) => balanceSheet(tx, c, "2026-03-31"));
    const reserves = bs.equityAndLiabilities.flatMap((s) => s.lines).find((l) => l.heading === "Reserves and surplus")!;
    expect(reserves.accounts).toEqual([expect.objectContaining({ code: "3200", amount: -1000_00 })]);
    expect(bs.totalAssets).toBe(bs.totalEquityAndLiabilities);
  });

  it("is the same figures every time", async () => {
    const a = await k.as("rita", (tx, c) => gstr1(tx, c, APRIL));
    const b = await k.as("rita", (tx, c) => gstr1(tx, c, APRIL));
    expect(b).toEqual(a);
    await expect(k.as("maya", (tx, c) => profitAndLoss(tx, c, APRIL))).rejects.toThrow("You can't see the books.");
  });
});
