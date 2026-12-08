// Months (Bike 1's components/accounts/months.tsx, A2): each month of the financial year so far, and any other with
// journals or ever closed, open or closed, newest first. An accountant or admin closes one once its drafts are posted
// or removed; only an admin reopens one, and says why (it goes in the Audit log).
import { CHECK, Grid, Head, ROW } from "../table/grid.tsx";
import { BAR_INPUT, OUTLINED, PRIMARY } from "./kit.tsx";

export type MonthRow = { month: string; closed: boolean };

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const longName = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

export function Months({ months, canClose, admin }: { months: MonthRow[]; canClose: boolean; admin: boolean }) {
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-5">
      <Grid label="Months">
        <thead>
          <tr>
            <th class={CHECK} />
            <Head icon="calendar">Month</Head>
            <Head icon="circle-dot">Status</Head>
            <th class="w-[420px]" />
          </tr>
        </thead>
        <tbody>
          {months.map((m) => (
            <tr class={ROW}>
              <td class={CHECK} />
              <td class="font-medium">
                {longName(m.month)}
              </td>
              <td class={m.closed ? "text-muted" : ""}>{m.closed ? "Closed" : "Open"}</td>
              <td class="text-right">
                {!m.closed && canClose ? (
                  <button type="button" class={OUTLINED} hx-post={`/accounts/months/close?month=${m.month}`} hx-swap="none">
                    Close {MONTHS[Number(m.month.slice(5, 7)) - 1]}
                  </button>
                ) : m.closed && admin ? (
                  <div x-data="{ asking: false }" class="inline-flex items-center gap-2">
                    <button type="button" x-show="!asking" class={OUTLINED} {...{ "@click": "asking = true; $nextTick(() => $refs.why.focus())" }}>
                      Reopen
                    </button>
                    <form x-cloak x-show="asking" hx-post={`/accounts/months/reopen?month=${m.month}`} hx-swap="none" class="inline-flex items-center gap-2">
                      <input name="why" x-ref="why" aria-label="Why" placeholder="Why reopen it?" class={`${BAR_INPUT} w-56`} autocomplete="off" />
                      <button type="button" class={OUTLINED} {...{ "@click": "asking = false" }}>
                        Cancel
                      </button>
                      <button type="submit" class={PRIMARY}>
                        Reopen
                      </button>
                    </form>
                  </div>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}
