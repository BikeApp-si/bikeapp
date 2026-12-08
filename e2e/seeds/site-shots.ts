// The website's Accounts pictures (site-shots.spec.ts, 0.7), as Bike 1's seed/books.ts seedBooksShots leaves
// fernwood-books-shots: Fernwood keeps its books in rupees, in Karnataka. October 2026's books (capital in, four
// invoices, two within Karnataka and two to other states, rent and legal bills with TDS, two receipts and a payment),
// and a draft bill for Ana's laptop waiting in the Inbox: Spend's rule raises it when the purchase is received (A6).
// The other pictures use fernwood-shots, a plain copy of Fernwood no flow changes (seeded with the record flows).
import type postgres from "postgres";
import type { CapabilityFile, Rule } from "../../src/appfile/file.ts";
import { inBooks, type Tx, type Who } from "../../src/books/access.ts";
import { listAccounts, startBooks } from "../../src/books/accounts.ts";
import { openAmounts, postNewDocument } from "../../src/books/documents.ts";
import { postNew } from "../../src/books/journals.ts";
import { saveParty } from "../../src/books/parties.ts";
import { recordPayment } from "../../src/books/payments.ts";
import { changeBookSettings } from "../../src/books/setup.ts";
import { applyCustomize } from "../../src/kernel/customize/apply.ts";
import { write, type Ctx } from "../../src/kernel/write.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

// The rule as Customize saves it (Bike 1's BILL_RECEIVED): a received purchase raises a draft bill from its supplier.
const BILL_RECEIVED: Rule = {
  id: "bill_received",
  text: "When a purchase is received, raise a draft bill from its supplier for its total, to Office expenses, at 18% GST.",
  reading: { when: "A purchase reaches Received", then: "A draft bill from its supplier is raised, for Accounts to check and post" },
  trigger: { kind: "enters_step", sheet: "purchases", step: "received" },
  actions: [{ kind: "draft_in_books", document: "bill", party: { col: "supplier" }, lines: [{ description: { col: "what" }, amount: { col: "total" }, account: "5330", hsn: "8471", gstRate: 1800 }] }],
  enabled: true,
};

const booksShots: Seed = async (sql: postgres.Sql, address: string) => {
  await fernwood(sql, address);
  const S = q(schemaFor(address));
  // Fernwood in India (Bike 1's seedFernwoodIndia), in Karnataka.
  await sql.unsafe(
    `update ${S}.company set country = 'IN', city = 'Bengaluru', address_region = 'KA', currency = 'INR', holiday_country = 'IN', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`,
  );
  const [wade] = await sql.unsafe<{ id: string }[]>(`select id from ${S}.people where email = 'wade@fernwood.dev'`);
  const [priya] = await sql.unsafe<{ id: string }[]>(`select id from ${S}.people where email = 'priya@fernwood.dev'`);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const w: Who = { company: address, person: wade!.id, now };
  const as = <T,>(fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, w, fn);
  await as((tx, w) => startBooks(tx, w, "india"));
  await as((tx, w) => changeBookSettings(tx, w, { region: "29" }));

  // A6: the rule saved in Spend, then Ana's laptop from Apple received, so its draft bill waits.
  const [spend] = await sql.unsafe<{ id: string; key: string; version: number; file: CapabilityFile }[]>(
    `select a.id, a.key, a.version, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = 'Spend'`,
  );
  const ctx: Ctx = { company: address, person: wade!.id, way: "screen", today, now };
  await applyCustomize(sql, ctx, spend!.id, [{ kind: "set_rule", rule: BILL_RECEIVED }], { basedOn: spend!.version, words: ["Received purchases raise draft bills"] });
  const app = spend!.key;
  const added = await write(sql, ctx, [{ kind: "add", app, sheet: "purchases", values: { what: "Laptop for Ana Ruiz", team: "engineering", requested_by: priya!.id, date: "2026-10-19", supplier: "Apple" } }]);
  const purchase = added.rows[0]!;
  await write(sql, ctx, [{ kind: "add", app, sheet: "purchase_lines", parent: purchase, values: { item: "MacBook Pro 14", quantity: 1, unit_price: 2_400_00 } }]);
  for (const step of ["approved", "ordered", "received"]) await write(sql, ctx, [{ kind: "move", app, sheet: "purchases", row: purchase, step }]);

  // October's books.
  await as((tx, w) => changeBookSettings(tx, w, { taxNumber: "29AAFCF4321K1ZJ" }));
  await as(async (tx, w) => {
    const acc = new Map((await listAccounts(tx, w)).map((a) => [a.code, a.id]));
    const bank = acc.get("1110")!;
    await postNew(tx, w, { date: "2026-10-01", memo: "Capital brought in", lines: [{ accountId: bank, debit: 25_00_000_00 }, { accountId: acc.get("3100")!, credit: 25_00_000_00 }] });
    const customer = async (name: string, region: string, taxNumber: string) => (await saveParty(tx, w, "customer", { name, region, taxNumber })).id;
    const supplier = async (name: string, region: string, taxNumber: string, withholdingSection: string) => (await saveParty(tx, w, "supplier", { name, region, taxNumber, withholdingSection })).id;
    const kaveri = await customer("Kaveri Foods", "29", "29AABCK5678M1ZS");
    const northwind = await customer("Northwind Traders", "27", "27AABCN1234P1ZB");
    const lotus = await customer("Lotus Labs", "33", "33AABCL9876R1ZK");
    const brigade = await supplier("Brigade Spaces", "29", "29AACCB1357S1Z4", "rent_building");
    const rao = await supplier("Rao Associates", "29", "29AAKFR2468Q1Z8", "professional");
    const invoice = (partyId: string, date: string, description: string, quantity: number, price: number, unit?: string) =>
      postNewDocument(tx, w, { kind: "invoice", partyId, date, lines: [{ description, itemCode: "998311", quantity, ...(unit ? { unit } : {}), price, taxRate: 1800 }] });
    const strategy = await invoice(kaveri, "2026-10-05", "Brand strategy", 1, 1_80_000_00);
    const consulting = await invoice(northwind, "2026-10-09", "Consulting", 40, 3_500_00, "hours");
    await invoice(lotus, "2026-10-14", "Website build", 1, 2_50_000_00);
    await invoice(kaveri, "2026-10-20", "Menu cards design", 1, 45_000_00);
    const rent = await postNewDocument(tx, w, { kind: "bill", partyId: brigade, date: "2026-10-02", partyRef: "BS/2026/118", withholdingSection: "rent_building", lines: [{ description: "Office rent, October", itemCode: "997212", quantity: 1, price: 1_20_000_00, taxRate: 1800, accountId: acc.get("5300")! }] });
    await postNewDocument(tx, w, { kind: "bill", partyId: rao, date: "2026-10-12", partyRef: "RA/7", withholdingSection: "professional", lines: [{ description: "Legal advice", itemCode: "998211", quantity: 1, price: 50_000_00, taxRate: 1800, accountId: acc.get("5310")! }] });
    const open = await openAmounts(tx, w, [strategy.id, consulting.id, rent.id]);
    await recordPayment(tx, w, { kind: "receipt", partyId: kaveri, date: "2026-10-18", accountId: bank, amount: open.get(strategy.id)!, allocations: [{ documentId: strategy.id, amount: open.get(strategy.id)! }] });
    await recordPayment(tx, w, { kind: "receipt", partyId: northwind, date: "2026-10-22", accountId: bank, amount: 1_00_000_00, allocations: [{ documentId: consulting.id, amount: 1_00_000_00 }] });
    await recordPayment(tx, w, { kind: "payment", partyId: brigade, date: "2026-10-06", accountId: bank, amount: open.get(rent.id)!, allocations: [{ documentId: rent.id, amount: open.get(rent.id)! }] });
  });
};

export default { "fernwood-books-shots": booksShots } satisfies Record<string, Seed>;
