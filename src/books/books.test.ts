import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, setBooksRole, type Tx, type Who } from "./access.ts";
import { addAccount, changeAccount, listAccounts, startBooks, type Account } from "./accounts.ts";
import { yearLabel, yearOf, yearSpan } from "./dates.ts";
import { closePeriod, deleteDraft, postJournal, postNew, reopenPeriod, reverseJournal, saveDraft } from "./journals.ts";
import { accountLedger, getJournal, trialBalance } from "./reads.ts";

// The books' kernel (Bike 1's server/kernel/books/books.test.ts): the rules that never bend, and who may read and
// post. And, new here, journals in another currency.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books";
const S = q(schemaFor(C));
const ID = {
  ada: "00000000-0000-4000-8000-000000000b01",
  priya: "00000000-0000-4000-8000-000000000b02",
  maya: "00000000-0000-4000-8000-000000000b03",
  omar: "00000000-0000-4000-8000-000000000b04",
  rita: "00000000-0000-4000-8000-000000000b05",
};
const NOW = new Date("2026-10-20T06:00:00Z");
const who = (n: keyof typeof ID): Who => ({ company: C, person: ID[n], now: NOW });
const as = <T,>(n: keyof typeof ID, fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, who(n), fn);

let acc: Record<string, Account>;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@books.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@books.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@books.example" },
    { id: ID.omar, name: "Omar Haddad", email: "omar@books.example" },
    { id: ID.rita, name: "Rita Gomez", email: "rita@books.example" },
  ]);
  await sql.unsafe(`update ${S}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian'`);
  await as("ada", (tx, w) => startBooks(tx, w, "india"));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.priya, "accountant"));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.rita, "viewer"));
  const list = await as("ada", (tx, w) => listAccounts(tx, w));
  acc = Object.fromEntries(list.map((a) => [a.role ?? a.code, a]));
});

// A refusal from the database itself (a trigger), whatever the kernel would have said.
const byDatabase = (p: Promise<unknown>) =>
  expect(p.then(() => "allowed", (e: Error & { code?: string }) => `${e.code} ${e.message}`)).resolves.toMatch(/^42501 permission denied/);

const sale = (date: string, paise: number, memo = "Sale") => ({
  date,
  memo,
  lines: [
    { accountId: acc.receivable!.id, debit: paise },
    { accountId: acc.sales!.id, credit: paise },
  ],
});

describe("financial years", () => {
  it("names April to March years as 26-27, and finds a date's year", () => {
    expect(yearOf("2027-01-15", 4)).toBe(2026);
    expect(yearOf("2026-04-01", 4)).toBe(2026);
    expect(yearLabel(2026, 4)).toBe("26-27");
    expect(yearLabel(2026, 1)).toBe("2026");
    expect(yearSpan(2026, 4)).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });
});

describe("the chart of accounts", () => {
  it("starts once, from India's chart under Schedule III", async () => {
    expect(acc.receivable).toMatchObject({ code: "1200", kind: "asset", grp: "Current assets › Trade receivables" });
    expect(acc.output_igst).toMatchObject({ kind: "liability" });
    expect((await as("ada", (tx, w) => startBooks(tx, w, "india"))).added).toBe(0);
  });

  it("adds and renames accounts; an account Bike posts to stays in use", async () => {
    const { id } = await as("priya", (tx, w) => addAccount(tx, w, { code: "5340", name: "Software", kind: "expense", grp: "Expenses › Other expenses" }));
    await as("priya", (tx, w) => changeAccount(tx, w, id, { name: "Software subscriptions" }));
    await expect(as("priya", (tx, w) => addAccount(tx, w, { code: "5340", name: "Again", kind: "expense", grp: "Expenses" }))).rejects.toThrow("There's already an account 5340.");
    await expect(as("priya", (tx, w) => changeAccount(tx, w, acc.receivable!.id, { active: false }))).rejects.toThrow(/stays in use/);
  });
});

describe("posting", () => {
  it("numbers a posted journal from its series for the year; a draft has no number and moves nothing", async () => {
    const { id } = await as("priya", (tx, w) => saveDraft(tx, w, sale("2026-05-10", 1_000_00)));
    expect((await as("priya", (tx, w) => getJournal(tx, w, id))).number).toBeNull();
    expect((await as("ada", (tx, w) => trialBalance(tx, w, { to: "2026-05-31" }))).rows).toEqual([]);
    const posted = await as("priya", (tx, w) => postJournal(tx, w, id));
    expect(posted.number).toBe("JV/26-27/0001");
    const tb = await as("ada", (tx, w) => trialBalance(tx, w, { to: "2026-05-31" }));
    expect(tb.debit).toBe(1_000_00);
    expect(tb.credit).toBe(1_000_00);
  });

  it("refuses a journal whose debits and credits differ, and its failure takes no number", async () => {
    const bad = { date: "2026-05-11", lines: [{ accountId: acc.receivable!.id, debit: 500_00 }, { accountId: acc.sales!.id, credit: 400_00 }] };
    await expect(as("priya", (tx, w) => postNew(tx, w, bad))).rejects.toThrow("Debits and credits must be equal: debits ₹500, credits ₹400.");
    expect((await as("priya", (tx, w) => postNew(tx, w, sale("2026-05-11", 200_00)))).number).toBe("JV/26-27/0002");
  });

  it("refuses a line with both sides, none, or a fraction of a paisa", async () => {
    await expect(as("priya", (tx, w) => saveDraft(tx, w, { date: "2026-05-12", lines: [{ accountId: acc.receivable!.id, debit: 1, credit: 1 }, { accountId: acc.sales!.id, credit: 1 }] }))).rejects.toThrow(
      "Line 1: put the amount in Debit or in Credit, not both.",
    );
    await expect(as("priya", (tx, w) => saveDraft(tx, w, { date: "2026-05-12", lines: [{ accountId: acc.receivable!.id, debit: 1.5 }, { accountId: acc.sales!.id, credit: 1.5 }] }))).rejects.toThrow(/whole number of paise/);
    await expect(as("priya", (tx, w) => saveDraft(tx, w, { date: "2026-05-12", lines: [{ accountId: acc.receivable!.id, debit: 1 }] }))).rejects.toThrow("A journal needs at least two lines.");
  });

  it("gives numbers without gaps when two post at the same moment", async () => {
    const before = await sql.unsafe(`select number from ${S}.book_journals where status = 'posted'`);
    const posts = await Promise.all(Array.from({ length: 6 }, (_, i) => as(i % 2 ? "ada" : "priya", (tx, w) => postNew(tx, w, sale("2026-06-01", 10_00 + i)))));
    const numbers = posts.map((p) => Number(p.number.split("/")[2])).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 6 }, (_, i) => before.length + 1 + i));
  });

  it("starts a new series in a new financial year", async () => {
    expect((await as("priya", (tx, w) => postNew(tx, w, sale("2027-04-02", 50_00)))).number).toBe("JV/27-28/0001");
  });
});

describe("a posted journal never changes", () => {
  it("can't be saved over or removed, by the kernel or the database", async () => {
    const p = await as("priya", (tx, w) => postNew(tx, w, sale("2026-07-01", 300_00)));
    await expect(as("priya", (tx, w) => saveDraft(tx, w, { id: p.id, ...sale("2026-07-01", 1) }))).rejects.toThrow("A posted journal never changes. To correct it, reverse it.");
    await expect(as("priya", (tx, w) => deleteDraft(tx, w, p.id))).rejects.toThrow(/never removed/);
    await byDatabase(sql.unsafe(`update ${S}.book_journals set memo = 'changed' where id = $1`, [p.id]));
    await byDatabase(sql.unsafe(`delete from ${S}.book_lines where journal = $1`, [p.id]));
    await byDatabase(sql.unsafe(`update ${S}.book_lines set debit = 1 where journal = $1`, [p.id]));
  });

  it("is reversed once, by an equal and opposite journal; a reversal isn't reversed", async () => {
    const p = await as("priya", (tx, w) => postNew(tx, w, sale("2026-07-02", 700_00)));
    const r = await as("priya", (tx, w) => reverseJournal(tx, w, p.id, "2026-07-03"));
    const rev = await as("priya", (tx, w) => getJournal(tx, w, r.id));
    expect(rev.memo).toBe(`Reverses ${p.number}`);
    expect(rev.lines.map((l) => [l.code, l.debit, l.credit])).toEqual([
      ["1200", 0, 700_00],
      ["4100", 700_00, 0],
    ]);
    await expect(as("priya", (tx, w) => reverseJournal(tx, w, p.id))).rejects.toThrow(/already reversed/);
    await expect(as("priya", (tx, w) => reverseJournal(tx, w, r.id))).rejects.toThrow(/reverses another journal/);
    const ledger = await as("rita", (tx, w) => accountLedger(tx, w, acc.receivable!.id, { from: "2026-07-02", to: "2026-07-03" }));
    expect(ledger.lines.map((l) => l.balance)).toEqual([ledger.opening + 700_00, ledger.opening]);
  });
});

describe("closed months", () => {
  it("refuse anything posted into them; only an admin reopens one, saying why", async () => {
    const { id } = await as("priya", (tx, w) => saveDraft(tx, w, sale("2026-08-05", 100_00)));
    await expect(as("priya", (tx, w) => closePeriod(tx, w, "2026-08"))).rejects.toThrow("August 2026 has a draft still to post or remove.");
    await as("priya", (tx, w) => deleteDraft(tx, w, id));
    await as("priya", (tx, w) => closePeriod(tx, w, "2026-08"));
    await expect(as("priya", (tx, w) => postNew(tx, w, sale("2026-08-20", 100_00)))).rejects.toThrow("August 2026 is closed, so nothing can be posted into it.");
    await expect(as("priya", (tx, w) => reopenPeriod(tx, w, "2026-08", "A late bill"))).rejects.toThrow("Only admins can do that.");
    await expect(as("ada", (tx, w) => reopenPeriod(tx, w, "2026-08", " "))).rejects.toThrow(/Say why/);
    await as("ada", (tx, w) => reopenPeriod(tx, w, "2026-08", "A late bill"));
    expect((await as("priya", (tx, w) => postNew(tx, w, sale("2026-08-20", 100_00)))).number).toMatch(/^JV\/26-27\//);
    const [entry] = await eventsOf(sql, C, { event: ["period.reopened"] });
    expect(entry!.details).toEqual({ month: "August 2026", why: "A late bill" });
  });

  it("a reversal of a journal in a closed month is dated in an open one", async () => {
    const p = await as("priya", (tx, w) => postNew(tx, w, sale("2026-09-03", 40_00)));
    await as("priya", (tx, w) => closePeriod(tx, w, "2026-09"));
    await expect(as("priya", (tx, w) => reverseJournal(tx, w, p.id, "2026-09-30"))).rejects.toThrow(/September 2026 is closed/);
    expect((await as("priya", (tx, w) => reverseJournal(tx, w, p.id, "2026-10-01"))).number).toMatch(/^JV\//);
  });
});

describe("who may use the books", () => {
  it("a viewer reads but doesn't post; someone without a role sees nothing", async () => {
    expect((await as("rita", (tx, w) => trialBalance(tx, w, { to: "2027-03-31" }))).debit).toBeGreaterThan(0);
    await expect(as("rita", (tx, w) => postNew(tx, w, sale("2026-10-02", 1_00)))).rejects.toThrow("You can read the books, but not post to them.");
    await expect(as("maya", (tx, w) => trialBalance(tx, w, { to: "2027-03-31" }))).rejects.toThrow("You can't see the books.");
    await expect(as("maya", (tx, w) => listAccounts(tx, w))).rejects.toThrow("You can't see the books.");
    await expect(as("priya", (tx, w) => setBooksRole(tx, w, ID.maya, "accountant"))).rejects.toThrow("Only admins can do that.");
  });

  it("the trial balance always balances, and reads the same every time", async () => {
    const a = await as("ada", (tx, w) => trialBalance(tx, w, { to: "2027-12-31" }));
    const b = await as("rita", (tx, w) => trialBalance(tx, w, { to: "2027-12-31" }));
    expect(a.debit).toBe(a.credit);
    expect(a).toEqual(b);
  });
});

describe("many currencies", () => {
  it("posts a journal in dollars in rupees at its rate, keeping the dollars as given", async () => {
    const p = await as("priya", (tx, w) =>
      postNew(tx, w, { date: "2026-10-05", memo: "Invoice to a US customer", currency: "USD", rate: "83.25", lines: [{ accountId: acc.receivable!.id, debit: 1_234_56 }, { accountId: acc.sales!.id, credit: 1_234_56 }] }),
    );
    const j = await as("rita", (tx, w) => getJournal(tx, w, p.id));
    expect([j.currency, j.rate]).toEqual(["USD", "83.25"]);
    // $1,234.56 × 83.25 = ₹1,02,777.12
    expect(j.lines.map((l) => [l.code, l.debit, l.credit, l.amount, l.currency])).toEqual([
      ["1200", 1_02_777_12, 0, 1_234_56, "USD"],
      ["4100", 0, 1_02_777_12, 1_234_56, "USD"],
    ]);
    await expect(
      as("priya", (tx, w) => postNew(tx, w, { date: "2026-10-05", currency: "USD", rate: "83.25", lines: [{ accountId: acc.receivable!.id, debit: 500_00 }, { accountId: acc.sales!.id, credit: 400_00 }] })),
    ).rejects.toThrow("Debits and credits must be equal: debits $500, credits $400.");
  });

  it("puts a rounding difference from converting on the exchange rounding account", async () => {
    // At 83.335: $1.00 is ₹83.34 (83.335, half away from zero), but $0.33 + $0.33 + $0.34 is ₹27.50 + ₹27.50 + ₹28.33.
    const p = await as("priya", (tx, w) =>
      postNew(tx, w, {
        date: "2026-10-06",
        currency: "USD",
        rate: "83.335",
        lines: [{ accountId: acc.bank!.id, debit: 100 }, { accountId: acc.sales!.id, credit: 33 }, { accountId: acc.sales!.id, credit: 33 }, { accountId: acc.sales!.id, credit: 34 }],
      }),
    );
    const j = await as("rita", (tx, w) => getJournal(tx, w, p.id));
    expect(j.lines.map((l) => [l.code, l.debit, l.credit])).toEqual([
      ["1110", 83_34, 0],
      ["4100", 0, 27_50],
      ["4100", 0, 27_50],
      ["4100", 0, 28_33],
      ["5910", 0, 1],
    ]);
  });

  it("refuses a currency it doesn't know, in plain words", async () => {
    await expect(
      as("priya", (tx, w) => postNew(tx, w, { date: "2026-10-07", currency: "XYZ", rate: "2", lines: [{ accountId: acc.receivable!.id, debit: 100 }, { accountId: acc.sales!.id, credit: 100 }] })),
    ).rejects.toThrow("XYZ isn't a currency Bike knows.");
    await expect(
      as("priya", (tx, w) => postNew(tx, w, { date: "2026-10-07", currency: "USD", rate: "", lines: [{ accountId: acc.receivable!.id, debit: 100 }, { accountId: acc.sales!.id, credit: 100 }] })),
    ).rejects.toThrow("Give the rate for USD as a number above zero, like 83.25.");
  });
});
