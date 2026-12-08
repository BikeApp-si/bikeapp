// Invoices and credit notes, bills and debit notes (Bike 1's components/accounts/documents.tsx, document-editor.tsx,
// document-sheet.tsx and side-bar.tsx, A3 and A4): Sales' and Purchases' own line, the list, a document being written
// in the side panel with its tax worked out by the kernel's own arithmetic as you type, and a document as it will
// always read, with its parts of the tax, what settled it and the notes against it.
import type { Child } from "hono/jsx";
import type { DocumentView } from "../../books/documents.ts";
import type { Where } from "../../books/tax.ts";
import { formatDate } from "../../lib/format.ts";
import { currencyChoices } from "../../lib/places.ts";
import { Icon } from "../icons.tsx";
import { cn, inputClass } from "../kit.tsx";
import { CHECK, FOOT, Grid, Head, ROW, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { amountText, CELL_INPUT, Field, OUTLINED, PanelFoot, PRIMARY, Side } from "./kit.tsx";
import { cash, regionLabel, type Look } from "./look.ts";
import type { SideWords } from "./side.ts";

// Sales' and Purchases' own line: Invoices · Customers · Receipts, the one you're on in ink, and the page's actions.
export function SideBar({ s, path, children }: { s: SideWords; path: string; children?: Child }) {
  const items = [
    { label: s.Docs, href: s.base, on: !path.startsWith(`${s.base}/parties`) && !path.startsWith(`${s.base}/payments`) },
    { label: s.Parties, href: `${s.base}/parties`, on: path.startsWith(`${s.base}/parties`) },
    { label: s.Pays, href: `${s.base}/payments`, on: path.startsWith(`${s.base}/payments`) },
  ];
  return (
    <div class={TOOLBAR}>
      <nav aria-label={s.name === "sales" ? "Sales" : "Purchases"} class="flex items-center gap-0.5 pl-[27px]">
        {items.map((i) => (
          <a href={i.href} {...(i.on ? { "aria-current": "page" } : {})} class={cn("rounded-[6px] px-2 py-1 text-[14.5px] hover:bg-active-nav", i.on ? "font-medium text-ink" : "text-muted hover:text-ink")}>
            {i.label}
          </a>
        ))}
      </nav>
      <div class="ml-auto flex items-center gap-2">{children}</div>
    </div>
  );
}

export function docStatus(d: Pick<DocumentView, "status" | "open" | "total" | "withheld" | "kind">) {
  if (d.status === "draft") return "Draft";
  if (d.open === null) return "Posted";
  if (d.open <= 0) return d.kind === "invoice" ? "Paid" : "Settled";
  return d.open < d.total - d.withheld ? "Part paid" : "Open";
}

export function DocumentList({ s, documents, look }: { s: SideWords; documents: DocumentView[]; look: Look }) {
  const f = look.f;
  return (
    <Grid label={s.Docs}>
      <thead>
        <tr>
          <th class={CHECK} />
          <Head icon="calendar">Date</Head>
          <Head icon="hash">Number</Head>
          <Head icon="tag">Kind</Head>
          <Head icon="user">{s.Party}</Head>
          <Head icon="coins" right>
            Total
          </Head>
          <Head icon="coins" right>
            Open
          </Head>
          <Head icon="circle-dot">Status</Head>
        </tr>
      </thead>
      <tbody>
        {documents.map((d) => (
          <tr class={ROW}>
            <td class={CHECK} />
            <td class="w-32">{formatDate(d.date, f)}</td>
            <td class="w-48">
              <a href={`${s.base}/${d.id}`} class="font-medium hover:underline">
                {d.number ?? "Draft"}
              </a>
              {d.partyRef ? <span class="ml-1.5 text-muted">{d.partyRef}</span> : null}
            </td>
            <td class="w-32">{d.kind === s.doc ? s.Doc : s.Note}</td>
            <td>{d.partyName}</td>
            <td class="w-36 text-right tabular-nums">{cash(d.kind === s.doc ? d.total : -d.total, d.currency, f)}</td>
            <td class="w-36 text-right tabular-nums">{d.open ? cash(d.open, d.currency, f) : ""}</td>
            <td class={cn("w-28", d.status === "draft" && "text-muted")}>{docStatus(d)}</td>
          </tr>
        ))}
      </tbody>
    </Grid>
  );
}

export type PartyChoice = { id: string; name: string; currency: string; withholdingSection: string };
export type Choice = { id: string; label: string };
export type EditorLine = { description: string; itemCode: string; quantity: string; unit: string; price: number; taxRate: number; accountId: string | null };
export type EditorDoc = DocumentView & { lines: EditorLine[] };

type Line = { description: string; itemCode: string; quantity: string; unit: string; price: string; taxRate: string; accountId: string };

// Adds a line by copying the last one, emptied but keeping its rate of tax and account.
const LINES = `{ addLine() {
    const body = this.$refs.lines, row = body.lastElementChild.cloneNode(true);
    row.querySelectorAll('input').forEach((i) => (i.value = i.name === 'quantity' ? '1' : ''));
    body.appendChild(row);
    this.$dispatch('change');
  } }`;

// A document being written: who and when, where it's supplied (where the pack has regions), its currency and rate
// when not the company's, the lines, and for a bill what's withheld. The figures under the lines are the kernel's own,
// worked out on the server as you type; Post is the kernel's to allow, so it says why not in words.
export function DocumentEditor(props: {
  s: SideWords;
  kind: string;
  doc: EditorDoc | null;
  parties: PartyChoice[];
  accounts: Choice[];
  against: Choice[];
  againstId: string | null;
  partyId: string | null;
  today: string;
  look: Look;
  close: string;
  where?: Where;
}) {
  const { s, kind, doc, parties, accounts, against, look, close } = props;
  const note = kind === s.note;
  const purchases = s.name === "purchases";
  const date = doc?.date ?? props.today;
  const rates = look.rates(date, props.where);
  const d = (n: number) => amountText(n, doc?.currency ?? look.currency);
  const lines: Line[] = doc?.lines.length
    ? doc.lines.map((l) => ({ description: l.description, itemCode: l.itemCode, quantity: String(Number(l.quantity)), unit: l.unit, price: d(l.price) || "0", taxRate: String(l.taxRate), accountId: l.accountId ?? "" }))
    : [{ description: "", itemCode: "", quantity: "1", unit: "", price: "", taxRate: rates.length === 1 ? String(rates[0]) : "", accountId: "" }];
  const partyId = doc?.partyId ?? props.partyId ?? "";
  const currencies = Object.fromEntries(parties.map((p) => [p.id, p.currency]));
  const state = JSON.stringify({ party: partyId, cur: doc?.currency && doc.currency !== (currencies[partyId] ?? look.currency) ? doc.currency : "", home: look.currency, currencies });
  const what = (note ? s.Note : s.Doc).toLowerCase();
  const label = doc ? `Change draft ${what}` : `New ${what}`;
  const section = doc?.withholdingSection ?? parties.find((p) => p.id === partyId)?.withholdingSection ?? "";
  return (
    <Side label={label} close={close} width={1000}>
      <form hx-post={`${s.base}/save`} hx-swap="none" class="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-6 py-5" x-data={`{ ...${state}, ...${LINES} }`}>
        {doc ? <input type="hidden" name="id" value={doc.id} /> : null}
        <input type="hidden" name="kind" value={kind} />
        <div class="grid grid-cols-4 gap-x-3 gap-y-3">
          <Field label={s.Party}>
            <select name="party" class={inputClass} x-model="party">
              <option value="">Pick a {s.party}</option>
              {parties.map((p) => (
                <option value={p.id} selected={p.id === partyId}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input type="date" name="date" value={date} class={inputClass} />
          </Field>
          {note ? (
            <Field label="Against">
              <select name="against" class={inputClass}>
                <option value="">Pick a {s.doc}</option>
                {against.map((a) => (
                  <option value={a.id} selected={a.id === (doc?.againstId ?? props.againstId)}>
                    {a.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <Field label="Due date">
              <input type="date" name="dueDate" value={doc?.dueDate ?? ""} class={inputClass} />
            </Field>
          )}
          {look.regions.length ? (
            <Field label="Place of supply">
              <select name="place" class={inputClass}>
                <option value="">As the {s.party}'s</option>
                {look.regions.map((r) => (
                  <option value={r.code} selected={r.code === doc?.place}>
                    {r.name} ({r.code})
                  </option>
                ))}
              </select>
            </Field>
          ) : (
            <div />
          )}
          <Field label="Currency">
            <select name="currency" class={inputClass} x-model="cur">
              <option value="">As the {s.party}'s</option>
              {currencyChoices().map((c) => (
                <option value={c.id}>{c.label}</option>
              ))}
            </select>
          </Field>
          <div x-show="(cur || currencies[party] || home) !== home" {...(doc?.rate ? {} : { "x-cloak": true })}>
            <Field label={`${look.currency} for one`}>
              <input name="rate" inputmode="decimal" value={doc?.rate ?? ""} placeholder="83.25" class={cn(inputClass, "text-right tabular-nums")} autocomplete="off" />
            </Field>
          </div>
          {purchases ? (
            <Field label={`${s.Party}'s number`}>
              <input name="partyRef" value={doc?.partyRef ?? ""} class={inputClass} autocomplete="off" />
            </Field>
          ) : null}
          {purchases && look.withholding ? (
            <>
              <Field label={`${look.withholding.name} section`}>
                {/* Picking another supplier brings its own section, as Bike 1's editor did; a section picked after stays. */}
                <select
                  name="withholdingSection"
                  class={inputClass}
                  x-init={`$watch('party', (p) => { $el.value = (${JSON.stringify(Object.fromEntries(parties.map((p) => [p.id, p.withholdingSection])))})[p] ?? ''; $el.dispatchEvent(new Event('change', { bubbles: true })) })`}
                >
                  <option value="">No {look.withholding.name}</option>
                  {look.withholding.sections.map((t) => (
                    <option value={t.id} selected={t.id === section}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={look.withholding.name}>
                <input name="withheld" inputmode="decimal" value={doc?.withholdingSection && doc.withheld ? d(doc.withheld) : ""} placeholder="At the section's rate" class={cn(inputClass, "text-right tabular-nums")} autocomplete="off" />
              </Field>
            </>
          ) : null}
          <div class="col-span-4">
            <Field label="Memo">
              <input name="memo" value={doc?.memo ?? ""} class={inputClass} autocomplete="off" />
            </Field>
          </div>
        </div>
        <div class="-mx-6">
          <Grid label={`${note ? s.Note : s.Doc} lines`} class="table-fixed">
            <thead>
              <tr>
                <th class={CHECK} />
                <Head icon="type">Description</Head>
                {look.itemCode ? <th class="w-[120px]">{look.itemCode}</th> : null}
                <th class="w-[84px] !text-right">Quantity</th>
                <th class="w-[84px]">Unit</th>
                <th class="w-[124px] !text-right">Price</th>
                {look.taxed ? <th class="w-[100px]">{look.taxName}</th> : null}
                <th class="w-[200px]">Account</th>
                <th class="w-10" />
              </tr>
            </thead>
            <tbody x-ref="lines">
              {lines.map((l) => (
                <tr class={ROW}>
                  <td class={CHECK} />
                  <td>
                    <input name="description" aria-label="Description" value={l.description} class={CELL_INPUT} autocomplete="off" />
                  </td>
                  {look.itemCode ? (
                    <td>
                      <input name="itemCode" aria-label={look.itemCode} value={l.itemCode} class={cn(CELL_INPUT, "tabular-nums")} autocomplete="off" />
                    </td>
                  ) : null}
                  <td>
                    <input name="quantity" aria-label="Quantity" inputmode="decimal" value={l.quantity} class={cn(CELL_INPUT, "text-right tabular-nums")} autocomplete="off" />
                  </td>
                  <td>
                    <input name="unit" aria-label="Unit" value={l.unit} class={CELL_INPUT} autocomplete="off" />
                  </td>
                  <td>
                    <input name="price" aria-label="Price" inputmode="decimal" value={l.price} class={cn(CELL_INPUT, "text-right tabular-nums")} autocomplete="off" />
                  </td>
                  {look.taxed ? (
                    <td class="!px-1">
                      <select name="taxRate" aria-label={look.taxName} class={CELL_INPUT}>
                        {rates.length > 1 ? <option value="">Pick</option> : null}
                        {rates.map((r) => (
                          <option value={String(r)} selected={String(r) === l.taxRate}>
                            {look.rateLabel(r)}
                          </option>
                        ))}
                      </select>
                    </td>
                  ) : null}
                  <td class="!px-1">
                    <select name="lineAccount" aria-label="Account" class={CELL_INPUT}>
                      <option value="">{s.defaultAccount}</option>
                      {accounts.map((a) => (
                        <option value={a.id} selected={a.id === l.accountId}>
                          {a.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td class="!px-1 text-center">
                    <button type="button" aria-label="Remove line" class="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-icon hover:bg-fill" {...{ "@click": "$refs.lines.children.length > 1 && ($el.closest('tr').remove(), $dispatch('change'))" }}>
                      <Icon name="trash-2" size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr class={FOOT}>
                <td class={CHECK} />
                <td colspan={8}>
                  <button type="button" class="h-8 cursor-pointer text-[15px] text-primary-text hover:underline" {...{ "@click": "addLine()" }}>
                    Add a line
                  </button>
                </td>
              </tr>
            </tfoot>
          </Grid>
        </div>
        <div hx-post={`${s.base}/figures`} hx-trigger="load, input from:closest form delay:400ms, change from:closest form" hx-include="closest form" hx-swap="innerHTML" aria-live="polite" />
        <PanelFoot>
          <a href={close} class={OUTLINED}>
            Cancel
          </a>
          <button type="submit" class={OUTLINED}>
            Save draft
          </button>
          <button type="button" class={PRIMARY} hx-post={`${s.base}/post`} hx-include="closest form" hx-swap="none">
            Post
          </button>
        </PanelFoot>
      </form>
    </Side>
  );
}

export type Figures = { taxable: number; parts: Record<string, number>; roundOff: number; total: number; withheld: number };

// The figures as the kernel works them out: taxable value, each part of the tax, round off, total, and on a bill what's
// withheld and what's left to pay.
export function Totals({ t, currency, look }: { t: Figures; currency: string; look: Look }) {
  const row = (label: string, n: number, strong?: boolean) => (
    <div class={cn("flex justify-between gap-6 py-1 text-[15px]", strong && "border-t border-line pt-2 font-semibold")}>
      <span class={strong ? "" : "text-muted"}>{label}</span>
      <span class="tabular-nums">{cash(n, currency, look.f)}</span>
    </div>
  );
  return (
    <div class="w-72" aria-label="Totals">
      {row("Taxable value", t.taxable)}
      {Object.entries(t.parts).map(([name, n]) => row(name, n))}
      {t.roundOff ? row("Round off", t.roundOff) : null}
      {row("Total", t.total, true)}
      {t.withheld ? row(look.withholding?.name ?? "Withheld", -t.withheld) : null}
      {t.withheld ? row("Payable", t.total - t.withheld, true) : null}
    </div>
  );
}

// The editor's figures as you type: where it's supplied, why it can't be worked out yet, and the totals.
export function EditorFigures({ t, currency, look, where, problem }: { t: Figures | null; currency: string; look: Look; where: string; problem: string | null }) {
  return (
    <div class="flex items-start gap-8">
      <div class="flex flex-1 flex-col gap-2 text-[14.5px]">
        {where ? <span class="text-muted">{where}</span> : null}
        {problem ? <span class="text-danger">{problem}</span> : null}
      </div>
      {t ? <Totals t={t} currency={currency} look={look} /> : null}
    </div>
  );
}

type SheetData = {
  document: DocumentView;
  party: { id: string; name: string; taxNumber: string; region: string; address: string };
  lines: (EditorLine & { accountName: string | null; taxable: number; parts: Record<string, number> })[];
  notes: { id: string; kind: string; number: string; total: number; date: string }[];
  settled: { paymentId: string; number: string; date: string; amount: number }[];
};

// A document as it will always read. A draft can be changed, posted or removed; a posted one has its PDF, and while
// something is open on it, a note against it and a receipt or payment to settle it.
export function DocumentSheet({ s, data, look, canPost }: { s: SideWords; data: SheetData; look: Look; canPost: boolean }) {
  const d = data.document;
  const f = look.f;
  const cur = d.currency;
  const note = d.kind === s.note;
  const draft = d.status === "draft";
  const open = (d.open ?? 0) > 0;
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-5" style={UNDER_TOOLBAR}>
      <div class={cn(TOOLBAR, "gap-2")}>
        <span class="flex-1 truncate pl-[35px] text-[15px] text-nav">
          <span class="font-medium text-ink">{d.number ?? `Draft ${(note ? s.Note : s.Doc).toLowerCase()}`}</span>
          <span class="text-muted">
            {" "}
            · {note ? s.Note : s.Doc} · {d.partyName} · {formatDate(d.date, f)} · {docStatus(d)}
            {open ? ` · ${cash(d.open!, cur, f)} open` : ""}
          </span>
          {d.againstId ? (
            <a href={`${s.base}/${d.againstId}`} class="ml-2 text-primary-text hover:underline">
              Against {d.againstNumber}
            </a>
          ) : null}
        </span>
        {canPost && draft ? (
          <>
            <button type="button" class={OUTLINED} hx-post={`${s.base}/delete?id=${d.id}`} hx-swap="none" hx-confirm="Remove this draft?">
              Remove draft
            </button>
            <a href={`${s.base}/${d.id}?edit=1`} class={OUTLINED}>
              Change
            </a>
            <button type="button" class={PRIMARY} hx-post={`${s.base}/post`} hx-vals={JSON.stringify({ id: d.id })} hx-swap="none">
              Post
            </button>
          </>
        ) : null}
        {draft ? null : (
          <a href={`${s.base}/${d.id}/pdf`} class={OUTLINED}>
            <Icon name="download" size={16} />
            Download PDF
          </a>
        )}
        {canPost && !draft && d.kind === s.doc && open ? (
          <>
            <a href={`${s.base}?new=1&kind=${s.note}&against=${d.id}`} class={OUTLINED}>
              {s.Note}
            </a>
            <a href={`${s.base}/payments?new=1&party=${d.partyId}`} class={PRIMARY}>
              {s.record}
            </a>
          </>
        ) : null}
      </div>
      <div class="grid grid-cols-3 gap-6 border-b border-line py-4 pr-6 pl-10 text-[15px]">
        <div class="flex flex-col gap-0.5">
          <span class="text-[14.5px] text-muted">{s.Party}</span>
          <span class="font-medium">{data.party.name}</span>
          {data.party.address ? <span class="text-nav">{data.party.address}</span> : null}
          {data.party.taxNumber ? (
            <span class="text-nav tabular-nums">
              {look.partyTaxNumber} {data.party.taxNumber}
            </span>
          ) : null}
        </div>
        <div class="flex flex-col gap-0.5">
          {look.regions.length && d.place ? (
            <>
              <span class="text-[14.5px] text-muted">Place of supply</span>
              <span>{regionLabel(look, d.place)}</span>
            </>
          ) : null}
          {d.dueDate ? <span class="text-nav">Due {formatDate(d.dueDate, f)}</span> : null}
          {d.partyRef ? <span class="text-nav">Their number {d.partyRef}</span> : null}
          {d.rate ? (
            <span class="text-nav">
              In {cur}, at {d.rate} {look.currency} for one
            </span>
          ) : null}
        </div>
        <div class="flex flex-col gap-0.5">
          {d.memo ? (
            <>
              <span class="text-[14.5px] text-muted">Memo</span>
              <span>{d.memo}</span>
            </>
          ) : null}
        </div>
      </div>
      <Grid label={`${note ? s.Note : s.Doc} lines`}>
        <thead>
          <tr>
            <th class={CHECK} />
            <Head icon="type">Description</Head>
            {look.itemCode ? <Head icon="hash">{look.itemCode}</Head> : null}
            <Head icon="hash" right>
              Quantity
            </Head>
            <Head icon="coins" right>
              Price
            </Head>
            <Head icon="coins" right>
              Taxable value
            </Head>
            {look.taxed ? (
              <>
                <Head icon="percent" right>
                  {look.taxName}
                </Head>
                <Head icon="coins" right>
                  {Object.keys(d.parts).join(" + ") || look.taxName}
                </Head>
              </>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {data.lines.map((l) => (
            <tr class={ROW}>
              <td class={CHECK} />
              <td>
                {l.description}
                {l.accountName ? <span class="ml-2 text-muted">{l.accountName}</span> : null}
              </td>
              {look.itemCode ? <td class="w-32 tabular-nums">{l.itemCode}</td> : null}
              <td class="w-28 text-right tabular-nums">
                {Number(l.quantity)} {l.unit}
              </td>
              <td class="w-32 text-right tabular-nums">{cash(l.price, cur, f)}</td>
              <td class="w-36 text-right tabular-nums">{cash(l.taxable, cur, f)}</td>
              {look.taxed ? (
                <>
                  <td class="w-20 text-right">{look.rateLabel(l.taxRate)}</td>
                  <td class="w-36 text-right tabular-nums">{cash(Object.values(l.parts).reduce((a, b) => a + b, 0), cur, f)}</td>
                </>
              ) : null}
            </tr>
          ))}
        </tbody>
      </Grid>
      <div class="flex items-start gap-8 py-4 pr-6 pl-10">
        <div class="flex flex-1 flex-col gap-1 text-[15px]">
          {data.notes.map((n) => (
            <a href={`${s.base}/${n.id}`} class="text-primary-text hover:underline">
              {s.Note} {n.number} · {formatDate(n.date, f)} · {cash(n.total, cur, f)}
            </a>
          ))}
          {data.settled.map((p) => (
            <span class="text-nav">
              {s.Pay} {p.number} · {formatDate(p.date, f)} · {cash(p.amount, cur, f)}
            </span>
          ))}
        </div>
        <Totals t={d} currency={cur} look={look} />
      </div>
    </div>
  );
}
