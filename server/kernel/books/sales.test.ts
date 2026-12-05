import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { bookDocuments, workspaces } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { setBooksRole } from "./access";
import { listAccounts, startBooks, type Account } from "./accounts";
import { getDocument, listDocuments, postDocument, postNewDocument, saveDocument, taxLines, type DocInput } from "./documents";
import { listParties, saveParty } from "./parties";
import { listPayments, recordPayment, reversePayment } from "./payments";
import { getJournal, trialBalance } from "./reads";
import { changeBookSettings } from "./setup";

// Sales (0.7, A3): customers, tax invoices with GST worked out by place of supply, credit notes, receipts that settle
// invoices. The figures are a month worked by hand, below.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let acc: Record<string, Account>;
let local: string; // Asha Traders, Karnataka, as the company
let away: string; // Mehta & Sons, Maharashtra

beforeAll(async () => {
  k = await kernelWorkspace();
  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.priya, "accountant"));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.rita, "viewer"));
  acc = Object.fromEntries((await k.as("ada", (tx, c) => listAccounts(tx, c))).map((a) => [a.taxRole ?? a.code, a]));
  local = (await k.as("priya", (tx, c) => saveParty(tx, c, "customer", { name: "Asha Traders", state: "29", address: "12 MG Road, Bengaluru" }))).id;
  away = (await k.as("priya", (tx, c) => saveParty(tx, c, "customer", { name: "Mehta & Sons", gstin: "27AAPFU0939F1ZV" }))).id;
});

const consulting = { description: "Consulting", hsn: "998311", quantity: "10", unit: "hours", rate: 2500_00, gstRate: 1800 };
const travel = { description: "Travel", hsn: "996411", quantity: 1, rate: 1234_56, gstRate: 500 };
const invoice = (partyId: string, lines: DocInput["lines"], date = "2026-06-10"): DocInput => ({ kind: "invoice", partyId, date, lines });

describe("GST on a tax invoice", () => {
  it("is CGST and SGST in the company's state, IGST outside it, rounded per line and to the rupee in total", () => {
    const same = taxLines([consulting, travel], true);
    expect(same.lines).toEqual([
      { taxable: 25000_00, cgst: 2250_00, sgst: 2250_00, igst: 0 },
      { taxable: 1234_56, cgst: 30_86, sgst: 30_86, igst: 0 },
    ]);
    expect(same).toMatchObject({ taxable: 26234_56, cgst: 2280_86, sgst: 2280_86, igst: 0, roundOff: -28, total: 30796_00 });
    expect(taxLines([{ quantity: "1.5", rate: 2000_00, gstRate: 1800 }], false)).toMatchObject({ taxable: 3000_00, igst: 540_00, total: 3540_00 });
    // Same lines, same figures.
    expect(taxLines([consulting, travel], true)).toEqual(same);
  });

  it("takes the rates in force on its date", async () => {
    await expect(k.as("priya", (tx, c) => saveDocument(tx, c, invoice(local, [{ ...consulting, gstRate: 1200 }])))).rejects.toThrow("Line 1: GST is one of 0%, 0.1%, 0.25%, 3%, 5%, 18%, 40% on that date.");
    const old = await k.as("priya", (tx, c) => saveDocument(tx, c, invoice(local, [{ ...consulting, gstRate: 1200 }], "2025-08-01")));
    expect(old.id).toBeTruthy();
  });
});

describe("a customer", () => {
  it("takes its state and PAN from its GSTIN; a wrong GSTIN or a second of the same name is refused", async () => {
    const list = await k.as("rita", (tx, c) => listParties(tx, c, "customer"));
    expect(list.find((p) => p.id === away)).toMatchObject({ state: "27", pan: "AAPFU0939F" });
    await expect(k.as("priya", (tx, c) => saveParty(tx, c, "customer", { name: "Wrong", gstin: "27AAPFU0939F1ZW" }))).rejects.toThrow(/doesn't match/);
    await expect(k.as("priya", (tx, c) => saveParty(tx, c, "customer", { name: "asha traders" }))).rejects.toThrow("There's already a customer called asha traders.");
  });
});

describe("posting a tax invoice", () => {
  let inv: { id: string; number: string };

  it("needs the company's state and each line's HSN or SAC", async () => {
    const { id } = await k.as("priya", (tx, c) => saveDocument(tx, c, invoice(local, [consulting, travel])));
    await expect(k.as("priya", (tx, c) => postDocument(tx, c, id))).rejects.toThrow("Set the company's state in Accounts › Setup before posting.");
    await k.as("ada", (tx, c) => changeBookSettings(tx, c, { state: "29" }));
    await expect(k.as("priya", (tx, c) => postNewDocument(tx, c, invoice(local, [{ ...travel, hsn: "" }])))).rejects.toThrow("Line 1: An HSN or SAC code is 4, 6 or 8 digits.");
    inv = await k.as("priya", (tx, c) => postDocument(tx, c, id));
    expect(inv.number).toBe("INV/26-27/0001");
  });

  it("posts what the customer owes, the income and the output tax, with the round off", async () => {
    const { document } = await k.as("rita", (tx, c) => getDocument(tx, c, inv.id));
    expect(document).toMatchObject({ status: "posted", cgst: 2280_86, sgst: 2280_86, igst: 0, roundOff: -28, total: 30796_00, open: 30796_00, placeOfSupply: "29" });
    const j = await k.as("rita", (tx, c) => getJournal(tx, c, document.journalId!));
    const by = (id: string) => j.lines.filter((l) => l.accountId === id).map((l) => [l.debit, l.credit]);
    expect(j.number).toBe("INV/26-27/0001");
    expect(by(acc.receivable!.id)).toEqual([[30796_00, 0]]);
    expect(by(acc.sales!.id)).toEqual([[0, 26234_56]]);
    expect(by(acc.output_cgst!.id)).toEqual([[0, 2280_86]]);
    expect(by(acc.output_sgst!.id)).toEqual([[0, 2280_86]]);
    expect(by(acc.round_off!.id)).toEqual([[28, 0]]);
  });

  it("charges IGST to a customer in another state", async () => {
    const r = await k.as("priya", (tx, c) => postNewDocument(tx, c, invoice(away, [{ description: "Audit", hsn: "998221", quantity: 1, rate: 10000_00, gstRate: 1800 }])));
    expect(r.number).toBe("INV/26-27/0002");
    const { document } = await k.as("priya", (tx, c) => getDocument(tx, c, r.id));
    expect(document).toMatchObject({ placeOfSupply: "27", cgst: 0, sgst: 0, igst: 1800_00, total: 11800_00 });
  });

  it("never changes once posted, by the kernel or the database", async () => {
    await expect(k.as("priya", (tx, c) => saveDocument(tx, c, { ...invoice(local, [consulting]), id: inv.id }))).rejects.toThrow("A posted invoice never changes. Correct it with a note against it.");
    const denied = await k.as("ada", (tx) => tx.update(bookDocuments).set({ memo: "changed" }).where(eq(bookDocuments.id, inv.id))).then(() => "allowed", (e: Error & { cause?: Error }) => e.cause?.message ?? e.message);
    expect(denied).toMatch(/permission denied/);
  });

  it("is corrected by a credit note, up to what's open on it", async () => {
    const hour = { description: "Hour not worked", hsn: "998311", quantity: 1, rate: 2500_00, gstRate: 1800 };
    await expect(k.as("priya", (tx, c) => postNewDocument(tx, c, { kind: "credit_note", partyId: away, date: "2026-06-20", againstId: inv.id, lines: [hour] }))).rejects.toThrow(/against a posted invoice of the same customer/);
    await expect(k.as("priya", (tx, c) => postNewDocument(tx, c, { kind: "credit_note", partyId: local, date: "2026-06-20", againstId: inv.id, lines: [{ ...hour, quantity: 20 }] }))).rejects.toThrow("INV/26-27/0001 has ₹30,796 open, less than this credit note's ₹59,000.");
    const cn = await k.as("priya", (tx, c) => postNewDocument(tx, c, { kind: "credit_note", partyId: local, date: "2026-06-20", againstId: inv.id, lines: [hour] }));
    expect(cn.number).toBe("CN/26-27/0001");
    expect((await k.as("priya", (tx, c) => getDocument(tx, c, inv.id))).document.open).toBe(27846_00);
  });

  it("is settled by receipts, never beyond what's open, and opens again when one is reversed", async () => {
    const receipt = (settle: number) => ({ kind: "receipt" as const, partyId: local, date: "2026-07-02", accountId: acc.bank!.id, amount: 25000_00, tds: 2500_00, allocations: [{ documentId: inv.id, amount: settle }] });
    await expect(k.as("priya", (tx, c) => recordPayment(tx, c, receipt(27846_01)))).rejects.toThrow("That settles ₹27,846.01, more than the ₹27,500 it brings.");
    await expect(k.as("priya", (tx, c) => recordPayment(tx, c, { ...receipt(27846_01), amount: 30000_00 }))).rejects.toThrow("INV/26-27/0001 has ₹27,846 open, less than ₹27,846.01.");
    const r = await k.as("priya", (tx, c) => recordPayment(tx, c, receipt(27500_00)));
    expect(r.number).toBe("RCT/26-27/0001");
    expect((await k.as("priya", (tx, c) => getDocument(tx, c, inv.id))).document.open).toBe(346_00);
    const customers = await k.as("rita", (tx, c) => listParties(tx, c, "customer"));
    expect(customers.find((p) => p.id === local)!.owed).toBe(346_00);
    expect(customers.find((p) => p.id === away)!.owed).toBe(11800_00);

    await k.as("priya", (tx, c) => reversePayment(tx, c, r.id, "2026-07-03"));
    expect((await k.as("priya", (tx, c) => getDocument(tx, c, inv.id))).document.open).toBe(27846_00);
    expect((await k.as("priya", (tx, c) => listPayments(tx, c, "receipt")))[0]!.reversed).toBe(true);
    await expect(k.as("priya", (tx, c) => reversePayment(tx, c, r.id))).rejects.toThrow("RCT/26-27/0001 is already reversed.");
  });

  it("keeps the books balanced: what customers owe is the receivables account", async () => {
    const tb = await k.as("rita", (tx, c) => trialBalance(tx, c, { to: "2027-03-31" }));
    expect(tb.debit).toBe(tb.credit);
    expect(tb.rows.find((r) => r.id === acc.receivable!.id)!.debit).toBe(27846_00 + 11800_00);
    expect((await k.as("rita", (tx, c) => listDocuments(tx, c, ["invoice", "credit_note"]))).filter((d) => d.status === "posted")).toHaveLength(3);
  });
});

describe("who may", () => {
  it("lets a viewer read but not post, and anyone else see nothing", async () => {
    await expect(k.as("rita", (tx, c) => saveDocument(tx, c, invoice(local, [consulting])))).rejects.toThrow("You can read the books, but not post to them.");
    await expect(k.as("rita", (tx, c) => saveParty(tx, c, "customer", { name: "Rita's" }))).rejects.toThrow("You can read the books, but not post to them.");
    await expect(k.as("maya", (tx, c) => listDocuments(tx, c, ["invoice"]))).rejects.toThrow("You can't see the books.");
    await expect(k.as("maya", (tx, c) => listParties(tx, c, "customer"))).rejects.toThrow("You can't see the books.");
    await expect(k.as("maya", (tx, c) => listPayments(tx, c, "receipt"))).rejects.toThrow("You can't see the books.");
  });
});
