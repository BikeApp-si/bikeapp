import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { auditEntries, bookJournals, bookLines, workspaces } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { setBooksRole } from "./access";
import { addAccount, changeAccount, listAccounts, startBooks, type Account } from "./accounts";
import { closePeriod, deleteDraft, postJournal, postNew, reopenPeriod, reverseJournal, saveDraft } from "./journals";
import { accountLedger, getJournal, trialBalance } from "./reads";
import { yearLabel, yearOf, yearSpan } from "./dates";

// The books' kernel (0.7, A1): the rules that never bend, and who may read and post.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let acc: Record<string, Account>;

beforeAll(async () => {
  k = await kernelWorkspace();
  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.priya, "accountant"));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.rita, "viewer"));
  const list = await k.as("ada", (tx, c) => listAccounts(tx, c));
  acc = Object.fromEntries(list.map((a) => [a.taxRole ?? a.code, a]));
});

// A refusal from the database itself, under the query error that wraps it.
const byDatabase = (p: Promise<unknown>) => expect(p.then(() => "allowed", (e: Error & { cause?: Error }) => e.cause?.message ?? e.message)).resolves.toMatch(/permission denied/);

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
    expect((await k.as("ada", (tx, c) => startBooks(tx, c))).added).toBe(0);
  });

  it("adds and renames accounts; an account Bike posts to stays in use", async () => {
    const { id } = await k.as("priya", (tx, c) => addAccount(tx, c, { code: "5340", name: "Software", kind: "expense", grp: "Expenses › Other expenses" }));
    await k.as("priya", (tx, c) => changeAccount(tx, c, id, { name: "Software subscriptions" }));
    await expect(k.as("priya", (tx, c) => addAccount(tx, c, { code: "5340", name: "Again", kind: "expense", grp: "Expenses" }))).rejects.toThrow("There's already an account 5340.");
    await expect(k.as("priya", (tx, c) => changeAccount(tx, c, acc.receivable!.id, { active: false }))).rejects.toThrow(/stays in use/);
  });
});

describe("posting", () => {
  it("numbers a posted journal from its series for the year; a draft has no number and moves nothing", async () => {
    const { id } = await k.as("priya", (tx, c) => saveDraft(tx, c, sale("2026-05-10", 1_000_00)));
    expect((await k.as("priya", (tx, c) => getJournal(tx, c, id))).number).toBeNull();
    expect((await k.as("ada", (tx, c) => trialBalance(tx, c, { to: "2026-05-31" }))).rows).toEqual([]);
    const posted = await k.as("priya", (tx, c) => postJournal(tx, c, id));
    expect(posted.number).toBe("JV/26-27/0001");
    const tb = await k.as("ada", (tx, c) => trialBalance(tx, c, { to: "2026-05-31" }));
    expect(tb.debit).toBe(1_000_00);
    expect(tb.credit).toBe(1_000_00);
  });

  it("refuses a journal whose debits and credits differ, and its failure takes no number", async () => {
    const bad = { date: "2026-05-11", lines: [{ accountId: acc.receivable!.id, debit: 500_00 }, { accountId: acc.sales!.id, credit: 400_00 }] };
    await expect(k.as("priya", (tx, c) => postNew(tx, c, bad))).rejects.toThrow("Debits and credits must be equal: debits ₹500, credits ₹400.");
    expect((await k.as("priya", (tx, c) => postNew(tx, c, sale("2026-05-11", 200_00)))).number).toBe("JV/26-27/0002");
  });

  it("refuses a line with both sides, none, or a fraction of a paisa", async () => {
    await expect(k.as("priya", (tx, c) => saveDraft(tx, c, { date: "2026-05-12", lines: [{ accountId: acc.receivable!.id, debit: 1, credit: 1 }, { accountId: acc.sales!.id, credit: 1 }] }))).rejects.toThrow("Line 1: put the amount in Debit or in Credit, not both.");
    await expect(k.as("priya", (tx, c) => saveDraft(tx, c, { date: "2026-05-12", lines: [{ accountId: acc.receivable!.id, debit: 1.5 }, { accountId: acc.sales!.id, credit: 1.5 }] }))).rejects.toThrow(/whole number of paise/);
    await expect(k.as("priya", (tx, c) => saveDraft(tx, c, { date: "2026-05-12", lines: [{ accountId: acc.receivable!.id, debit: 1 }] }))).rejects.toThrow("A journal needs at least two lines.");
  });

  it("gives numbers without gaps when two post at the same moment", async () => {
    const before = await k.as("ada", (tx) => tx.select({ n: bookJournals.number }).from(bookJournals).where(eq(bookJournals.status, "posted")));
    const posts = await Promise.all(Array.from({ length: 6 }, (_, i) => k.as(i % 2 ? "ada" : "priya", (tx, c) => postNew(tx, c, sale("2026-06-01", 10_00 + i)))));
    const numbers = posts.map((p) => Number(p.number.split("/")[2])).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 6 }, (_, i) => before.length + 1 + i));
  });

  it("starts a new series in a new financial year", async () => {
    expect((await k.as("priya", (tx, c) => postNew(tx, c, sale("2027-04-02", 50_00)))).number).toBe("JV/27-28/0001");
  });
});

describe("a posted journal never changes", () => {
  it("can't be saved over or removed, by the kernel or the database", async () => {
    const p = await k.as("priya", (tx, c) => postNew(tx, c, sale("2026-07-01", 300_00)));
    await expect(k.as("priya", (tx, c) => saveDraft(tx, c, { id: p.id, ...sale("2026-07-01", 1) }))).rejects.toThrow("A posted journal never changes. To correct it, reverse it.");
    await expect(k.as("priya", (tx, c) => deleteDraft(tx, c, p.id))).rejects.toThrow(/never removed/);
    await byDatabase(k.as("ada", (tx) => tx.update(bookJournals).set({ memo: "changed" }).where(eq(bookJournals.id, p.id))));
    await byDatabase(k.as("ada", (tx) => tx.delete(bookLines).where(eq(bookLines.journalId, p.id))));
    await byDatabase(k.as("ada", (tx) => tx.update(bookLines).set({ debit: 1 }).where(eq(bookLines.journalId, p.id))));
  });

  it("is reversed once, by an equal and opposite journal; a reversal isn't reversed", async () => {
    const p = await k.as("priya", (tx, c) => postNew(tx, c, sale("2026-07-02", 700_00)));
    const r = await k.as("priya", (tx, c) => reverseJournal(tx, c, p.id, "2026-07-03"));
    const rev = await k.as("priya", (tx, c) => getJournal(tx, c, r.id));
    expect(rev.memo).toBe(`Reverses ${p.number}`);
    expect(rev.lines.map((l) => [l.code, l.debit, l.credit])).toEqual([
      ["1200", 0, 700_00],
      ["4100", 700_00, 0],
    ]);
    await expect(k.as("priya", (tx, c) => reverseJournal(tx, c, p.id))).rejects.toThrow(/already reversed/);
    await expect(k.as("priya", (tx, c) => reverseJournal(tx, c, r.id))).rejects.toThrow(/reverses another journal/);
    const ledger = await k.as("rita", (tx, c) => accountLedger(tx, c, acc.receivable!.id, { from: "2026-07-02", to: "2026-07-03" }));
    expect(ledger.lines.map((l) => l.balance)).toEqual([ledger.opening + 700_00, ledger.opening]);
  });
});

describe("closed months", () => {
  it("refuse anything posted into them; only an admin reopens one, saying why", async () => {
    const { id } = await k.as("priya", (tx, c) => saveDraft(tx, c, sale("2026-08-05", 100_00)));
    await expect(k.as("priya", (tx, c) => closePeriod(tx, c, "2026-08"))).rejects.toThrow("August 2026 has a draft still to post or remove.");
    await k.as("priya", (tx, c) => deleteDraft(tx, c, id));
    await k.as("priya", (tx, c) => closePeriod(tx, c, "2026-08"));
    await expect(k.as("priya", (tx, c) => postNew(tx, c, sale("2026-08-20", 100_00)))).rejects.toThrow("August 2026 is closed, so nothing can be posted into it.");
    await expect(k.as("priya", (tx, c) => reopenPeriod(tx, c, "2026-08", "A late bill"))).rejects.toThrow("Only admins can do that.");
    await expect(k.as("ada", (tx, c) => reopenPeriod(tx, c, "2026-08", " "))).rejects.toThrow(/Say why/);
    await k.as("ada", (tx, c) => reopenPeriod(tx, c, "2026-08", "A late bill"));
    expect((await k.as("priya", (tx, c) => postNew(tx, c, sale("2026-08-20", 100_00)))).number).toMatch(/^JV\/26-27\//);
    const [entry] = await k.as("ada", (tx) => tx.select().from(auditEntries).where(eq(auditEntries.event, "period.reopened")));
    expect(entry!.details).toEqual({ month: "August 2026", why: "A late bill" });
  });

  it("a reversal of a journal in a closed month is dated in an open one", async () => {
    const p = await k.as("priya", (tx, c) => postNew(tx, c, sale("2026-09-03", 40_00)));
    await k.as("priya", (tx, c) => closePeriod(tx, c, "2026-09"));
    await expect(k.as("priya", (tx, c) => reverseJournal(tx, c, p.id, "2026-09-30"))).rejects.toThrow(/September 2026 is closed/);
    expect((await k.as("priya", (tx, c) => reverseJournal(tx, c, p.id, "2026-10-01"))).number).toMatch(/^JV\//);
  });
});

describe("who may use the books", () => {
  it("a viewer reads but doesn't post; someone without a role sees nothing", async () => {
    expect((await k.as("rita", (tx, c) => trialBalance(tx, c, { to: "2027-03-31" }))).debit).toBeGreaterThan(0);
    await expect(k.as("rita", (tx, c) => postNew(tx, c, sale("2026-10-02", 1_00)))).rejects.toThrow("You can read the books, but not post to them.");
    await expect(k.as("maya", (tx, c) => trialBalance(tx, c, { to: "2027-03-31" }))).rejects.toThrow("You can't see the books.");
    await expect(k.as("maya", (tx, c) => listAccounts(tx, c))).rejects.toThrow("You can't see the books.");
    await expect(k.as("priya", (tx, c) => setBooksRole(tx, c, k.id.maya, "accountant"))).rejects.toThrow("Only admins can do that.");
  });

  it("the trial balance always balances, and reads the same every time", async () => {
    const a = await k.as("ada", (tx, c) => trialBalance(tx, c, { to: "2027-12-31" }));
    const b = await k.as("rita", (tx, c) => trialBalance(tx, c, { to: "2027-12-31" }));
    expect(a.debit).toBe(a.credit);
    expect(a).toEqual(b);
  });
});
