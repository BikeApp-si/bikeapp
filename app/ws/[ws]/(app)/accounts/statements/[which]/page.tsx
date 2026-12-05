import { connection } from "next/server";
import { notFound } from "next/navigation";
import { BooksFrame } from "@/components/accounts/books-frame";
import { StatementView } from "@/components/accounts/statement-view";
import { ON_A_DAY, statementTables } from "@/server/books/statements";
import { isDay, yearOf, yearSpan } from "@/server/kernel/books/dates";
import { STATEMENTS, type Statement } from "@/server/kernel/books/statement-tables";
import { booksPage } from "../../books-page";

// A statement (0.7, A5). Unless the address says: GST for last month (the return being prepared), everything else
// for this financial year to today.
export default async function StatementPage({ params, searchParams }: { params: Promise<{ ws: string; which: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await connection();
  const { ws, which } = await params;
  if (!STATEMENTS.includes(which as Statement)) notFound();
  const q = await searchParams;
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => {
    let from: string;
    let to: string;
    if (which === "gst" && !isDay(q.to)) {
      const first = new Date(`${b.today.slice(0, 7)}-01T00:00:00Z`);
      to = new Date(first.getTime() - 86_400_000).toISOString().slice(0, 10);
      from = `${to.slice(0, 7)}-01`;
    } else {
      to = isDay(q.to) ? q.to : b.today;
      from = isDay(q.from) && q.from <= to ? q.from : yearSpan(yearOf(to, b.yearStart), b.yearStart).from;
    }
    return { from, to, tables: b.started ? await statementTables(tx, ctx, which, { from, to }) : [] };
  });
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      <StatementView which={which as Statement} {...value} onADay={ON_A_DAY.includes(which as Statement)} />
    </BooksFrame>
  );
}
