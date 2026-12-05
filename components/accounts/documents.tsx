"use client";

import Link from "next/link";
import { Calendar, CircleDot, Coins, Hash, Tag, User } from "lucide-react";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, ROW, UNDER_TOOLBAR } from "@/components/table/table";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { DocumentView } from "@/server/kernel/books/documents";
import { SIDES, type Side } from "./side";

export function docStatus(d: Pick<DocumentView, "status" | "open" | "total" | "tds" | "kind">) {
  if (d.status === "draft") return "Draft";
  if (d.open === null) return "Posted";
  if (d.open <= 0) return d.kind === "invoice" ? "Paid" : "Settled";
  return d.open < d.total - d.tds ? "Part paid" : "Open";
}

// Invoices and credit notes, or bills and debit notes (A3, A4), newest first, each with what's still open on it.
export function DocumentList({ side, documents }: { side: Side; documents: DocumentView[] }) {
  const fmt = useFormats();
  const s = SIDES[side];
  return (
    <div style={UNDER_TOOLBAR}>
      <Grid label={s.Docs}>
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Calendar}>Date</Head>
            <Head icon={Hash}>Number</Head>
            <Head icon={Tag}>Kind</Head>
            <Head icon={User}>{s.Party}</Head>
            <Head icon={Coins} right>
              Total
            </Head>
            <Head icon={Coins} right>
              Open
            </Head>
            <Head icon={CircleDot}>Status</Head>
          </tr>
        </thead>
        <tbody>
          {documents.map((d) => (
            <tr key={d.id} className={ROW}>
              <td className={CHECK} />
              <td className="w-32">{formatDate(d.date, fmt)}</td>
              <td className="w-44">
                <Link href={`${s.base}/${d.id}`} className="font-medium hover:underline">
                  {d.number ?? "Draft"}
                </Link>
                {d.partyRef ? <span className="ml-1.5 text-muted"> {d.partyRef}</span> : null}
              </td>
              <td className="w-32">{d.kind === s.doc ? s.Doc : s.Note}</td>
              <td>{d.partyName}</td>
              <td className="w-36 text-right tabular-nums">{formatMoney(d.kind === s.doc ? d.total : -d.total, fmt)}</td>
              <td className="w-36 text-right tabular-nums">{d.open ? formatMoney(d.open, fmt) : ""}</td>
              <td className={cn("w-28", d.status === "draft" && "text-muted")}>{docStatus(d)}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}
