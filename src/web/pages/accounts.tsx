// Accounts (Bike 1's 0.7 A2, F14): the chart of accounts, an account's ledger, journals and months, for admins and
// the books' people (accountants and viewers). Every read and write goes through the books' kernel (src/books), which
// checks who may do it; these pages only draw what it returns and pass on what's typed. A refusal comes back in words.
import { addAccount, listAccounts, startBooks } from "../../books/accounts.ts";
import { isDay, yearOf, yearSpan } from "../../books/dates.ts";
import { closePeriod, deleteDraft, postJournal, reopenPeriod, reverseJournal, saveDraft, type LineInput } from "../../books/journals.ts";
import { accountLedger, debitSide, getJournal, listJournals, listPeriods, trialBalance } from "../../books/reads.ts";
import { KernelError } from "../../kernel/company.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { Icon } from "../icons.tsx";
import { AddAccount, Chart } from "../accounts/chart.tsx";
import { JournalEditor, JournalList, JournalSheet } from "../accounts/journals.tsx";
import { BooksFrame, booksPage, change, isId, notFound, parseAmount, PRIMARY } from "../accounts/kit.tsx";
import { Ledger } from "../accounts/ledger.tsx";
import { Months } from "../accounts/months.tsx";
import { salesRoutes } from "../accounts/side-routes.tsx";
import type { Ctx, RouteDef } from "../routes.ts";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : v === undefined ? [] : [str(v)]);

// The lines typed in the journal form, in the company's minor units; a row left empty is skipped.
async function journalForm(c: Ctx, currency: string) {
  const form = await c.req.parseBody({ all: true });
  const [accounts, memos, debits, credits] = [list(form.account), list(form.lineMemo), list(form.debit), list(form.credit)];
  const lines: LineInput[] = [];
  accounts.forEach((accountId, i) => {
    const [memo, debit, credit] = [memos[i] ?? "", debits[i] ?? "", credits[i] ?? ""];
    if (!accountId && !memo.trim() && !debit.trim() && !credit.trim()) return;
    const [d, cr] = [parseAmount(debit, currency), parseAmount(credit, currency)];
    if (d === null || cr === null) throw new KernelError(`Line ${lines.length + 1}: an amount is a number, such as 1500 or 1500.50.`);
    lines.push({ accountId, memo, debit: d, credit: cr });
  });
  return { id: isId(str(form.id)) ? str(form.id) : undefined, date: str(form.date), memo: str(form.memo), lines };
}

// The months to list: this financial year's so far, and any other with journals or ever closed; newest first.
function monthsOf(today: string, yearStart: number, known: { month: string; closedAt: Date | null }[]) {
  const closed = new Map(known.map((k) => [k.month, !!k.closedAt]));
  const all = new Set(known.map((k) => k.month));
  const from = yearSpan(yearOf(today, yearStart), yearStart).from;
  for (let m = from.slice(0, 7); m <= today.slice(0, 7); ) {
    all.add(m);
    const [y, mo] = m.split("-").map(Number) as [number, number];
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`;
  }
  return [...all].sort().reverse().map((month) => ({ month, closed: closed.get(month) ?? false }));
}

export const accountsRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/accounts",
    access: "person",
    handle: async (c, d) => {
      const out = await booksPage(c, d, async (tx, b) => {
        const [accounts, tb] = [await listAccounts(tx, b.w), await trialBalance(tx, b.w, { to: b.today })];
        const net = new Map(tb.rows.map((r) => [r.id, r.debit - r.credit]));
        return accounts.map((a) => ({ ...a, balance: (net.get(a.id) ?? 0) * (debitSide(a.kind) ? 1 : -1) }));
      });
      if (!out) return notFound(c);
      const { b, value } = out;
      const accounts = value ?? [];
      const poster = b.role !== "viewer";
      return c.html(
        <BooksFrame
          b={b}
          title="Accounts"
          actions={
            poster ? (
              <a href="/accounts?new=1" class={PRIMARY}>
                <Icon name="plus" size={16} strokeWidth={2} />
                Add account
              </a>
            ) : null
          }
        >
          <Chart accounts={accounts} f={b.f} />
          {poster && c.req.query("new") === "1" ? <AddAccount headings={[...new Set(accounts.map((a) => a.grp))].sort()} close="/accounts" /> : null}
        </BooksFrame>,
      );
    },
  },
  {
    method: "post",
    path: "/accounts/start",
    access: "person",
    partOf: "/accounts",
    handle: (c, d) => change(c, d, async (tx, w) => (await startBooks(tx, w), "/accounts")),
  },
  {
    method: "post",
    path: "/accounts/add",
    access: "person",
    partOf: "/accounts",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      return change(c, d, async (tx, w) => `/accounts/a/${(await addAccount(tx, w, { code: str(form.code), name: str(form.name), kind: str(form.kind), grp: str(form.grp) })).id}`);
    },
  },
  {
    method: "get",
    path: "/accounts/a/:id",
    access: "person",
    handle: async (c, d) => {
      const id = c.req.param("id");
      const out = await booksPage(c, d, async (tx, b) => {
        const account = isId(id) ? (await listAccounts(tx, b.w)).find((a) => a.id === id) : undefined;
        if (!account) return null;
        const q = { from: c.req.query("from"), to: c.req.query("to") };
        const to = isDay(q.to) ? q.to : b.today;
        const from = isDay(q.from) && q.from <= to ? q.from : yearSpan(yearOf(to, b.f.yearStart), b.f.yearStart).from;
        const ledger = await accountLedger(tx, b.w, account.id, { from, to });
        return { ledger: { ...ledger, account: { ...ledger.account, grp: account.grp, active: account.active } }, from, to };
      });
      if (!out || !out.value) return notFound(c);
      const { b, value } = out;
      return c.html(
        <BooksFrame b={b} title={value.ledger.account.name}>
          <Ledger ledger={value.ledger} from={value.from} to={value.to} f={b.f} />
        </BooksFrame>,
      );
    },
  },
  {
    method: "get",
    path: "/accounts/journals",
    access: "person",
    handle: async (c, d) => {
      const out = await booksPage(c, d, async (tx, b) => ({
        journals: await listJournals(tx, b.w),
        accounts: b.role === "viewer" ? [] : (await listAccounts(tx, b.w)).filter((a) => a.active),
      }));
      if (!out) return notFound(c);
      const { b, value } = out;
      const poster = b.role !== "viewer";
      return c.html(
        <BooksFrame
          b={b}
          title="Journals"
          actions={
            poster ? (
              <a href="/accounts/journals?new=1" class={PRIMARY}>
                <Icon name="plus" size={16} strokeWidth={2} />
                New journal
              </a>
            ) : null
          }
        >
          <JournalList journals={value?.journals ?? []} f={b.f} />
          {poster && value && c.req.query("new") === "1" ? <JournalEditor journal={null} accounts={value.accounts} today={b.today} close="/accounts/journals" f={b.f} /> : null}
        </BooksFrame>,
      );
    },
  },
  {
    method: "get",
    path: "/accounts/journals/:id",
    access: "person",
    handle: async (c, d) => {
      const id = c.req.param("id");
      const out = await booksPage(c, d, async (tx, b) => {
        if (!isId(id)) return null;
        try {
          const journal = await getJournal(tx, b.w, id);
          const numberOf = async (other: string | null) => (other ? (await getJournal(tx, b.w, other)).number : null);
          const accounts = b.role === "viewer" || journal.status !== "draft" ? [] : (await listAccounts(tx, b.w)).filter((a) => a.active);
          return { journal, accounts, links: { reverses: await numberOf(journal.reverses), reversedBy: await numberOf(journal.reversedBy) } };
        } catch (e) {
          if (e instanceof KernelError) return null;
          throw e;
        }
      });
      if (!out || !out.value) return notFound(c);
      const { b, value } = out;
      const poster = b.role !== "viewer";
      const editing = poster && value.journal.status === "draft" && c.req.query("edit") === "1";
      return c.html(
        <BooksFrame b={b} title={value.journal.number ?? "Draft journal"}>
          <JournalSheet journal={value.journal} links={value.links} f={b.f} canPost={poster} today={b.today} />
          {editing ? <JournalEditor journal={value.journal} accounts={value.accounts} today={b.today} close={`/accounts/journals/${value.journal.id}`} f={b.f} /> : null}
        </BooksFrame>,
      );
    },
  },
  {
    method: "post",
    path: "/accounts/journals/save",
    access: "person",
    partOf: "/accounts",
    handle: (c, d) =>
      change(c, d, async (tx, w) => {
        const input = await journalForm(c, (await companyFormats(tx, w.company)).currency);
        return `/accounts/journals/${(await saveDraft(tx, w, input)).id}`;
      }),
  },
  {
    method: "post",
    path: "/accounts/journals/post",
    access: "person",
    partOf: "/accounts",
    // From the editor: its lines are saved as a draft, then posted, at once. From a draft's page: the draft as it is.
    handle: (c, d) =>
      change(c, d, async (tx, w) => {
        const input = await journalForm(c, (await companyFormats(tx, w.company)).currency);
        const id = input.lines.length || !input.id ? (await saveDraft(tx, w, input)).id : input.id;
        return `/accounts/journals/${(await postJournal(tx, w, id)).id}`;
      }),
  },
  {
    method: "post",
    path: "/accounts/journals/delete",
    access: "person",
    partOf: "/accounts",
    handle: (c, d) => change(c, d, async (tx, w) => (await deleteDraft(tx, w, isId(c.req.query("id")) ? c.req.query("id")! : ""), "/accounts/journals")),
  },
  {
    method: "post",
    path: "/accounts/journals/reverse",
    access: "person",
    partOf: "/accounts",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const id = c.req.query("id");
      return change(c, d, async (tx, w) => {
        if (!isId(id)) throw new KernelError("That journal doesn't exist.");
        return `/accounts/journals/${(await reverseJournal(tx, w, id, str(form.date) || undefined)).id}`;
      });
    },
  },
  {
    method: "get",
    path: "/accounts/months",
    access: "person",
    handle: async (c, d) => {
      const out = await booksPage(c, d, async (tx, b) => monthsOf(b.today, b.f.yearStart, await listPeriods(tx, b.w)));
      if (!out) return notFound(c);
      const { b, value } = out;
      return c.html(
        <BooksFrame b={b} title="Months">
          <Months months={value ?? []} canClose={b.role !== "viewer"} admin={b.role === "admin"} />
        </BooksFrame>,
      );
    },
  },
  {
    method: "post",
    path: "/accounts/months/close",
    access: "person",
    partOf: "/accounts",
    handle: (c, d) => change(c, d, async (tx, w) => (await closePeriod(tx, w, c.req.query("month") ?? ""), "/accounts/months")),
  },
  {
    method: "post",
    path: "/accounts/months/reopen",
    access: "person",
    partOf: "/accounts",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      return change(c, d, async (tx, w) => (await reopenPeriod(tx, w, c.req.query("month") ?? "", str(form.why)), "/accounts/months"));
    },
  },
  ...salesRoutes,
];
