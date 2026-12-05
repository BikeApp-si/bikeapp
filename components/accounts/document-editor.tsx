"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Coins, Hash, Landmark, Percent, Ruler, Type } from "lucide-react";
import { Trash2 } from "lucide-react";
import { Button, IconButton } from "@/components/buttons";
import { Picker } from "@/components/picker";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, ROW } from "@/components/table/table";
import { formatMoney } from "@/lib/format";
import { taxLines, milli } from "@/lib/gst";
import { GST_STATES, gstRatesOn, rateLabel, stateName } from "@/lib/india";
import { cn } from "@/lib/utils";
import { removeDoc, saveDoc } from "@/app/ws/[ws]/(app)/accounts/actions";
import { TDS_SECTIONS, tdsOn, tdsSection } from "@/lib/tds";
import { amountText, parseAmount } from "./money";
import { SIDES, type Side } from "./side";

type Choice = { id: string; label: string };
export type PartyChoice = { id: string; name: string; state: string; tdsSection: string };
export type EditorDoc = {
  id: string;
  kind: string;
  partyId: string;
  date: string;
  dueDate: string | null;
  placeOfSupply: string;
  againstId: string | null;
  memo: string;
  partyRef: string;
  tdsSection: string;
  tds: number;
  lines: { description: string; hsn: string; quantity: string; unit: string; rate: number; gstRate: number; accountId: string | null }[];
};
type Line = { description: string; hsn: string; quantity: string; unit: string; rate: string; gstRate: number; accountId: string | null };

const CELL = "h-8 w-full rounded-[6px] border border-transparent bg-transparent px-1.5 text-[15px] outline-none hover:border-line focus:border-primary focus:bg-white focus:ring-3 focus:ring-focus";
const FLAT = "h-8 border-transparent bg-transparent px-1.5 shadow-none hover:border-line";
const FIELD = "h-9 w-full rounded-[6px] border border-line px-2.5 text-[15px] outline-none focus:border-primary focus:ring-3 focus:ring-focus";

// A tax invoice or credit note, a bill or debit note, being written (A3, A4). The GST is worked out as you type with
// the kernel's own arithmetic (lib/gst.ts): CGST and SGST when the place of supply is the company's state, else IGST.
export function DocumentEditor(props: {
  side: Side;
  kind: string;
  doc: EditorDoc | null;
  parties: PartyChoice[];
  accounts: Choice[];
  against: { id: string; label: string; partyId: string }[];
  companyState: string;
  today: string;
  againstId?: string | null;
}) {
  const { side, kind, doc, parties, accounts, against, companyState, today } = props;
  const s = SIDES[side];
  const router = useRouter();
  const fmt = useFormats();
  const first = against.find((a) => a.id === (doc?.againstId ?? props.againstId));
  const [party, setParty] = useState<string | null>(doc?.partyId ?? first?.partyId ?? null);
  const [date, setDate] = useState(doc?.date ?? today);
  const [due, setDue] = useState(doc?.dueDate ?? "");
  const [place, setPlace] = useState(doc?.placeOfSupply ?? "");
  const [againstId, setAgainstId] = useState<string | null>(doc?.againstId ?? props.againstId ?? null);
  const [partyRef, setPartyRef] = useState(doc?.partyRef ?? "");
  const [memo, setMemo] = useState(doc?.memo ?? "");
  const [section, setSection] = useState(doc?.tdsSection ?? parties.find((p) => p.id === (doc?.partyId ?? first?.partyId))?.tdsSection ?? "");
  // TDS as typed; empty is the section's rate on the taxable value.
  const [tdsText, setTdsText] = useState(() => {
    if (!doc) return "";
    const auto = tdsOn(taxLines(doc.lines, true).taxable, tdsSection(doc.tdsSection));
    return doc.tds === auto ? "" : amountText(doc.tds) || "0";
  });
  const blank = (): Line => ({ description: "", hsn: "", quantity: "1", unit: "", rate: "", gstRate: 1800, accountId: null });
  const [lines, setLines] = useState<Line[]>(doc?.lines.length ? doc.lines.map((l) => ({ ...l, quantity: String(Number(l.quantity)), rate: amountText(l.rate) })) : [blank()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const note = kind === s.note;
  const set = (i: number, change: Partial<Line>) => setLines((old) => old.map((l, j) => (j === i ? { ...l, ...change } : l)));
  const partyState = parties.find((p) => p.id === party)?.state ?? "";
  const placeNow = place || partyState || companyState;
  const same = !placeNow || placeNow === companyState;
  const figures = taxLines(
    lines.map((l) => ({ quantity: milli(l.quantity) === null ? 0 : l.quantity, rate: parseAmount(l.rate) ?? 0, gstRate: l.gstRate })),
    same,
  );
  const autoTds = tdsOn(figures.taxable, tdsSection(section));
  const tds = side === "purchases" ? (tdsText.trim() ? (parseAmount(tdsText) ?? 0) : autoTds) : 0;
  const rates = gstRatesOn(date || today).map((r) => ({ id: String(r), label: rateLabel(r) }));
  const title = doc ? `Draft ${(note ? s.Note : s.Doc).toLowerCase()}` : `New ${(note ? s.Note : s.Doc).toLowerCase()}`;

  async function save(post: boolean) {
    const bad = lines.findIndex((l) => parseAmount(l.rate) === null);
    if (bad >= 0) return setError(`Line ${bad + 1}: a rate is a number, such as 1500 or 1500.50.`);
    setBusy(true);
    const r = await saveDoc(
      {
        id: doc?.id,
        kind: kind as "invoice",
        partyId: party ?? "",
        date,
        dueDate: due || null,
        placeOfSupply: place,
        againstId: note ? againstId : null,
        memo,
        partyRef,
        ...(side === "purchases" ? { tdsSection: section, tds: tdsText.trim() ? (parseAmount(tdsText) ?? 0) : undefined } : {}),
        lines: lines.map((l) => ({ description: l.description, hsn: l.hsn, quantity: l.quantity, unit: l.unit, rate: parseAmount(l.rate) ?? 0, gstRate: l.gstRate, accountId: l.accountId })),
      },
      post,
    );
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setError(null);
    router.push(`${s.base}/${r.id}`);
    router.refresh();
  }

  async function remove() {
    const r = await removeDoc(doc!.id);
    if (!r.ok) return setError(r.error);
    router.push(s.base);
    router.refresh();
  }

  const label = (text: string, child: React.ReactNode) => (
    <div className="flex flex-col gap-1 text-[14.5px] text-nav">
      {text}
      {child}
    </div>
  );

  return (
    <div className="flex-1 overflow-auto">
      <div className="grid grid-cols-4 gap-x-4 gap-y-3 border-b border-line px-10 py-4">
        <h2 className="col-span-4 m-0 text-[15px] font-medium">{title}</h2>
        {label(s.Party, <Picker label={s.Party} value={party} placeholder={`Pick a ${s.party}`} options={parties.map((p) => ({ id: p.id, label: p.name }))} onChange={(p) => (setParty(p), setAgainstId(null), setSection(parties.find((x) => x.id === p)?.tdsSection ?? ""))} />)}
        {label("Date", <input type="date" aria-label="Date" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />)}
        {note
          ? label(`Against`, <Picker label="Against" value={againstId} placeholder={`Pick a ${s.doc}`} options={against.filter((a) => a.partyId === party)} onChange={setAgainstId} />)
          : label("Due date", <input type="date" aria-label="Due date" value={due} onChange={(e) => setDue(e.target.value)} className={FIELD} />)}
        {label(
          "Place of supply",
          <Picker label="Place of supply" value={placeNow || null} placeholder="Pick a state" options={GST_STATES.map((st) => ({ id: st.code, label: `${st.name} (${st.code})` }))} onChange={(p) => setPlace(p ?? "")} />,
        )}
        {side === "purchases" ? (
          <>
            {label(`${s.Party}'s number`, <input aria-label={`${s.Party}'s number`} value={partyRef} onChange={(e) => setPartyRef(e.target.value)} className={FIELD} />)}
            {label("TDS section", <Picker label="TDS section" value={section || "none"} options={[{ id: "none", label: "No TDS" }, ...TDS_SECTIONS.map((t) => ({ id: t.id, label: t.label }))]} onChange={(t) => (setSection(!t || t === "none" ? "" : t), setTdsText(""))} />)}
            {label("TDS", <input aria-label="TDS" inputMode="decimal" placeholder={amountText(autoTds) || "0"} value={tdsText} onChange={(e) => setTdsText(e.target.value)} className={cn(FIELD, "text-right tabular-nums")} />)}
          </>
        ) : null}
        <div className={side === "purchases" ? "col-span-1" : "col-span-4"}>{label("Memo", <input aria-label="Memo" value={memo} onChange={(e) => setMemo(e.target.value)} className={FIELD} />)}</div>
      </div>
      <Grid label={`${note ? s.Note : s.Doc} lines`} className="table-fixed">
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Type}>Description</Head>
            <Head icon={Hash} style={{ width: 110 }}>
              HSN/SAC
            </Head>
            <Head icon={Hash} right style={{ width: 84 }}>
              Qty
            </Head>
            <Head icon={Ruler} style={{ width: 84 }}>
              Unit
            </Head>
            <Head icon={Coins} right style={{ width: 124 }}>
              Rate
            </Head>
            <Head icon={Percent} style={{ width: 96 }}>
              GST
            </Head>
            <Head icon={Landmark} style={{ width: 200 }}>
              Account
            </Head>
            <Head icon={Coins} right style={{ width: 132 }}>
              Amount
            </Head>
            <th style={{ width: 44 }} />
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i} className={ROW}>
              <td className={CHECK}>
                <span className="text-[13px] text-muted">{i + 1}</span>
              </td>
              <td className="!pl-0">
                <input aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => set(i, { description: e.target.value })} className={CELL} />
              </td>
              <td>
                <input aria-label={`Line ${i + 1} HSN/SAC`} inputMode="numeric" value={l.hsn} onChange={(e) => set(i, { hsn: e.target.value })} className={cn(CELL, "tabular-nums")} />
              </td>
              <td>
                <input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => set(i, { quantity: e.target.value })} className={cn(CELL, "text-right tabular-nums")} />
              </td>
              <td>
                <input aria-label={`Line ${i + 1} unit`} value={l.unit} onChange={(e) => set(i, { unit: e.target.value })} className={CELL} />
              </td>
              <td>
                <input aria-label={`Line ${i + 1} rate`} inputMode="decimal" value={l.rate} onChange={(e) => set(i, { rate: e.target.value })} className={cn(CELL, "text-right tabular-nums")} />
              </td>
              <td className="!px-1">
                <Picker label={`Line ${i + 1} GST`} value={String(l.gstRate)} options={rates} onChange={(r) => r && set(i, { gstRate: Number(r) })} className={FLAT} />
              </td>
              <td className="!px-1">
                <Picker label={`Line ${i + 1} account`} value={l.accountId} placeholder={side === "sales" ? "Sales" : "Purchases"} options={accounts} onChange={(a) => set(i, { accountId: a })} className={FLAT} />
              </td>
              <td className="pr-3 text-right tabular-nums">{figures.lines[i]!.taxable ? formatMoney(figures.lines[i]!.taxable, fmt) : ""}</td>
              <td className="!px-1 text-center">
                {lines.length > 1 ? (
                  <IconButton aria-label={`Remove line ${i + 1}`} onClick={() => setLines((old) => old.filter((_, j) => j !== i))}>
                    <Trash2 size={15} strokeWidth={1.8} />
                  </IconButton>
                ) : null}
              </td>
            </tr>
          ))}
          <tr className={ROW}>
            <td className={CHECK} />
            <td colSpan={9} className="!pl-0">
              <button type="button" onClick={() => setLines((old) => [...old, blank()])} className="h-8 cursor-pointer px-1.5 text-[15px] text-primary-text hover:underline">
                Add a line
              </button>
            </td>
          </tr>
        </tbody>
      </Grid>
      <div className="flex items-start gap-8 px-10 py-4">
        <div className="flex flex-1 flex-col gap-3">
          <span className="text-[14.5px] text-muted">{placeNow ? `${same ? "CGST and SGST" : "IGST"}: supplied in ${stateName(placeNow)}` : ""}</span>
          {error ? <span className="text-[15px] text-[#DC2626]">{error}</span> : null}
        </div>
        <Totals figures={figures} same={same} tds={tds} />
      </div>
      <div className="flex items-center justify-end gap-2 px-10 pb-6">
        {doc ? (
          <Button kind="ghost" disabled={busy} onClick={() => void remove()}>
            Remove draft
          </Button>
        ) : null}
        <Button disabled={busy} onClick={() => void save(false)}>
          Save draft
        </Button>
        <Button kind="primary" disabled={busy} onClick={() => void save(true)}>
          Post
        </Button>
      </div>
    </div>
  );
}

export function Totals({ figures, same, tds }: { figures: { taxable: number; cgst: number; sgst: number; igst: number; roundOff: number; total: number }; same: boolean; tds?: number }) {
  const fmt = useFormats();
  const row = (label: string, n: number, strong?: boolean) => (
    <div className={cn("flex justify-between gap-6 py-1 text-[15px]", strong && "border-t border-line pt-2 font-semibold")}>
      <span className={strong ? "" : "text-muted"}>{label}</span>
      <span className="tabular-nums">{formatMoney(n, fmt)}</span>
    </div>
  );
  return (
    <div className="w-72" aria-label="Totals">
      {row("Taxable value", figures.taxable)}
      {same ? (
        <>
          {row("CGST", figures.cgst)}
          {row("SGST", figures.sgst)}
        </>
      ) : (
        row("IGST", figures.igst)
      )}
      {figures.roundOff ? row("Round off", figures.roundOff) : null}
      {row("Total", figures.total, true)}
      {tds ? row("TDS", -tds) : null}
      {tds ? row("Payable", figures.total - tds, true) : null}
    </div>
  );
}
