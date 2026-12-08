// Apps post to the books (0.7, A6), from Bike 1's seed/books.ts: Fernwood in India (rupees, April to March) with its
// books started in Karnataka (fernwood-a6), and the same with the rule Customize saves there, "a received purchase
// raises a draft bill", and Ana's laptop received since, so its draft bill waits in the Inbox (fernwood-a6r).
import type { Rule } from "../../src/appfile/file.ts";
import { inBooks } from "../../src/books/access.ts";
import { startBooks } from "../../src/books/accounts.ts";
import { changeBookSettings } from "../../src/books/setup.ts";
import { applyCustomize } from "../../src/kernel/customize/apply.ts";
import { importRows, write } from "../../src/kernel/write.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { fernwood, type Seed } from "../seed.ts";

const AT = new Date("2026-10-27T15:00:00Z");

// Bike 1's seedFernwoodIndia, as e2e/seeds/accounts.ts makes fernwood-a2.
const india: Seed = async (sql, address) => {
  await fernwood(sql, address);
  await sql.unsafe(
    `update ${q(schemaFor(address))}.company set country = 'IN', city = 'Bengaluru', address_region = 'KA', currency = 'INR', holiday_country = 'IN', number_grouping = 'indian', date_style = 'dmy', fiscal_year_start = 4`,
  );
};

const wadeOf = async (sql: Parameters<Seed>[0], address: string) =>
  (await sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(address))}.people where email = 'wade@fernwood.dev'`))[0]!.id;

const booksStarted: Seed = async (sql, address) => {
  await india(sql, address);
  const who = { company: address, person: await wadeOf(sql, address), now: AT };
  await inBooks(sql, who, (tx, w) => startBooks(tx, w, "india"));
  await inBooks(sql, who, (tx, w) => changeBookSettings(tx, w, { region: "29" }));
};

// The rule as Customize saves it: a received purchase raises a draft bill from its supplier, for its total.
const BILL_RECEIVED: Rule = {
  id: "bill_received",
  text: "When a purchase is received, raise a draft bill from its supplier for its total, to Office expenses, at 18% GST.",
  reading: { when: "A purchase reaches Received", then: "A draft bill from its supplier is raised, for Accounts to check and post" },
  trigger: { kind: "enters_step", sheet: "purchases", step: "received" },
  actions: [{ kind: "draft_in_books", document: "bill", party: { col: "supplier" }, lines: [{ description: { col: "what" }, amount: { col: "total" }, account: "5330", hsn: "8471", gstRate: 1800 }] }],
  enabled: true,
};

const bookDraft: Seed = async (sql, address) => {
  await booksStarted(sql, address);
  const S = q(schemaFor(address));
  const ctx = { company: address, person: await wadeOf(sql, address), way: "screen" as const, today: "2026-10-27", now: AT };
  const [spend] = await sql.unsafe<{ key: string; version: number }[]>(`select a.key, a.version from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file ->> 'name' = 'Spend'`);
  await applyCustomize(sql, ctx, spend!.key, [{ kind: "set_rule", rule: BILL_RECEIVED }], { basedOn: spend!.version, words: ["Received purchases raise draft bills"] });
  // Ana's laptop, ordered from Apple on Oct 19 (Bike 1's report history, which Freewheel's Fernwood doesn't carry).
  const [priya] = await sql.unsafe<{ id: string }[]>(`select id from ${S}.people where email = 'priya@fernwood.dev'`);
  const added = await importRows(sql, { ...ctx, way: "import" }, spend!.key, "purchases", [
    { values: { what: "Laptop for Ana Ruiz", team: "engineering", requested_by: priya!.id, date: "2026-10-19", supplier: "Apple", status: "ordered" } },
  ]);
  // Its total is its lines' (₹2,400, so ₹2,832 with GST on the bill).
  await write(sql, ctx, [{ kind: "add", app: spend!.key, sheet: "purchase_lines", values: { item: "Laptop", quantity: 1, unit_price: 2_400_00 }, parent: added.rows[0]! }]);
  await write(sql, ctx, [{ kind: "move", app: spend!.key, sheet: "purchases", row: added.rows[0]!, step: "received" }]);
};

export default {
  "fernwood-a6": booksStarted,
  "fernwood-a6r": bookDraft,
} satisfies Record<string, Seed>;
