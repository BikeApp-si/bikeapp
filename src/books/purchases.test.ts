import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, type Tx, type Who } from "./access.ts";
import { listAccounts, startBooks, type Account } from "./accounts.ts";
import { getDocument, postNewDocument, saveDocument, type DocInput } from "./documents.ts";
import { listParties, saveParty } from "./parties.ts";
import { recordPayment } from "./payments.ts";
import { getJournal, trialBalance } from "./reads.ts";
import { changeBookSettings } from "./setup.ts";

// Purchases (Bike 1's server/kernel/books/purchases.test.ts): suppliers, bills with input tax credit and tax withheld
// by section, debit notes, payments.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-purchases";
const S = q(schemaFor(C));
const ID = { ada: "00000000-0000-4000-8000-000000000e01" };
const NOW = new Date("2026-10-20T06:00:00Z");
const as = <T,>(_: "ada", fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, { company: C, person: ID.ada, now: NOW }, fn);

let acc: Record<string, Account>;
let rao: string; // Rao Associates, lawyers in Karnataka, as the company
let far: string; // a supplier in Maharashtra

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: ID.ada, name: "Ada Admin", email: "ada@purchases.example", admin: true }]);
  await sql.unsafe(`update ${S}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian'`);
  await as("ada", (tx, w) => startBooks(tx, w, "india"));
  await as("ada", (tx, w) => changeBookSettings(tx, w, { region: "29" }));
  acc = Object.fromEntries((await as("ada", (tx, w) => listAccounts(tx, w))).map((a) => [a.role ?? a.code, a]));
  rao = (await as("ada", (tx, w) => saveParty(tx, w, "supplier", { name: "Rao Associates", region: "29", ownNumber: "AAAFR1234K", withholdingSection: "professional" }))).id;
  far = (await as("ada", (tx, w) => saveParty(tx, w, "supplier", { name: "Western Supplies", taxNumber: "27AAPFU0939F1ZV" }))).id;
});

const legal = { description: "Legal advice", itemCode: "998211", quantity: 1, price: 50000_00, taxRate: 1800, accountId: "" };
const bill = (over: Partial<DocInput> = {}): DocInput => ({ kind: "bill", partyId: rao, date: "2026-06-05", partyRef: "RA/101", withholdingSection: "professional", lines: [{ ...legal, accountId: acc["5310"]!.id }], ...over });

describe("a bill", () => {
  let id: string;

  it("posts the expense and input tax, what we owe less TDS, and the TDS payable", async () => {
    const r = await as("ada", (tx, w) => postNewDocument(tx, w, bill()));
    id = r.id;
    expect(r.number).toBe("BILL/26-27/0001");
    const { document } = await as("ada", (tx, w) => getDocument(tx, w, id));
    expect(document).toMatchObject({ parts: { CGST: 4500_00, SGST: 4500_00 }, total: 59000_00, withheld: 5000_00, open: 54000_00, partyRef: "RA/101" });
    const j = await as("ada", (tx, w) => getJournal(tx, w, document.journalId!));
    const by = (a: string) => j.lines.filter((l) => l.accountId === a).map((l) => [l.debit, l.credit]);
    expect(by(acc["5310"]!.id)).toEqual([[50000_00, 0]]);
    expect(by(acc.input_cgst!.id)).toEqual([[4500_00, 0]]);
    expect(by(acc.input_sgst!.id)).toEqual([[4500_00, 0]]);
    expect(by(acc.payable!.id)).toEqual([[0, 54000_00]]);
    expect(by(acc.tds_payable!.id)).toEqual([[0, 5000_00]]);
    expect(j.lines.find((l) => l.accountId === acc.tds_payable!.id)!.memo).toBe("TDS professional");
    expect(j.lines.find((l) => l.accountId === acc.input_cgst!.id)!.tags).toEqual(["purchase:cgst"]);
  });

  it("needs the supplier's own number, once per supplier", async () => {
    await expect(as("ada", (tx, w) => postNewDocument(tx, w, bill({ partyRef: "" })))).rejects.toThrow("Put in the supplier's own number for this bill.");
    await expect(as("ada", (tx, w) => postNewDocument(tx, w, bill()))).rejects.toThrow("Rao Associates's bill RA/101 is already in the books, as BILL/26-27/0001.");
  });

  it("takes TDS as set by the person posting, and none on a sale", async () => {
    const r = await as("ada", (tx, w) => postNewDocument(tx, w, bill({ partyRef: "RA/102", withheld: 0 })));
    expect((await as("ada", (tx, w) => getDocument(tx, w, r.id))).document.withheld).toBe(0);
    await expect(as("ada", (tx, w) => saveDocument(tx, w, bill({ partyRef: "RA/103", withheld: 60000_00 })))).rejects.toThrow("TDS can't be more than the taxable value.");
    await expect(as("ada", (tx, w) => saveDocument(tx, w, bill({ partyRef: "RA/103", withholdingSection: "made_up" })))).rejects.toThrow("Pick a TDS section.");
    const customer = (await as("ada", (tx, w) => saveParty(tx, w, "customer", { name: "Asha Traders", region: "29" }))).id;
    await expect(as("ada", (tx, w) => saveDocument(tx, w, { kind: "invoice", partyId: customer, date: "2026-06-05", withholdingSection: "professional", lines: [legal] }))).rejects.toThrow("TDS is deducted on bills, not on sales.");
  });

  it("is corrected by a debit note, TDS and all, and settled by a payment", async () => {
    const dn = await as("ada", (tx, w) =>
      postNewDocument(tx, w, { kind: "debit_note", partyId: rao, date: "2026-06-12", againstId: id, withholdingSection: "professional", lines: [{ ...legal, description: "Overcharged", price: 5000_00, accountId: acc["5310"]!.id }] }),
    );
    expect(dn.number).toBe("DN/26-27/0001");
    expect((await as("ada", (tx, w) => getDocument(tx, w, id))).document.open).toBe(48600_00);
    await recordPaymentFor(48600_00);
    expect((await as("ada", (tx, w) => getDocument(tx, w, id))).document.open).toBe(0);
    const suppliers = await as("ada", (tx, w) => listParties(tx, w, "supplier"));
    // RA/102 (₹59,000, no TDS) is still owed.
    expect(suppliers.find((p) => p.id === rao)!.owed).toBe(59000_00);
  });

  it("claims IGST from a supplier in another state, and keeps the books balanced", async () => {
    const r = await as("ada", (tx, w) => postNewDocument(tx, w, { kind: "bill", partyId: far, date: "2026-06-20", partyRef: "WS-9", lines: [{ description: "Paper", itemCode: "4802", quantity: 10, unit: "reams", price: 300_00, taxRate: 1800 }] }));
    const { document } = await as("ada", (tx, w) => getDocument(tx, w, r.id));
    expect(document).toMatchObject({ parts: { IGST: 540_00 }, total: 3540_00, withheld: 0 });
    const tb = await as("ada", (tx, w) => trialBalance(tx, w, { to: "2027-03-31" }));
    expect(tb.debit).toBe(tb.credit);
    expect(tb.rows.find((x) => x.id === acc.tds_payable!.id)!.credit).toBe(4500_00);
    expect(tb.rows.find((x) => x.id === acc.input_igst!.id)!.debit).toBe(540_00);
  });

  async function recordPaymentFor(amount: number) {
    const r = await as("ada", (tx, w) => recordPayment(tx, w, { kind: "payment", partyId: rao, date: "2026-06-30", accountId: acc.bank!.id, amount, allocations: [{ documentId: id, amount }] }));
    expect(r.number).toBe("PAY/26-27/0001");
    const [e] = await eventsOf(sql, C, { event: ["payment.recorded"] });
    expect(e!.details).toEqual({ kind: "payment", number: "PAY/26-27/0001", party: "Rao Associates", amount, withheld: 0, settles: [{ number: "BILL/26-27/0001", amount }] });
  }
});
