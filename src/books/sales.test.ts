import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, setBooksRole, type Tx, type Who } from "./access.ts";
import { listAccounts, startBooks, type Account } from "./accounts.ts";
import { getDocument, listDocuments, postDocument, postNewDocument, saveDocument, type DocInput } from "./documents.ts";
import { listParties, saveParty } from "./parties.ts";
import { listPayments, recordPayment, reversePayment } from "./payments.ts";
import { getJournal, trialBalance } from "./reads.ts";
import { changeBookSettings } from "./setup.ts";

// Sales (Bike 1's server/kernel/books/sales.test.ts): customers, tax invoices with the tax worked out by place of
// supply, credit notes, receipts that settle invoices. The figures are a month worked by hand, below. And, new here,
// invoices in another currency and the exchange gain or loss when they're paid.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-sales";
const S = q(schemaFor(C));
const ID = {
  ada: "00000000-0000-4000-8000-000000000d01",
  priya: "00000000-0000-4000-8000-000000000d02",
  maya: "00000000-0000-4000-8000-000000000d03",
  rita: "00000000-0000-4000-8000-000000000d05",
};
const NOW = new Date("2026-10-20T06:00:00Z");
const who = (n: keyof typeof ID): Who => ({ company: C, person: ID[n], now: NOW });
const as = <T,>(n: keyof typeof ID, fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, who(n), fn);

let acc: Record<string, Account>;
let local: string; // Asha Traders, Karnataka, as the company
let away: string; // Mehta & Sons, Maharashtra

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@sales.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@sales.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@sales.example" },
    { id: ID.rita, name: "Rita Gomez", email: "rita@sales.example" },
  ]);
  await sql.unsafe(`update ${S}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian', country = 'IN'`);
  await as("ada", (tx, w) => startBooks(tx, w, "india"));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.priya, "accountant"));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.rita, "viewer"));
  acc = Object.fromEntries((await as("ada", (tx, w) => listAccounts(tx, w))).map((a) => [a.role ?? a.code, a]));
  local = (await as("priya", (tx, w) => saveParty(tx, w, "customer", { name: "Asha Traders", region: "29", address: "12 MG Road, Bengaluru" }))).id;
  away = (await as("priya", (tx, w) => saveParty(tx, w, "customer", { name: "Mehta & Sons", taxNumber: "27AAPFU0939F1ZV" }))).id;
});

const byDatabase = (p: Promise<unknown>) =>
  expect(p.then(() => "allowed", (e: Error & { code?: string }) => `${e.code} ${e.message}`)).resolves.toMatch(/^42501 permission denied/);

const consulting = { description: "Consulting", itemCode: "998311", quantity: "10", unit: "hours", price: 2500_00, taxRate: 1800 };
const travel = { description: "Travel", itemCode: "996411", quantity: 1, price: 1234_56, taxRate: 500 };
const invoice = (partyId: string, lines: DocInput["lines"], date = "2026-06-10"): DocInput => ({ kind: "invoice", partyId, date, lines });

describe("GST on a tax invoice", () => {
  it("takes the rates in force on its date", async () => {
    await expect(as("priya", (tx, w) => saveDocument(tx, w, invoice(local, [{ ...consulting, taxRate: 1200 }])))).rejects.toThrow("Line 1: GST is one of 0%, 0.1%, 0.25%, 3%, 5%, 18%, 40% on that date.");
    const old = await as("priya", (tx, w) => saveDocument(tx, w, invoice(local, [{ ...consulting, taxRate: 1200 }], "2025-08-01")));
    expect(old.id).toBeTruthy();
  });
});

describe("a customer", () => {
  it("takes its state and PAN from its GSTIN; a wrong GSTIN or a second of the same name is refused", async () => {
    const list = await as("rita", (tx, w) => listParties(tx, w, "customer"));
    expect(list.find((p) => p.id === away)).toMatchObject({ region: "27", ownNumber: "AAPFU0939F" });
    await expect(as("priya", (tx, w) => saveParty(tx, w, "customer", { name: "Wrong", taxNumber: "27AAPFU0939F1ZW" }))).rejects.toThrow(/doesn't match/);
    await expect(as("priya", (tx, w) => saveParty(tx, w, "customer", { name: "asha traders" }))).rejects.toThrow("There's already a customer called asha traders.");
  });
});

describe("posting a tax invoice", () => {
  let inv: { id: string; number: string };

  it("needs the company's state and each line's HSN or SAC", async () => {
    const { id } = await as("priya", (tx, w) => saveDocument(tx, w, invoice(local, [consulting, travel])));
    await expect(as("priya", (tx, w) => postDocument(tx, w, id))).rejects.toThrow("Set the company's state in Accounts › Setup before posting.");
    await as("ada", (tx, w) => changeBookSettings(tx, w, { region: "29" }));
    await expect(as("priya", (tx, w) => postNewDocument(tx, w, invoice(local, [{ ...travel, itemCode: "" }])))).rejects.toThrow("Line 1: An HSN or SAC code is 4, 6 or 8 digits.");
    inv = await as("priya", (tx, w) => postDocument(tx, w, id));
    expect(inv.number).toBe("INV/26-27/0001");
  });

  it("posts what the customer owes, the income and the output tax, with the round off", async () => {
    const { document } = await as("rita", (tx, w) => getDocument(tx, w, inv.id));
    expect(document).toMatchObject({ status: "posted", parts: { CGST: 2280_86, SGST: 2280_86 }, roundOff: -28, total: 30796_00, open: 30796_00, place: "29" });
    const j = await as("rita", (tx, w) => getJournal(tx, w, document.journalId!));
    const by = (id: string) => j.lines.filter((l) => l.accountId === id).map((l) => [l.debit, l.credit]);
    expect(j.number).toBe("INV/26-27/0001");
    expect(by(acc.receivable!.id)).toEqual([[30796_00, 0]]);
    expect(by(acc.sales!.id)).toEqual([[0, 26234_56]]);
    expect(by(acc.output_cgst!.id)).toEqual([[0, 2280_86]]);
    expect(by(acc.output_sgst!.id)).toEqual([[0, 2280_86]]);
    expect(by(acc.round_off!.id)).toEqual([[28, 0]]);
    // Each tax line is tagged for the returns.
    expect(j.lines.find((l) => l.accountId === acc.output_cgst!.id)!.tags).toEqual(["sale:cgst"]);
    const [posted] = await eventsOf(sql, C, { event: ["document.posted"] });
    expect(posted!.details).toEqual({ kind: "invoice", number: "INV/26-27/0001", party: "Asha Traders", total: 30796_00, date: "2026-06-10" });
  });

  it("charges IGST to a customer in another state", async () => {
    const r = await as("priya", (tx, w) => postNewDocument(tx, w, invoice(away, [{ description: "Audit", itemCode: "998221", quantity: 1, price: 10000_00, taxRate: 1800 }])));
    expect(r.number).toBe("INV/26-27/0002");
    const { document } = await as("priya", (tx, w) => getDocument(tx, w, r.id));
    expect(document).toMatchObject({ place: "27", total: 11800_00 });
    expect(document.parts).toEqual({ IGST: 1800_00 });
  });

  it("never changes once posted, by the kernel or the database", async () => {
    await expect(as("priya", (tx, w) => saveDocument(tx, w, { ...invoice(local, [consulting]), id: inv.id }))).rejects.toThrow("A posted invoice never changes. Correct it with a note against it.");
    await byDatabase(sql.unsafe(`update ${S}.book_documents set memo = 'changed' where id = $1`, [inv.id]));
    await byDatabase(sql.unsafe(`delete from ${S}.book_document_lines where document = $1`, [inv.id]));
  });

  it("is corrected by a credit note, up to what's open on it", async () => {
    const hour = { description: "Hour not worked", itemCode: "998311", quantity: 1, price: 2500_00, taxRate: 1800 };
    await expect(as("priya", (tx, w) => postNewDocument(tx, w, { kind: "credit_note", partyId: away, date: "2026-06-20", againstId: inv.id, lines: [hour] }))).rejects.toThrow(/against a posted invoice of the same customer/);
    await expect(as("priya", (tx, w) => postNewDocument(tx, w, { kind: "credit_note", partyId: local, date: "2026-06-20", againstId: inv.id, lines: [{ ...hour, quantity: 20 }] }))).rejects.toThrow(
      "INV/26-27/0001 has ₹30,796 open, less than this credit note's ₹59,000.",
    );
    const cn = await as("priya", (tx, w) => postNewDocument(tx, w, { kind: "credit_note", partyId: local, date: "2026-06-20", againstId: inv.id, lines: [hour] }));
    expect(cn.number).toBe("CN/26-27/0001");
    expect((await as("priya", (tx, w) => getDocument(tx, w, inv.id))).document.open).toBe(27846_00);
  });

  it("is settled by receipts, never beyond what's open, and opens again when one is reversed", async () => {
    const receipt = (settle: number) => ({ kind: "receipt" as const, partyId: local, date: "2026-07-02", accountId: acc.bank!.id, amount: 25000_00, withheld: 2500_00, allocations: [{ documentId: inv.id, amount: settle }] });
    await expect(as("priya", (tx, w) => recordPayment(tx, w, receipt(27846_01)))).rejects.toThrow("That settles ₹27,846.01, more than the ₹27,500 it brings.");
    await expect(as("priya", (tx, w) => recordPayment(tx, w, { ...receipt(27846_01), amount: 30000_00 }))).rejects.toThrow("INV/26-27/0001 has ₹27,846 open, less than ₹27,846.01.");
    const r = await as("priya", (tx, w) => recordPayment(tx, w, receipt(27500_00)));
    expect(r.number).toBe("RCT/26-27/0001");
    expect((await as("priya", (tx, w) => getDocument(tx, w, inv.id))).document.open).toBe(346_00);
    const customers = await as("rita", (tx, w) => listParties(tx, w, "customer"));
    expect(customers.find((p) => p.id === local)!.owed).toBe(346_00);
    expect(customers.find((p) => p.id === away)!.owed).toBe(11800_00);

    await as("priya", (tx, w) => reversePayment(tx, w, r.id, "2026-07-03"));
    expect((await as("priya", (tx, w) => getDocument(tx, w, inv.id))).document.open).toBe(27846_00);
    expect((await as("priya", (tx, w) => listPayments(tx, w, "receipt")))[0]!.reversed).toBe(true);
    await expect(as("priya", (tx, w) => reversePayment(tx, w, r.id))).rejects.toThrow("RCT/26-27/0001 is already reversed.");
  });

  it("keeps the books balanced: what customers owe is the receivables account", async () => {
    const tb = await as("rita", (tx, w) => trialBalance(tx, w, { to: "2027-03-31" }));
    expect(tb.debit).toBe(tb.credit);
    expect(tb.rows.find((r) => r.id === acc.receivable!.id)!.debit).toBe(27846_00 + 11800_00);
    expect((await as("rita", (tx, w) => listDocuments(tx, w, ["invoice", "credit_note"]))).filter((d) => d.status === "posted")).toHaveLength(3);
  });
});

describe("who may", () => {
  it("lets a viewer read but not post, and anyone else see nothing", async () => {
    await expect(as("rita", (tx, w) => saveDocument(tx, w, invoice(local, [consulting])))).rejects.toThrow("You can read the books, but not post to them.");
    await expect(as("rita", (tx, w) => saveParty(tx, w, "customer", { name: "Rita's" }))).rejects.toThrow("You can read the books, but not post to them.");
    await expect(as("maya", (tx, w) => listDocuments(tx, w, ["invoice"]))).rejects.toThrow("You can't see the books.");
    await expect(as("maya", (tx, w) => listParties(tx, w, "customer"))).rejects.toThrow("You can't see the books.");
    await expect(as("maya", (tx, w) => listPayments(tx, w, "receipt"))).rejects.toThrow("You can't see the books.");
  });
});

describe("many currencies", () => {
  let acme: string; // a customer in the USA, billed in dollars
  const design = (price: number) => [{ description: "Design", itemCode: "998391", quantity: 1, price, taxRate: 0 }];
  const usd = (price: number, date: string) => ({ ...invoice(acme, design(price), date), rate: "83.00" });
  // Each line on the receivables account in rupees, across some journals.
  const owedIn = async (journals: string[]) => {
    let net = 0;
    for (const id of journals) for (const l of (await as("rita", (tx, w) => getJournal(tx, w, id))).lines) if (l.accountId === acc.receivable!.id) net += l.debit - l.credit;
    return net;
  };

  beforeAll(async () => {
    acme = (await as("priya", (tx, w) => saveParty(tx, w, "customer", { name: "Acme Inc", country: "US", currency: "USD" }))).id;
  });

  it("books an invoice in dollars at its rate, and needs the rate", async () => {
    await expect(as("priya", (tx, w) => saveDocument(tx, w, invoice(acme, design(1000_00))))).rejects.toThrow("Give the rate for USD as a number above zero, like 83.25.");
    const r = await as("priya", (tx, w) => postNewDocument(tx, w, usd(1000_00, "2026-07-10")));
    const { document } = await as("rita", (tx, w) => getDocument(tx, w, r.id));
    expect(document).toMatchObject({ currency: "USD", rate: "83.00", total: 1000_00, open: 1000_00, place: "" });
    const j = await as("rita", (tx, w) => getJournal(tx, w, document.journalId!));
    expect(j.lines.find((l) => l.accountId === acc.receivable!.id)).toMatchObject({ debit: 83000_00, amount: 1000_00, currency: "USD" });
  });

  it("posts a gain when a dollar invoice at 83.00 is paid at 84.50, and leaves nothing owed", async () => {
    const inv = await as("priya", (tx, w) => postNewDocument(tx, w, usd(1000_00, "2026-07-11")));
    const r = await as("priya", (tx, w) => recordPayment(tx, w, { kind: "receipt", partyId: acme, date: "2026-07-20", accountId: acc.bank!.id, amount: 1000_00, rate: "84.50", allocations: [{ documentId: inv.id, amount: 1000_00 }] }));
    const p = (await as("rita", (tx, w) => listPayments(tx, w, "receipt"))).find((x) => x.id === r.id)!;
    expect(p).toMatchObject({ currency: "USD", rate: "84.50", amount: 1000_00 });
    const [row] = await sql.unsafe<{ journal: string }[]>(`select journal from ${S}.book_payments where id = $1`, [r.id]);
    const j = await as("rita", (tx, w) => getJournal(tx, w, row!.journal));
    const by = (id: string) => j.lines.filter((l) => l.accountId === id).map((l) => [l.debit, l.credit]);
    expect(by(acc.bank!.id)).toEqual([[84500_00, 0]]);
    expect(by(acc.receivable!.id)).toEqual([[0, 83000_00]]);
    expect(by(acc.fx_gain!.id)).toEqual([[0, 1500_00]]);
    const { document } = await as("rita", (tx, w) => getDocument(tx, w, inv.id));
    expect(document.open).toBe(0);
    expect(await owedIn([document.journalId!, j.id])).toBe(0);
  });

  it("posts a loss when it is paid at 82.00", async () => {
    const inv = await as("priya", (tx, w) => postNewDocument(tx, w, usd(500_00, "2026-07-12")));
    const r = await as("priya", (tx, w) => recordPayment(tx, w, { kind: "receipt", partyId: acme, date: "2026-07-21", accountId: acc.bank!.id, amount: 500_00, rate: "82.00", allocations: [{ documentId: inv.id, amount: 500_00 }] }));
    const [row] = await sql.unsafe<{ journal: string }[]>(`select journal from ${S}.book_payments where id = $1`, [r.id]);
    const j = await as("rita", (tx, w) => getJournal(tx, w, row!.journal));
    const by = (id: string) => j.lines.filter((l) => l.accountId === id).map((l) => [l.debit, l.credit]);
    expect(by(acc.bank!.id)).toEqual([[41000_00, 0]]);
    expect(by(acc.receivable!.id)).toEqual([[0, 41500_00]]);
    expect(by(acc.fx_loss!.id)).toEqual([[500_00, 0]]);
    const { document } = await as("rita", (tx, w) => getDocument(tx, w, inv.id));
    expect(await owedIn([document.journalId!, j.id])).toBe(0);
    const tb = await as("rita", (tx, w) => trialBalance(tx, w, { to: "2027-03-31" }));
    expect(tb.debit).toBe(tb.credit);
  });

  it("settles a dollar invoice in parts, and the last part takes off exactly what's left", async () => {
    // $100 at 83.3301 books ₹8,333.01; each $50 is ₹4,166.505, which rounds up to ₹4,166.51 both times.
    const inv = await as("priya", (tx, w) => postNewDocument(tx, w, { ...usd(100_00, "2026-07-13"), rate: "83.3301" }));
    const pay = (amount: number) => as("priya", (tx, w) => recordPayment(tx, w, { kind: "receipt", partyId: acme, date: "2026-07-22", accountId: acc.bank!.id, amount, rate: "83.3301", allocations: [{ documentId: inv.id, amount }] }));
    const a = await pay(50_00);
    const b = await pay(50_00);
    const journals = await sql.unsafe<{ journal: string }[]>(`select journal from ${S}.book_payments where id = any($1::uuid[])`, [[a.id, b.id]]);
    const { document } = await as("rita", (tx, w) => getDocument(tx, w, inv.id));
    expect(await owedIn([document.journalId!, ...journals.map((x) => x.journal)])).toBe(0);
    await expect(as("priya", (tx, w) => recordPayment(tx, w, { kind: "receipt", partyId: local, date: "2026-07-22", accountId: acc.bank!.id, amount: 1_00, currency: "USD", rate: "83", allocations: [{ documentId: inv.id, amount: 1_00 }] }))).rejects.toThrow(
      "A receipt settles posted invoices of the same customer.",
    );
  });
});
