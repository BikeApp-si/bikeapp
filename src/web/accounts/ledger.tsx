// An account's ledger (Bike 1's components/accounts/ledger.tsx, A2): the balance before the span, every posted line in
// it with the balance after it, and the balance at its end, on the account's own side. The span is in the address
// (From and To), so a ledger can be shared.
import type { LedgerLine } from "../../books/reads.ts";
import { formatDate, type Formats } from "../../lib/format.ts";
import { cn } from "../kit.tsx";
import { CHECK, FOOT, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { BAR_INPUT, KIND_LABELS, money } from "./kit.tsx";

export type LedgerData = {
  account: { id: string; code: string; name: string; kind: string; grp: string; active: boolean };
  opening: number;
  closing: number;
  lines: LedgerLine[];
};

export function Ledger({ ledger, from, to, f }: { ledger: LedgerData; from: string; to: string; f: Formats }) {
  const a = ledger.account;
  const total = (k: "debit" | "credit") => ledger.lines.reduce((n, l) => n + l[k], 0);
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-5" style={UNDER_TOOLBAR}>
      <form class={cn(TOOLBAR, "gap-3")} method="get" action={`/accounts/a/${a.id}`} x-data {...{ "@change": "$el.submit()" }}>
        <span class="flex-1 truncate pl-[35px] text-[15px] text-nav">
          <span class="font-medium text-ink">
            {a.code} · {a.name}
          </span>
          <span class="text-muted">
            {" "}
            · {KIND_LABELS[a.kind]} · {a.grp}
            {a.active ? "" : " · Put away"}
          </span>
        </span>
        <label class="flex items-center gap-1.5 text-[14.5px] text-muted">
          From
          <input type="date" name="from" aria-label="From" value={from} class={BAR_INPUT} />
        </label>
        <label class="flex items-center gap-1.5 text-[14.5px] text-muted">
          To
          <input type="date" name="to" aria-label="To" value={to} class={BAR_INPUT} />
        </label>
      </form>
      <Grid label={`${a.name} ledger`}>
        <thead>
          <tr>
            <th class={CHECK} />
            <Head icon="calendar">Date</Head>
            <Head icon="hash">Number</Head>
            <Head icon="file-text">Memo</Head>
            <Head icon="coins" right>
              Debit
            </Head>
            <Head icon="coins" right>
              Credit
            </Head>
            <Head icon="coins" right>
              Balance
            </Head>
          </tr>
        </thead>
        <tbody>
          <tr class={ROW}>
            <td class={CHECK} />
            <td class="w-32">{formatDate(from, f)}</td>
            <td class="w-40" />
            <td class="text-muted">Opening balance</td>
            <td class="w-36" />
            <td class="w-36" />
            <td class="w-40 text-right tabular-nums">{money(ledger.opening, f)}</td>
          </tr>
          {ledger.lines.map((l) => (
            <tr class={ROW}>
              <td class={CHECK} />
              <td>{formatDate(l.date, f)}</td>
              <td>
                <a href={`/accounts/journals/${l.journalId}`} class="text-primary-text hover:underline">
                  {l.number}
                </a>
              </td>
              <td class="max-w-[420px] truncate">{l.memo}</td>
              <td class="text-right tabular-nums">{money(l.debit, f, true)}</td>
              <td class="text-right tabular-nums">{money(l.credit, f, true)}</td>
              <td class="text-right tabular-nums">{money(l.balance, f)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr class={FOOT}>
            <td class={CHECK} />
            <td>{formatDate(to, f)}</td>
            <td />
            <td>Closing balance</td>
            <td class="text-right tabular-nums">{money(total("debit"), f, true)}</td>
            <td class="text-right tabular-nums">{money(total("credit"), f, true)}</td>
            <td class="text-right font-medium text-ink tabular-nums">{money(ledger.closing, f)}</td>
          </tr>
        </tfoot>
      </Grid>
    </div>
  );
}
