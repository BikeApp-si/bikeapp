// The access flows' companies (access.spec.ts). fernwood-access: Fernwood with one report Wade asked (Bike 1's seed
// gives Fernwood his Step 11 reports; only its author may open it). fernwood-books: Fernwood in India with its books
// started (0.7, A3–A5, Bike 1's seed/books.ts seedBooks): Northwind Traders invoiced and Rao Associates' bill, in
// November 2026, for the books' routes' access checks.
import { listAccounts, startBooks } from "../../src/books/accounts.ts";
import { inBooks, type Tx, type Who } from "../../src/books/access.ts";
import { postNewDocument } from "../../src/books/documents.ts";
import { saveParty } from "../../src/books/parties.ts";
import { changeBookSettings } from "../../src/books/setup.ts";
import { saveReport } from "../../src/kernel/report/store.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const wadeOf = async (sql: Parameters<Seed>[0], address: string) =>
  (await sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(address))}.people where email = 'wade@fernwood.dev'`))[0]!.id;

const withReport: Seed = async (sql, address) => {
  await fernwood(sql, address);
  const w = { company: address, person: await wadeOf(sql, address) };
  const result = { columns: [{ name: "Team", format: "text" as const }, { name: "Spent", format: "money" as const }], rows: [["Engineering", 49200]], sources: [{ capability: "Spend", sheet: "Purchases", name: "Purchases", read: 128, leftOut: 0 }] };
  const query = { from: [], join: [], where: null, groupBy: [], measures: [], computed: [], orderBy: [], limit: null };
  await sql.begin((tx) => saveReport(tx, w, { title: "Spend by team", query, chart: "bar", how: [], missing: null, sentence: "Engineering spent the most.", result }));
};

const books: Seed = async (sql, address) => {
  await fernwood(sql, address);
  await sql.unsafe(`update ${q(schemaFor(address))}.company set country = 'IN', currency = 'INR', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`);
  const w: Who = { company: address, person: await wadeOf(sql, address), now: new Date("2026-11-20T06:00:00Z") };
  const as = <T,>(fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, w, fn);
  await as((tx, w) => startBooks(tx, w, "india"));
  await as((tx, w) => changeBookSettings(tx, w, { taxNumber: "27AAPFU0939F1ZV" }));
  const fees = (await as((tx, w) => listAccounts(tx, w))).find((a) => a.code === "5310")!.id;
  const customer = (await as((tx, w) => saveParty(tx, w, "customer", { name: "Northwind Traders", region: "27", address: "4 Marine Drive, Mumbai" }))).id;
  const supplier = (await as((tx, w) => saveParty(tx, w, "supplier", { name: "Rao Associates", region: "27", withholdingSection: "professional" }))).id;
  await as((tx, w) => postNewDocument(tx, w, { kind: "invoice", partyId: customer, date: "2026-11-10", lines: [{ description: "Consulting", itemCode: "998311", quantity: 10, unit: "hours", price: 2500_00, taxRate: 1800 }] }));
  await as((tx, w) => postNewDocument(tx, w, { kind: "bill", partyId: supplier, date: "2026-11-12", partyRef: "RA/7", withholdingSection: "professional", lines: [{ description: "Legal advice", itemCode: "998211", quantity: 1, price: 50000_00, taxRate: 1800, accountId: fees }] }));
};

export default {
  "fernwood-access": withReport,
  "fernwood-books": books,
} satisfies Record<string, Seed>;
