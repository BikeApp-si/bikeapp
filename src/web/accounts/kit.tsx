// The Accounts area's frame (Bike 1's books-frame and books-page, 0.7 A2): who may open its pages, the top bar with
// its pages as a segmented control, the not-started note, and the side panel its forms open in. Only admins and the
// books' people (accountants and viewers) see it; anyone else gets "not found", as if there were no such page. The
// kernel checks again in every read and write.
import type { Child } from "hono/jsx";
import { booksRoleOf, inBooks, S, type BooksRole, type Tx, type Who } from "../../books/access.ts";
import { decimalsOf, moneyText } from "../../books/money.ts";
import { startingPack } from "../../books/accounts.ts";
import { KernelError } from "../../kernel/company.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { dayIn, type Formats } from "../../lib/format.ts";
import { Icon, SystemIcon } from "../icons.tsx";
import { cn, Segmented, Shell, TopBar, type ShellProps } from "../kit.tsx";
import { NotFoundCard, shellFor } from "../pages/frame.tsx";
import { company, person, type Ctx, type Deps } from "../routes.ts";

export const OUTLINED = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-3 text-[14.5px] font-medium whitespace-nowrap text-ink hover:bg-page";
export const PRIMARY = "inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[14.5px] font-medium whitespace-nowrap text-white hover:bg-primary-hover";
export const BAR_INPUT = "h-8 rounded-[6px] border border-line bg-white px-2 text-[14.5px] text-ink outline-none focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]";
export const CELL_INPUT = "h-8 w-full rounded-[6px] border border-transparent bg-transparent px-1.5 text-[15px] outline-none hover:border-line focus:border-primary focus:bg-white focus:shadow-[0_0_0_3px_#DCEEFF]";

export const KIND_LABELS: Record<string, string> = { asset: "Asset", liability: "Liability", equity: "Equity", income: "Income", expense: "Expense" };
export const KIND_GROUPS: Record<string, string> = { asset: "Assets", liability: "Liabilities", equity: "Equity", income: "Income", expense: "Expenses" };
export const JOURNAL_KINDS: Record<string, string> = { journal: "Journal", invoice: "Invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note", receipt: "Receipt", payment: "Payment", year_close: "Year-end close" };

export const statusOf = (j: { status: string; reverses: string | null; reversedBy: string | null }) => (j.status === "draft" ? "Draft" : j.reversedBy ? "Reversed" : j.reverses ? "Reversal" : "Posted");

export const isId = (s: string | undefined): s is string => !!s && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// "₹1,500" in the company's currency and grouping; nothing for zero when blank is asked.
export const money = (minor: number, f: Formats, blank = false) => (blank && !minor ? "" : moneyText(minor, f.currency, f.grouping));

// A typed amount ("1,500.50", "₹1500") in minor units; 0 when empty; null when it isn't an amount in this currency.
export function parseAmount(text: string, currency: string): number | null {
  const t = text.replace(/[,\s]/g, "").replace(/^[^\d.]+/, "");
  if (!t) return 0;
  const m = /^(\d*)(?:\.(\d*))?$/.exec(t);
  if (!m || (!m[1] && !m[2])) return null;
  const d = decimalsOf(currency);
  const frac = m[2] ?? "";
  if (frac.length > d) return null;
  const n = Number((m[1] || "0") + frac.padEnd(d, "0"));
  return Number.isSafeInteger(n) ? n : null;
}

// Minor units as a typed amount again: "1500.5" for 150050 paise; nothing for zero.
export function amountText(minor: number, currency: string): string {
  if (!minor) return "";
  const d = decimalsOf(currency);
  return d ? (minor / 10 ** d).toFixed(d).replace(/\.?0+$/, "") : String(minor);
}

export type Books = { w: Who; role: BooksRole; started: boolean; today: string; f: Formats; shell: ShellProps; chartName: string };

export const whoOf = (c: Ctx, d: Deps): Who => ({ company: company(c).address, person: person(c).id, now: d.now() });

// A page of the Accounts area, read in one transaction as this person. null: not theirs to see, or nothing there.
// fn runs only once the books have started; it returns null for a page that isn't there.
export async function booksPage<T>(c: Ctx, d: Deps, fn: (tx: Tx, b: Books) => Promise<T | null>): Promise<{ b: Books; value: T | null } | null> {
  const shell = await shellFor(c, d);
  const out = await inBooks(d.sql, whoOf(c, d), async (tx, w) => {
    const role = await booksRoleOf(tx, w);
    if (!role) return null;
    const [any] = await tx.unsafe(`select 1 from ${S(w)}.book_accounts limit 1`);
    const b: Books = { w, role, started: !!any, today: dayIn(d.now(), company(c).timeZone), f: await companyFormats(tx, w.company), shell, chartName: any ? "" : (await startingPack(tx, w)).chartName };
    if (!b.started) return { b, value: null };
    const value = await fn(tx, b);
    return value === null ? null : { b, value };
  });
  return out;
}

export const notFound = (c: Ctx) => c.html(<NotFoundCard home={{ href: "/home", label: "Go to Home" }} />, 404);

// A change from one of the area's forms: the kernel's refusal in words (400, shown in the page's bar), or the page to
// go to next (HTMX follows HX-Redirect).
export async function change(c: Ctx, d: Deps, fn: (tx: Tx, w: Who) => Promise<string>): Promise<Response> {
  try {
    const to = await inBooks(d.sql, whoOf(c, d), fn);
    return (c.header("HX-Redirect", to), c.body(null, 200));
  } catch (e) {
    if (e instanceof KernelError) return c.text(e.errors.join(" "), 400);
    throw e;
  }
}

const TABS = [
  { label: "Sales", href: "/accounts/sales", on: (p: string) => p.startsWith("/accounts/sales") },
  { label: "Purchases", href: "/accounts/purchases", on: (p: string) => p.startsWith("/accounts/purchases") },
  { label: "Chart of accounts", href: "/accounts", on: (p: string) => p === "/accounts" || p.startsWith("/accounts/a/") },
  { label: "Journals", href: "/accounts/journals", on: (p: string) => p.startsWith("/accounts/journals") },
  { label: "Statements", href: "/accounts/statements", on: (p: string) => p.startsWith("/accounts/statements") },
  { label: "Months", href: "/accounts/months", on: (p: string) => p.startsWith("/accounts/months") },
  { label: "Setup", href: "/accounts/setup", on: (p: string) => p.startsWith("/accounts/setup") },
];

// The frame of every Accounts page: the top bar with the pages and the page's own actions, then the page, or before
// the books start, the note that starts them.
export function BooksFrame({ b, title, actions, children }: { b: Books; title: string; actions?: Child; children?: Child }) {
  const path = b.shell.path;
  return (
    <Shell shell={b.shell} title={title}>
      <div class="relative flex min-h-0 flex-1 flex-col">
        <TopBar title="Accounts" icon={<SystemIcon page="accounts" />}>
          {b.started ? (
            <>
              {actions}
              <Segmented label="Accounts" items={TABS.map((t) => ({ label: t.label, href: t.href, active: t.on(path) }))} />
            </>
          ) : null}
        </TopBar>
        {b.started ? children : <NotStarted admin={b.role === "admin"} chart={b.chartName} />}
      </div>
    </Shell>
  );
}

// Before the books start: an admin starts them with the country's chart of accounts; anyone else waits for one.
function NotStarted({ admin, chart }: { admin: boolean; chart: string }) {
  return (
    <div class="mx-auto mt-24 flex max-w-[440px] flex-col items-center gap-3 text-center">
      <h2 class="m-0 text-[20px] font-semibold text-ink">The books haven't started</h2>
      <p class="m-0 text-[15px] leading-normal text-muted">{admin ? `They start with ${chart}, which you can change.` : "An admin starts them."}</p>
      {admin ? (
        <button type="button" class={PRIMARY} hx-post="/accounts/start" hx-swap="none">
          Start the books
        </button>
      ) : null}
    </div>
  );
}

// A side panel over the page's right edge, full height, a straight line on its left (people.tsx's).
export function Side({ label, close, width = 560, children }: { label: string; close: string; width?: number; children?: Child }) {
  return (
    <aside role="dialog" aria-label={label} style={`width:${width}px`} class="absolute inset-y-0 right-0 z-20 flex flex-col border-l border-line bg-white">
      <div class="flex h-14 shrink-0 items-center gap-1 border-b border-line pr-3 pl-6">
        <span class="flex-1 text-[15px] font-medium text-ink">{label}</span>
        <a href={close} aria-label="Close" class="inline-flex size-8 items-center justify-center rounded-[6px] text-icon hover:bg-fill">
          <Icon name="x" size={16} />
        </a>
      </div>
      {children}
    </aside>
  );
}

export function Field({ label, children }: { label: string; children?: Child }) {
  return (
    <label class="flex flex-col gap-1.5 text-[14.5px]">
      <span class="font-medium text-ink">{label}</span>
      {children}
    </label>
  );
}

// The line of a panel's buttons, at its foot.
export const PanelFoot = ({ children, class: extra }: { children?: Child; class?: string }) => <div class={cn("mt-auto flex justify-end gap-2 border-t border-line pt-4", extra)}>{children}</div>;
