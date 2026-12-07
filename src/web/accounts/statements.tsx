// Statements (Bike 1's components/accounts/statement-view.tsx and its accounts/statements pages, 0.7 A5): the trial
// balance, profit and loss, balance sheet, the tax returns' figures and what was withheld, each as the tables the
// kernel works out (src/books/statement-tables.ts), for a span or on a day, with each table as CSV. An admin closes a
// finished year here, carrying its profit to reserves. The span is in the address, so a statement can be shared.
import { inBooks } from "../../books/access.ts";
import { isDay, yearLabel, yearOf, yearSpan } from "../../books/dates.ts";
import { booksSetup } from "../../books/setup.ts";
import { ON_A_DAY, statementNames, statementTables, toCsv, type Column, type Statement, type Table } from "../../books/statement-tables.ts";
import { closedYears, closeYear } from "../../books/statements.ts";
import { KernelError } from "../../kernel/company.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { formatDate, formatNumber, type Formats } from "../../lib/format.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { CHECK, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import type { Ctx, Deps, RouteDef } from "../routes.ts";
import { BAR_INPUT, BooksFrame, booksPage, change, money, notFound, OUTLINED, whoOf, type Books } from "./kit.tsx";

type Span = { from: string; to: string };
type LastYear = { year: number; label: string; closed: boolean } | null;

// Unless the address says: the tax returns for last month (the return being prepared), everything else for this
// financial year to today.
function spanOf(which: string, q: { from?: string; to?: string }, b: Books): Span {
  if (which === "tax" && !isDay(q.to)) {
    const first = new Date(`${b.today.slice(0, 7)}-01T00:00:00Z`);
    const to = new Date(first.getTime() - 86_400_000).toISOString().slice(0, 10);
    return { from: `${to.slice(0, 7)}-01`, to };
  }
  const to = isDay(q.to) ? q.to : b.today;
  const from = isDay(q.from) && q.from <= to ? q.from : yearSpan(yearOf(to, b.f.yearStart), b.f.yearStart).from;
  return { from, to };
}

function cellText(c: string | number | null, col: Column, f: Formats) {
  if (c === null) return "";
  if (col.kind === "money") return money(Number(c), f);
  if (col.kind === "rate") return `${Number(c) / 100}%`;
  if (col.kind === "number") return formatNumber(Number(c), f);
  if (col.kind === "date") return formatDate(String(c), f);
  return String(c);
}

const NAV = "rounded-[6px] px-2 py-1 text-[14.5px] hover:bg-active-nav";

function StatementView({ which, names, tables, span, lastYear, f }: { which: Statement; names: { id: Statement; label: string }[]; tables: Table[]; span: Span; lastYear: LastYear; f: Formats }) {
  const q = `from=${span.from}&to=${span.to}`;
  const onADay = ON_A_DAY.includes(which);
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-8" style={UNDER_TOOLBAR}>
      <div class={cn(TOOLBAR, "gap-2")}>
        <nav aria-label="Statements" class="flex flex-1 items-center gap-0.5 pl-[27px]">
          {names.map((n) => (
            <a href={`/accounts/statements/${n.id}?${q}`} {...(n.id === which ? { "aria-current": "page" } : {})} class={cn(NAV, n.id === which ? "font-medium text-ink" : "text-muted hover:text-ink")}>
              {n.label}
            </a>
          ))}
        </nav>
        <form class="flex items-center gap-3" method="get" action={`/accounts/statements/${which}`} x-data {...{ "@change": "$el.submit()" }}>
          {onADay ? (
            <>
              <input type="hidden" name="from" value={span.from} />
              <label class="flex items-center gap-1.5 text-[14.5px] text-muted">
                As of
                <input type="date" name="to" aria-label="As of" value={span.to} class={BAR_INPUT} />
              </label>
            </>
          ) : (
            <>
              <label class="flex items-center gap-1.5 text-[14.5px] text-muted">
                From
                <input type="date" name="from" aria-label="From" value={span.from} class={BAR_INPUT} />
              </label>
              <label class="flex items-center gap-1.5 text-[14.5px] text-muted">
                To
                <input type="date" name="to" aria-label="To" value={span.to} class={BAR_INPUT} />
              </label>
            </>
          )}
        </form>
      </div>
      {lastYear ? (
        <div class="flex items-center gap-3 px-10 pt-4 text-[15px]">
          <span class="text-nav">{lastYear.closed ? `The year ${lastYear.label} is closed: its profit is in reserves.` : `The year ${lastYear.label} has ended.`}</span>
          {lastYear.closed ? null : (
            <button type="button" class={cn(OUTLINED, "h-7 px-2.5")} hx-post={`/accounts/statements/close-year?year=${lastYear.year}`} hx-swap="none">
              Close the year {lastYear.label}
            </button>
          )}
        </div>
      ) : null}
      <div class="flex flex-col gap-6">
        {tables.map((t, i) => (
          <section>
            <div class="flex items-center gap-3 px-10 pt-4 pb-2">
              <h2 class="m-0 flex-1 text-[15px] font-semibold text-ink">{t.title}</h2>
              <a href={`/accounts/statements/${which}/csv?${q}&table=${i}`} class={cn(OUTLINED, "h-7 px-2.5")} aria-label={`${t.title} as CSV`}>
                <Icon name="download" size={14} />
                CSV
              </a>
            </div>
            <Grid label={t.title}>
              <thead>
                <tr>
                  <th class={CHECK} />
                  {t.columns.map((c) => (
                    <Head right={!!c.kind && c.kind !== "date"}>{c.label}</Head>
                  ))}
                </tr>
              </thead>
              <tbody>
                {t.rows.length ? (
                  t.rows.map((r) => (
                    <tr class={cn(ROW, r.strong && "font-semibold")}>
                      <td class={CHECK} />
                      {r.cells.map((c, j) => {
                        const col = t.columns[j]!;
                        const indent = j === 0 && r.indent ? r.indent : 0;
                        return (
                          <td class={cn(col.kind && col.kind !== "date" && "text-right tabular-nums", indent > 0 && "text-nav")} style={indent ? `padding-left:${indent * 20}px` : undefined}>
                            {cellText(c, col, f)}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                ) : (
                  <tr class={ROW}>
                    <td class={CHECK} />
                    <td colspan={t.columns.length} class="text-muted">
                      Nothing in this span.
                    </td>
                  </tr>
                )}
              </tbody>
            </Grid>
          </section>
        ))}
      </div>
    </div>
  );
}

async function statementPage(c: Ctx, d: Deps, which: string) {
  const out = await booksPage(c, d, async (tx, b) => {
    const names = statementNames((await booksSetup(tx, b.w)).packed);
    if (!names.some((n) => n.id === which)) return null;
    const span = spanOf(which, { from: c.req.query("from"), to: c.req.query("to") }, b);
    const tables = await statementTables(tx, b.w, which, span);
    const year = yearOf(b.today, b.f.yearStart) - 1;
    const lastYear: LastYear = b.role === "admin" ? { year, label: yearLabel(year, b.f.yearStart), closed: (await closedYears(tx, b.w)).includes(year) } : null;
    return { names, span, tables, lastYear };
  });
  if (!out) return notFound(c);
  const { b, value } = out;
  return c.html(
    <BooksFrame b={b} title={value?.names.find((n) => n.id === which)?.label ?? "Statements"}>
      {value ? <StatementView which={which as Statement} {...value} f={b.f} /> : null}
    </BooksFrame>,
  );
}

// "GSTR-1 · B2B invoices 2026-04-01 to 2026-04-30.csv", with a plain-letters name for browsers that want one.
function csvResponse(c: Ctx, name: string, body: string) {
  const plain = name.replace(/[^\x20-\x7e]/g, "-").replace(/"/g, "");
  return c.body(body, 200, { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}` });
}

export const statementRoutes: RouteDef[] = [
  { method: "get", path: "/accounts/statements", access: "person", handle: (c, d) => statementPage(c, d, "profit-and-loss") },
  { method: "get", path: "/accounts/statements/:which", access: "person", handle: (c, d) => statementPage(c, d, c.req.param("which") ?? "") },
  {
    method: "get",
    path: "/accounts/statements/:which/csv",
    access: "person",
    partOf: "/accounts/statements",
    // Anyone who may see the books; anyone else, or a statement or span that isn't one, gets "not found".
    handle: async (c, d) => {
      const which = c.req.param("which") ?? "";
      const span = { from: c.req.query("from") ?? "", to: c.req.query("to") ?? "" };
      try {
        const { tables, currency, label } = await inBooks(d.sql, whoOf(c, d), async (tx, w) => {
          const tables = await statementTables(tx, w, which, span);
          return { tables, currency: (await companyFormats(tx, w.company)).currency, label: statementNames((await booksSetup(tx, w)).packed).find((n) => n.id === which)!.label };
        });
        const n = c.req.query("table");
        const one = n !== undefined && /^\d+$/.test(n) ? tables[Number(n)] : undefined;
        if (n !== undefined && !one) return notFound(c);
        const when = ON_A_DAY.includes(which as Statement) ? `on ${span.to}` : `${span.from} to ${span.to}`;
        return csvResponse(c, `${one?.title ?? label} ${when}.csv`, toCsv(one ? [one] : tables, currency));
      } catch (e) {
        if (e instanceof KernelError) return notFound(c);
        throw e;
      }
    },
  },
  {
    method: "post",
    path: "/accounts/statements/close-year",
    access: "person",
    partOf: "/accounts/statements",
    // Admins only (the kernel checks); then the balance sheet on the year's last day, its profit in reserves.
    handle: (c, d) =>
      change(c, d, async (tx, w) => {
        const year = Number(c.req.query("year") ?? "");
        await closeYear(tx, w, year);
        return `/accounts/statements/balance-sheet?to=${yearSpan(year, (await companyFormats(tx, w.company)).yearStart).to}`;
      }),
  },
];
