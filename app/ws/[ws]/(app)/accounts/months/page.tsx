import { connection } from "next/server";
import { BooksFrame } from "@/components/accounts/books-frame";
import { Months } from "@/components/accounts/months";
import { listPeriods } from "@/server/kernel/books/reads";
import { yearLabel, yearOf } from "@/server/kernel/books/dates";
import { closedYears } from "@/server/kernel/books/statements";
import { booksPage } from "../books-page";

// Months (0.7, A2): open or closed, newest first; this month is always listed.
export default async function MonthsPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  const { value, role, started } = await booksPage((await params).ws, async (tx, ctx, b) => {
    const list = (await listPeriods(tx, ctx)).map((p) => ({ month: p.month, closedAt: p.closedAt ? p.closedAt.toISOString() : null }));
    const now = b.today.slice(0, 7);
    const months = list.some((p) => p.month === now) ? list : [{ month: now, closedAt: null }, ...list].sort((a, b) => b.month.localeCompare(a.month));
    const year = yearOf(b.today, b.yearStart) - 1;
    const lastYear = b.started ? { year, label: yearLabel(year, b.yearStart), closed: (await closedYears(tx, ctx, b.yearStart)).includes(year) } : null;
    return { months, lastYear };
  });
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      <Months months={value.months} lastYear={value.lastYear} canClose={role !== "viewer"} admin={role === "admin"} />
    </BooksFrame>
  );
}
