// The chart of accounts (Bike 1's components/accounts/chart.tsx, A2): every account by code under its kind, with its
// heading and its balance today on its own side. An account put away stays listed, muted, so old entries still read.
// Add account opens in the side panel, for accountants and admins.
import type { Account } from "../../books/accounts.ts";
import type { Formats } from "../../lib/format.ts";
import { cn, inputClass } from "../kit.tsx";
import { CHECK, Grid, Head, ROW } from "../table/grid.tsx";
import { Field, KIND_GROUPS, KIND_LABELS, money, PanelFoot, OUTLINED, PRIMARY, Side } from "./kit.tsx";

export type ChartRow = Account & { balance: number };

export function Chart({ accounts, f }: { accounts: ChartRow[]; f: Formats }) {
  const kinds = Object.keys(KIND_GROUPS).filter((k) => accounts.some((a) => a.kind === k));
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-5">
      <Grid label="Chart of accounts">
        <thead>
          <tr>
            <th class={CHECK} />
            <Head icon="hash">Code</Head>
            <Head icon="type">Name</Head>
            <Head icon="folder-tree">Heading</Head>
            <Head icon="coins" right>
              Balance
            </Head>
          </tr>
        </thead>
        {kinds.map((k) => (
          <tbody aria-label={KIND_GROUPS[k]}>
            <tr class="bg-white">
              <td class={CHECK} />
              <td colspan={4} class="text-[14.5px] font-medium text-muted">
                {KIND_GROUPS[k]}
              </td>
            </tr>
            {accounts
              .filter((a) => a.kind === k)
              .map((a) => (
                <tr class={cn(ROW, !a.active && "text-muted")}>
                  <td class={CHECK} />
                  <td class="w-24 tabular-nums">{a.code}</td>
                  <td>
                    <a href={`/accounts/a/${a.id}`} class="font-medium hover:underline">
                      {a.name}
                    </a>
                    {a.active ? null : <span class="ml-2 text-[14px] text-muted">Put away</span>}
                  </td>
                  <td class="text-nav">{a.grp}</td>
                  <td class="w-44 text-right tabular-nums">{money(a.balance, f, true)}</td>
                </tr>
              ))}
          </tbody>
        ))}
      </Grid>
    </div>
  );
}

// Add account: a code, a name, its kind and its heading (the headings already used are offered).
export function AddAccount({ headings, close }: { headings: string[]; close: string }) {
  return (
    <Side label="Add account" close={close}>
      <form hx-post="/accounts/add" hx-swap="none" class="flex flex-1 flex-col gap-4 overflow-auto px-6 py-5">
        <Field label="Code">
          <input name="code" class={inputClass} autofocus autocomplete="off" />
        </Field>
        <Field label="Name">
          <input name="name" class={inputClass} autocomplete="off" />
        </Field>
        <Field label="Kind">
          <select name="kind" class={inputClass}>
            {Object.entries(KIND_LABELS).map(([id, label]) => (
              <option value={id} selected={id === "expense"}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Heading">
          <input name="grp" list="book-headings" class={inputClass} autocomplete="off" />
        </Field>
        <datalist id="book-headings">
          {headings.map((h) => (
            <option value={h} />
          ))}
        </datalist>
        <PanelFoot>
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={PRIMARY}>
            Add
          </button>
        </PanelFoot>
      </form>
    </Side>
  );
}
