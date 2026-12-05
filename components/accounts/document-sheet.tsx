"use client";

import Link from "next/link";
import { Coins, Hash, Percent, Type } from "lucide-react";
import { OUTLINED } from "@/components/buttons";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, ROW, TOOLBAR } from "@/components/table/table";
import { formatDate, formatMoney } from "@/lib/format";
import { rateLabel, stateName } from "@/lib/india";
import { cn } from "@/lib/utils";
import type { DocumentView } from "@/server/kernel/books/documents";
import { docStatus } from "./documents";
import { Totals } from "./document-editor";
import { SIDES, type Side } from "./side";

type Line = { description: string; hsn: string; quantity: string; unit: string; rate: number; gstRate: number; accountName: string | null; taxable: number; cgst: number; sgst: number; igst: number };
type Data = {
  document: DocumentView;
  party: { name: string; gstin: string; state: string; address: string };
  lines: Line[];
  notes: { id: string; kind: string; number: string | null; total: number; date: string }[];
  settled: { paymentId: string; number: string; date: string; amount: number }[];
};

// A posted document (A3, A4), as it will always read, with what's open on it, the notes against it and what settled
// it. Its PDF is the tax invoice; a note corrects it; a receipt or payment settles it.
export function DocumentSheet({ side, data, actions }: { side: Side; data: Data; actions?: React.ReactNode }) {
  const fmt = useFormats();
  const s = SIDES[side];
  const d = data.document;
  const note = d.kind === s.note;
  const same = !d.igst;
  return (
    <div className="flex-1 overflow-auto">
      <div className={cn(TOOLBAR, "gap-2")}>
        <span className="flex-1 truncate pl-[35px] text-[15px] text-nav">
          <span className="font-medium text-ink">{d.number}</span>
          <span className="text-muted">
            {" "}
            · {note ? s.Note : s.Doc} · {d.partyName} · {formatDate(d.date, fmt)} · {docStatus(d)}
            {d.open ? ` · ${formatMoney(d.open, fmt)} open` : ""}
          </span>
          {d.againstId ? (
            <Link href={`${s.base}/${d.againstId}`} className="ml-2 text-primary-text hover:underline">
              Against {d.againstNumber}
            </Link>
          ) : null}
        </span>
        <a href={`${s.base}/${d.id}/pdf`} className={cn(OUTLINED, "h-7 px-2.5")}>
          Download PDF
        </a>
        {actions}
      </div>
      <div className="grid grid-cols-3 gap-6 border-b border-line px-10 py-4 text-[15px]">
        <div className="flex flex-col gap-0.5">
          <span className="text-[14.5px] text-muted">{s.Party}</span>
          <span className="font-medium">{data.party.name}</span>
          {data.party.address ? <span className="text-nav">{data.party.address}</span> : null}
          {data.party.gstin ? <span className="text-nav tabular-nums">GSTIN {data.party.gstin}</span> : null}
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-[14.5px] text-muted">Place of supply</span>
          <span>{d.placeOfSupply ? `${stateName(d.placeOfSupply)} (${d.placeOfSupply})` : ""}</span>
          {d.dueDate ? <span className="text-nav">Due {formatDate(d.dueDate, fmt)}</span> : null}
          {d.partyRef ? <span className="text-nav">Their number {d.partyRef}</span> : null}
        </div>
        <div className="flex flex-col gap-0.5">
          {d.memo ? (
            <>
              <span className="text-[14.5px] text-muted">Memo</span>
              <span>{d.memo}</span>
            </>
          ) : null}
        </div>
      </div>
      <Grid label={`${note ? s.Note : s.Doc} lines`}>
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Type}>Description</Head>
            <Head icon={Hash}>HSN/SAC</Head>
            <Head icon={Hash} right>
              Qty
            </Head>
            <Head icon={Coins} right>
              Rate
            </Head>
            <Head icon={Coins} right>
              Taxable value
            </Head>
            <Head icon={Percent} right>
              GST
            </Head>
            <Head icon={Coins} right>
              {same ? "CGST + SGST" : "IGST"}
            </Head>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((l, i) => (
            <tr key={i} className={ROW}>
              <td className={CHECK} />
              <td>
                {l.description}
                {l.accountName ? <span className="ml-2 text-muted">{l.accountName}</span> : null}
              </td>
              <td className="w-28 tabular-nums">{l.hsn}</td>
              <td className="w-28 text-right tabular-nums">
                {Number(l.quantity)} {l.unit}
              </td>
              <td className="w-32 text-right tabular-nums">{formatMoney(l.rate, fmt)}</td>
              <td className="w-36 text-right tabular-nums">{formatMoney(l.taxable, fmt)}</td>
              <td className="w-20 text-right">{rateLabel(l.gstRate)}</td>
              <td className="w-36 text-right tabular-nums">{formatMoney(l.cgst + l.sgst + l.igst, fmt)}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
      <div className="flex items-start gap-8 px-10 py-4">
        <div className="flex flex-1 flex-col gap-1 text-[15px]">
          {data.notes.map((n) => (
            <Link key={n.id} href={`${s.base}/${n.id}`} className="text-primary-text hover:underline">
              {n.kind === s.note ? s.Note : n.kind} {n.number} · {formatDate(n.date, fmt)} · {formatMoney(n.total, fmt)}
            </Link>
          ))}
          {data.settled.map((p) => (
            <span key={p.paymentId} className="text-nav">
              {s.Pay} {p.number} · {formatDate(p.date, fmt)} · {formatMoney(p.amount, fmt)}
            </span>
          ))}
        </div>
        <Totals figures={d} same={same} tds={d.tds} />
      </div>
    </div>
  );
}
