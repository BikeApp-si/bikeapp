"use client";

import Link from "next/link";
import { Calendar, CircleDot, Coins, FileText, Hash, Tag } from "lucide-react";
import { useFormats } from "@/components/formats";
import { CHECK, Grid, Head, NO_TOOLBAR, ROW } from "@/components/table/table";
import { formatDate, formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { JournalView } from "@/server/kernel/books/reads";
import { JOURNAL_KINDS } from "./money";

export const statusOf = (j: Pick<JournalView, "status" | "reverses" | "reversedBy">) => (j.status === "draft" ? "Draft" : j.reversedBy ? "Reversed" : j.reverses ? "Reversal" : "Posted");

// Journals (A2), newest first: drafts with no number yet, posted ones with theirs.
export function JournalList({ journals }: { journals: JournalView[] }) {
  const fmt = useFormats();
  return (
    <div className={cn("flex-1 overflow-auto", NO_TOOLBAR)}>
      <Grid label="Journals">
        <thead>
          <tr>
            <th className={CHECK} />
            <Head icon={Calendar}>Date</Head>
            <Head icon={Hash}>Number</Head>
            <Head icon={Tag}>Kind</Head>
            <Head icon={FileText}>Memo</Head>
            <Head icon={Coins} right>
              Amount
            </Head>
            <Head icon={CircleDot}>Status</Head>
          </tr>
        </thead>
        <tbody>
          {journals.map((j) => (
            <tr key={j.id} className={ROW}>
              <td className={CHECK} />
              <td className="w-32">{formatDate(j.date, fmt)}</td>
              <td className="w-40">
                <Link href={`/accounts/journals/${j.id}`} className="font-medium hover:underline">
                  {j.number ?? "Draft"}
                </Link>
              </td>
              <td className="w-32">{JOURNAL_KINDS[j.kind] ?? j.kind}</td>
              <td className="max-w-[480px] truncate">{j.memo}</td>
              <td className="w-40 text-right tabular-nums">{formatMoney(j.lines.reduce((n, l) => n + l.debit, 0), fmt)}</td>
              <td className={cn("w-28", j.status === "draft" && "text-muted")}>{statusOf(j)}</td>
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}
