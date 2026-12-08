// Journals (Bike 1's components/accounts/journals.tsx and journal.tsx, A2): the list, newest first; a journal being
// written, in the side panel; and a journal as it will always read, with Reverse for the books' posters.
import type { JournalItem, JournalView } from "../../books/reads.ts";
import { formatDate, type Formats } from "../../lib/format.ts";
import { Icon } from "../icons.tsx";
import { cn, inputClass } from "../kit.tsx";
import { CHECK, FOOT, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { amountText, BAR_INPUT, CELL_INPUT, Field, JOURNAL_KINDS, money, OUTLINED, PanelFoot, PRIMARY, Side, statusOf } from "./kit.tsx";

export function JournalList({ journals, f }: { journals: JournalItem[]; f: Formats }) {
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-5">
      <Grid label="Journals">
        <thead>
          <tr>
            <th class={CHECK} />
            <Head icon="hash">Number</Head>
            <Head icon="calendar">Date</Head>
            <Head icon="tag">Kind</Head>
            <Head icon="file-text">Memo</Head>
            <Head icon="coins" right>
              Amount
            </Head>
            <Head icon="circle-dot">Status</Head>
          </tr>
        </thead>
        <tbody>
          {journals.map((j) => (
            <tr class={ROW}>
              <td class={CHECK} />
              <td class="w-40">
                <a href={`/accounts/journals/${j.id}`} class="font-medium hover:underline">
                  {j.number ?? "Draft"}
                </a>
              </td>
              <td class="w-32">{formatDate(j.date, f)}</td>
              <td class="w-32">{JOURNAL_KINDS[j.kind] ?? j.kind}</td>
              <td class="max-w-[480px] truncate">{j.memo}</td>
              <td class="w-40 text-right tabular-nums">{money(j.amount, f)}</td>
              <td class={cn("w-28", j.status === "draft" && "text-muted")}>{statusOf(j)}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}

type Choice = { id: string; code: string; name: string };
type Line = { accountId: string; memo: string; debit: string; credit: string };
const blank = (): Line => ({ accountId: "", memo: "", debit: "", credit: "" });

// The running totals as you type (for show only; the kernel adds them up again when it posts).
const TOTALS = `{ debit: 0, credit: 0,
  totals() {
    const sum = (n) => [...this.$root.querySelectorAll('[name=' + n + ']')].reduce((a, i) => a + (parseFloat(i.value.replace(/[^0-9.]/g, '')) || 0), 0);
    this.debit = sum('debit'); this.credit = sum('credit');
  },
  addLine() {
    const body = this.$refs.lines, row = body.lastElementChild.cloneNode(true);
    row.querySelectorAll('input').forEach((i) => (i.value = ''));
    row.querySelector('select').selectedIndex = 0;
    body.appendChild(row);
  } }`;

// A journal being written: its date, memo and lines, each line one account and one side. Save draft keeps what's
// typed; Post is the kernel's to allow, so it says why when the sides differ.
export function JournalEditor({ journal, accounts, today, close, f }: { journal: JournalView | null; accounts: Choice[]; today: string; close: string; f: Formats }) {
  const lines: Line[] = journal?.lines.length
    ? journal.lines.map((l) => ({ accountId: l.accountId, memo: l.memo, debit: amountText(l.debit, f.currency), credit: amountText(l.credit, f.currency) }))
    : [blank(), blank()];
  return (
    <Side label={journal ? "Change draft journal" : "New journal"} close={close} width={760}>
      <form hx-post="/accounts/journals/save" hx-swap="none" class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 py-5" x-data={TOTALS} x-init="totals()" {...{ "@input": "totals()" }}>
        {journal ? <input type="hidden" name="id" value={journal.id} /> : null}
        <div class="flex gap-3">
          <div class="w-44 shrink-0">
            <Field label="Date">
              <input type="date" name="date" value={journal?.date ?? today} class={inputClass} />
            </Field>
          </div>
          <div class="flex-1">
            <Field label="Memo">
              <input name="memo" value={journal?.memo ?? ""} class={inputClass} autocomplete="off" />
            </Field>
          </div>
        </div>
        <div class="-mx-6">
          <Grid label="Journal lines" class="table-fixed">
            <thead>
              <tr>
                <th class={CHECK} />
                <Head icon="landmark">Account</Head>
                <Head icon="file-text">Memo</Head>
                <th class="w-32 !text-right">Debit</th>
                <th class="w-32 !text-right">Credit</th>
                <th class="w-10" />
              </tr>
            </thead>
            <tbody x-ref="lines">
              {lines.map((l) => (
                <tr class={ROW}>
                  <td class={CHECK} />
                  <td class="w-[240px]">
                    <select name="account" aria-label="Account" class={CELL_INPUT}>
                      <option value="">Pick an account</option>
                      {accounts.map((a) => (
                        <option value={a.id} selected={a.id === l.accountId}>
                          {a.code} · {a.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input name="lineMemo" aria-label="Line memo" value={l.memo} class={CELL_INPUT} autocomplete="off" />
                  </td>
                  <td>
                    <input name="debit" aria-label="Debit" inputmode="decimal" value={l.debit} class={cn(CELL_INPUT, "text-right tabular-nums")} autocomplete="off" />
                  </td>
                  <td>
                    <input name="credit" aria-label="Credit" inputmode="decimal" value={l.credit} class={cn(CELL_INPUT, "text-right tabular-nums")} autocomplete="off" />
                  </td>
                  <td class="!px-1 text-center">
                    <button type="button" aria-label="Remove line" class="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-icon hover:bg-fill" {...{ "@click": "$refs.lines.children.length > 2 && ($el.closest('tr').remove(), totals())" }}>
                      <Icon name="trash-2" size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr class={FOOT}>
                <td class={CHECK} />
                <td>
                  <button type="button" class="h-8 cursor-pointer text-[15px] text-primary-text hover:underline" {...{ "@click": "addLine()" }}>
                    Add a line
                  </button>
                </td>
                <td class="text-right text-danger" x-text="debit.toFixed(2) !== credit.toFixed(2) ? 'Difference ' + Math.abs(debit - credit).toLocaleString() : ''" />
                <td class="text-right font-medium text-ink tabular-nums" x-text="debit.toLocaleString()" />
                <td class="text-right font-medium text-ink tabular-nums" x-text="credit.toLocaleString()" />
                <td />
              </tr>
            </tfoot>
          </Grid>
        </div>
        <PanelFoot>
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={OUTLINED}>
            Save draft
          </button>
          <button type="button" class={PRIMARY} hx-post="/accounts/journals/post" hx-include="closest form" hx-swap="none">
            Post
          </button>
        </PanelFoot>
      </form>
    </Side>
  );
}

// The journal's own line under the top bar: its number, kind, date and status; links to the journal it reverses or
// that reverses it; and its actions.
export function JournalSheet({ journal, links, f, canPost, today }: { journal: JournalView; links: { reverses: string | null; reversedBy: string | null }; f: Formats; canPost: boolean; today: string }) {
  const total = (k: "debit" | "credit") => journal.lines.reduce((n, l) => n + l[k], 0);
  const draft = journal.status === "draft";
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-5" style={UNDER_TOOLBAR}>
      <div class={cn(TOOLBAR, "gap-2")}>
        <span class="flex-1 truncate pl-[35px] text-[15px] text-nav">
          <span class="font-medium text-ink">{journal.number ?? "Draft"}</span>
          <span class="text-muted">
            {" "}
            · {JOURNAL_KINDS[journal.kind] ?? journal.kind} · {formatDate(journal.date, f)} · {statusOf(journal)}
            {journal.postedBy ? ` by ${journal.postedBy}` : ""}
          </span>
          {links.reverses ? (
            <a href={`/accounts/journals/${journal.reverses}`} class="ml-2 text-primary-text hover:underline">
              Reverses {links.reverses}
            </a>
          ) : null}
          {links.reversedBy ? (
            <a href={`/accounts/journals/${journal.reversedBy}`} class="ml-2 text-primary-text hover:underline">
              Reversed by {links.reversedBy}
            </a>
          ) : null}
        </span>
        {canPost && draft ? (
          <>
            <button type="button" class={OUTLINED} hx-post={`/accounts/journals/delete?id=${journal.id}`} hx-swap="none" hx-confirm="Remove this draft?">
              Remove draft
            </button>
            <a href={`/accounts/journals/${journal.id}?edit=1`} class={OUTLINED}>
              Change
            </a>
            <button type="button" class={PRIMARY} hx-post="/accounts/journals/post" hx-vals={JSON.stringify({ id: journal.id })} hx-swap="none">
              Post
            </button>
          </>
        ) : null}
        {canPost && !draft && !journal.reversedBy && !journal.reverses ? <Reverse journal={journal} today={today} /> : null}
      </div>
      {journal.memo ? <div class="border-b border-line py-2.5 pl-10 text-[15px]">{journal.memo}</div> : null}
      <Grid label="Journal lines">
        <thead>
          <tr>
            <th class={CHECK} />
            <Head icon="landmark">Account</Head>
            <Head icon="file-text">Memo</Head>
            <Head icon="coins" right>
              Debit
            </Head>
            <Head icon="coins" right>
              Credit
            </Head>
          </tr>
        </thead>
        <tbody>
          {journal.lines.map((l) => (
            <tr class={ROW}>
              <td class={CHECK} />
              <td class="w-[360px]">
                <a href={`/accounts/a/${l.accountId}`} class="hover:underline">
                  {l.code} · {l.name}
                </a>
              </td>
              <td>{l.memo}</td>
              <td class="w-40 text-right tabular-nums">{money(l.debit, f, true)}</td>
              <td class="w-40 text-right tabular-nums">{money(l.credit, f, true)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr class={FOOT}>
            <td class={CHECK} />
            <td />
            <td />
            <td class="text-right font-medium text-ink tabular-nums">{money(total("debit"), f)}</td>
            <td class="text-right font-medium text-ink tabular-nums">{money(total("credit"), f)}</td>
          </tr>
        </tfoot>
      </Grid>
    </div>
  );
}

// Reverse asks for the date first, in a small form under the button.
function Reverse({ journal, today }: { journal: JournalView; today: string }) {
  return (
    <div class="relative" x-data="{ open: false }" {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
      <button type="button" class={OUTLINED} {...{ "@click": "open = !open", ":aria-expanded": "open" }}>
        Reverse
      </button>
      <form x-cloak x-show="open" hx-post={`/accounts/journals/reverse?id=${journal.id}`} hx-swap="none" aria-label={`Reverse ${journal.number}`} class="absolute top-full right-0 z-10 mt-1 flex w-[340px] flex-col gap-3 rounded-[8px] border border-line bg-white p-4 shadow-[0_4px_16px_rgba(15,23,43,.08)]">
        <p class="m-0 text-[14.5px] leading-normal text-nav">This posts a journal with every line on the other side. {journal.number} stays as it is.</p>
        <label class="flex items-center justify-between gap-2 text-[14.5px] text-nav">
          Date
          <input type="date" name="date" aria-label="Reversal date" value={today < journal.date ? journal.date : today} class={BAR_INPUT} />
        </label>
        <div class="flex justify-end gap-2">
          <button type="button" class={OUTLINED} {...{ "@click": "open = false" }}>
            Cancel
          </button>
          <button type="submit" class={PRIMARY}>
            Reverse
          </button>
        </div>
      </form>
    </div>
  );
}
