// Receipts or payments (Bike 1's components/accounts/payments.tsx, A3 and A4): the list, newest first, with what each
// brought, what the customer withheld and what it settled; Reverse for the books' posters. Record receipt opens the side
// panel: who, when, into or out of which account, how much, and what it settles, the oldest open ones filled in first.
import type { PaymentView } from "../../books/payments.ts";
import { formatDate } from "../../lib/format.ts";
import { cn, inputClass } from "../kit.tsx";
import { CHECK, Grid, Head, ROW } from "../table/grid.tsx";
import { amountText, Field, OUTLINED, PanelFoot, PRIMARY, Side } from "./kit.tsx";
import { cash, type Look } from "./look.ts";
import type { SideWords } from "./side.ts";

export type OpenDoc = { id: string; number: string; date: string; open: number; currency: string };
type Choice = { id: string; label: string };

export function PaymentList({ s, payments, canPost, look }: { s: SideWords; payments: PaymentView[]; canPost: boolean; look: Look }) {
  const f = look.f;
  const withheld = s.name === "sales" && look.withholding;
  return (
    <Grid label={s.Pays}>
      <thead>
        <tr>
          <th class={CHECK} />
          <Head icon="calendar">Date</Head>
          <Head icon="hash">Number</Head>
          <Head icon="user">{s.Party}</Head>
          <Head icon="landmark">Account</Head>
          <Head icon="coins" right>
            Amount
          </Head>
          {withheld ? (
            <Head icon="coins" right>
              {look.withholding!.name}
            </Head>
          ) : null}
          <Head icon="link-2">Settles</Head>
          <Head icon="circle-dot">Status</Head>
        </tr>
      </thead>
      <tbody>
        {payments.map((p) => (
          <tr class={cn(ROW, p.reversed && "text-muted")}>
            <td class={CHECK} />
            <td class="w-32">{formatDate(p.date, f)}</td>
            <td class="w-40 font-medium">{p.number}</td>
            <td>{p.partyName}</td>
            <td class="w-40">{p.accountName}</td>
            <td class="w-36 text-right tabular-nums">{cash(p.amount, p.currency, f)}</td>
            {withheld ? <td class="w-28 text-right tabular-nums">{p.withheld ? cash(p.withheld, p.currency, f) : ""}</td> : null}
            <td class="max-w-[260px] truncate">{p.settled.map((x) => x.number).join(", ")}</td>
            <td class="w-36">
              {p.reversed ? (
                "Reversed"
              ) : canPost ? (
                <button type="button" class={cn(OUTLINED, "h-7 px-2.5")} hx-post={`${s.base}/payments/reverse?id=${p.id}`} hx-swap="none" hx-confirm={`Reverse ${p.number}? What it settled is open again.`}>
                  Reverse
                </button>
              ) : (
                "Posted"
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </Grid>
  );
}

// The oldest open ones first, up to what the receipt brings (for show; the kernel checks each again).
const FILL = `{ fill() {
    const num = (n) => parseFloat((this.$root.querySelector('[name=' + n + ']')?.value || '').replace(/[^0-9.]/g, '')) || 0;
    let left = num('amount') + num('withheld');
    this.$root.querySelectorAll('[data-open]').forEach((i) => {
      const take = Math.min(left, parseFloat(i.dataset.open));
      i.value = take > 0 ? String(Math.round(take * 1000) / 1000) : '';
      left -= Math.max(take, 0);
    });
  } }`;

export function PaymentPanel(props: { s: SideWords; parties: Choice[]; accounts: Choice[]; partyId: string | null; openDocs: OpenDoc[]; foreign: string | null; today: string; look: Look; close: string }) {
  const { s, parties, accounts, look, close } = props;
  const sales = s.name === "sales";
  return (
    <Side label={s.record} close={close}>
      <form hx-post={`${s.base}/payments/record`} hx-swap="none" class="flex flex-1 flex-col gap-4 overflow-auto px-6 py-5" x-data={FILL} {...{ "@htmx:after-settle": "fill()" }}>
        <Field label={s.Party}>
          <select name="party" class={inputClass} hx-get={`${s.base}/payments/open`} hx-trigger="change" hx-target="#settles" hx-swap="innerHTML" hx-include="this">
            <option value="">Pick a {s.party}</option>
            {parties.map((p) => (
              <option value={p.id} selected={p.id === props.partyId}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <div class="flex gap-3">
          <div class="flex-1">
            <Field label="Date">
              <input type="date" name="date" value={props.today} class={inputClass} />
            </Field>
          </div>
          <div class="flex-1">
            <Field label={sales ? "Into" : "From"}>
              <select name="account" class={inputClass}>
                {accounts.map((a) => (
                  <option value={a.id}>{a.label}</option>
                ))}
              </select>
            </Field>
          </div>
        </div>
        <div class="flex gap-3">
          <div class="flex-1">
            <Field label="Amount">
              <input name="amount" inputmode="decimal" class={cn(inputClass, "text-right tabular-nums")} autocomplete="off" {...{ "@input": "fill()" }} />
            </Field>
          </div>
          {sales && look.withholding ? (
            <div class="flex-1">
              <Field label={`${look.withholding.name} deducted`}>
                <input name="withheld" inputmode="decimal" class={cn(inputClass, "text-right tabular-nums")} autocomplete="off" {...{ "@input": "fill()" }} />
              </Field>
            </div>
          ) : null}
        </div>
        <Field label="Memo">
          <input name="memo" class={inputClass} autocomplete="off" />
        </Field>
        <div id="settles" class="flex flex-col gap-4">
          <Settles openDocs={props.openDocs} foreign={props.foreign} look={look} />
        </div>
        <PanelFoot>
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={PRIMARY}>
            Record
          </button>
        </PanelFoot>
      </form>
    </Side>
  );
}

// What the chosen party has open, each with what this settles on it; and the day's rate when the party is in another
// currency than the company's.
export function Settles({ openDocs, foreign, look }: { openDocs: OpenDoc[]; foreign: string | null; look: Look }) {
  return (
    <>
      {foreign ? (
        <Field label={`${look.currency} for one ${foreign}`}>
          <input name="rate" inputmode="decimal" placeholder="83.25" class={cn(inputClass, "text-right tabular-nums")} autocomplete="off" />
        </Field>
      ) : null}
      {openDocs.length ? (
        <div class="rounded-[8px] border border-line px-3 py-1" aria-label="Settles">
          {openDocs.map((d, i) => (
            <div class={cn("flex items-center gap-3 py-1.5 text-[15px]", i < openDocs.length - 1 && "border-b border-fill")}>
              <input type="hidden" name="doc" value={d.id} />
              <span class="w-40 font-medium">{d.number}</span>
              <span class="flex-1 text-muted">{cash(d.open, d.currency, look.f)} open</span>
              <input name="settle" aria-label={`Settle ${d.number}`} inputmode="decimal" data-open={amountText(d.open, d.currency) || "0"} class={cn(inputClass, "h-8 w-32 text-right tabular-nums")} autocomplete="off" />
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
