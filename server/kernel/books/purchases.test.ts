import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { workspaces } from "@/db/schema";
import { tdsOn, tdsSection } from "@/lib/tds";
import { kernelWorkspace } from "@/tests/kernel";
import { listAccounts, startBooks, type Account } from "./accounts";
import { getDocument, postNewDocument, saveDocument, type DocInput } from "./documents";
import { listParties, saveParty } from "./parties";
import { recordPayment } from "./payments";
import { getJournal, trialBalance } from "./reads";
import { changeBookSettings } from "./setup";

// Purchases (0.7, A4): suppliers, bills with input tax credit and TDS deducted by section, debit notes, payments.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let acc: Record<string, Account>;
let rao: string; // Rao Associates, lawyers in Karnataka, as the company
let far: string; // a supplier in Maharashtra

beforeAll(async () => {
  k = await kernelWorkspace();
  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => changeBookSettings(tx, c, { state: "29" }));
  acc = Object.fromEntries((await k.as("ada", (tx, c) => listAccounts(tx, c))).map((a) => [a.taxRole ?? a.code, a]));
  rao = (await k.as("ada", (tx, c) => saveParty(tx, c, "supplier", { name: "Rao Associates", state: "29", pan: "AAAFR1234K", tdsSection: "professional" }))).id;
  far = (await k.as("ada", (tx, c) => saveParty(tx, c, "supplier", { name: "Western Supplies", gstin: "27AAPFU0939F1ZV" }))).id;
});

const legal = { description: "Legal advice", hsn: "998211", quantity: 1, rate: 50000_00, gstRate: 1800, accountId: "" };
const bill = (over: Partial<DocInput> = {}): DocInput => ({ kind: "bill", partyId: rao, date: "2026-06-05", partyRef: "RA/101", tdsSection: "professional", lines: [{ ...legal, accountId: acc["5310"]!.id }], ...over });

describe("TDS by section", () => {
  it("is the section's rate on the taxable value, to the rupee", () => {
    expect(tdsOn(50000_00, tdsSection("professional"))).toBe(5000_00);
    expect(tdsOn(12345_67, tdsSection("contractor"))).toBe(247_00);
    expect(tdsOn(12345_67, null)).toBe(0);
  });
});

describe("a bill", () => {
  let id: string;

  it("posts the expense and input tax, what we owe less TDS, and the TDS payable", async () => {
    const r = await k.as("ada", (tx, c) => postNewDocument(tx, c, bill()));
    id = r.id;
    expect(r.number).toBe("BILL/26-27/0001");
    const { document } = await k.as("ada", (tx, c) => getDocument(tx, c, id));
    expect(document).toMatchObject({ cgst: 4500_00, sgst: 4500_00, total: 59000_00, tds: 5000_00, open: 54000_00, partyRef: "RA/101" });
    const j = await k.as("ada", (tx, c) => getJournal(tx, c, document.journalId!));
    const by = (a: string) => j.lines.filter((l) => l.accountId === a).map((l) => [l.debit, l.credit]);
    expect(by(acc["5310"]!.id)).toEqual([[50000_00, 0]]);
    expect(by(acc.input_cgst!.id)).toEqual([[4500_00, 0]]);
    expect(by(acc.input_sgst!.id)).toEqual([[4500_00, 0]]);
    expect(by(acc.payable!.id)).toEqual([[0, 54000_00]]);
    expect(by(acc.tds_payable!.id)).toEqual([[0, 5000_00]]);
  });

  it("needs the supplier's own number, once per supplier", async () => {
    await expect(k.as("ada", (tx, c) => postNewDocument(tx, c, bill({ partyRef: "" })))).rejects.toThrow("Put in the supplier's own number for this bill.");
    await expect(k.as("ada", (tx, c) => postNewDocument(tx, c, bill()))).rejects.toThrow("Rao Associates's bill RA/101 is already in the books, as BILL/26-27/0001.");
  });

  it("takes TDS as set by the person posting, and none on a sale", async () => {
    const r = await k.as("ada", (tx, c) => postNewDocument(tx, c, bill({ partyRef: "RA/102", tds: 0 })));
    expect((await k.as("ada", (tx, c) => getDocument(tx, c, r.id))).document.tds).toBe(0);
    await expect(k.as("ada", (tx, c) => saveDocument(tx, c, bill({ partyRef: "RA/103", tds: 60000_00 })))).rejects.toThrow("TDS can't be more than the taxable value.");
    await expect(k.as("ada", (tx, c) => saveDocument(tx, c, bill({ partyRef: "RA/103", tdsSection: "made_up" })))).rejects.toThrow("Pick a TDS section.");
    const customer = (await k.as("ada", (tx, c) => saveParty(tx, c, "customer", { name: "Asha Traders", state: "29" }))).id;
    await expect(k.as("ada", (tx, c) => saveDocument(tx, c, { kind: "invoice", partyId: customer, date: "2026-06-05", tdsSection: "professional", lines: [legal] }))).rejects.toThrow("TDS is deducted on bills, not on sales.");
  });

  it("is corrected by a debit note, TDS and all, and settled by a payment", async () => {
    const dn = await k.as("ada", (tx, c) => postNewDocument(tx, c, { kind: "debit_note", partyId: rao, date: "2026-06-12", againstId: id, tdsSection: "professional", lines: [{ ...legal, description: "Overcharged", rate: 5000_00, accountId: acc["5310"]!.id }] }));
    expect(dn.number).toBe("DN/26-27/0001");
    expect((await k.as("ada", (tx, c) => getDocument(tx, c, id))).document.open).toBe(48600_00);
    await recordPaymentFor(48600_00);
    expect((await k.as("ada", (tx, c) => getDocument(tx, c, id))).document.open).toBe(0);
    const suppliers = await k.as("ada", (tx, c) => listParties(tx, c, "supplier"));
    // RA/102 (₹59,000, no TDS) is still owed.
    expect(suppliers.find((p) => p.id === rao)!.owed).toBe(59000_00);
  });

  it("claims IGST from a supplier in another state, and keeps the books balanced", async () => {
    const r = await k.as("ada", (tx, c) => postNewDocument(tx, c, { kind: "bill", partyId: far, date: "2026-06-20", partyRef: "WS-9", lines: [{ description: "Paper", hsn: "4802", quantity: 10, unit: "reams", rate: 300_00, gstRate: 1800 }] }));
    const { document } = await k.as("ada", (tx, c) => getDocument(tx, c, r.id));
    expect(document).toMatchObject({ igst: 540_00, total: 3540_00, tds: 0 });
    const tb = await k.as("ada", (tx, c) => trialBalance(tx, c, { to: "2027-03-31" }));
    expect(tb.debit).toBe(tb.credit);
    expect(tb.rows.find((x) => x.id === acc.tds_payable!.id)!.credit).toBe(4500_00);
    expect(tb.rows.find((x) => x.id === acc.input_igst!.id)!.debit).toBe(540_00);
  });

  async function recordPaymentFor(amount: number) {
    const r = await k.as("ada", (tx, c) => recordPayment(tx, c, { kind: "payment", partyId: rao, date: "2026-06-30", accountId: acc.bank!.id, amount, allocations: [{ documentId: id, amount }] }));
    expect(r.number).toBe("PAY/26-27/0001");
  }
});
