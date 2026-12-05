import { connection } from "next/server";
import { notFound } from "next/navigation";
import { BooksFrame } from "@/components/accounts/books-frame";
import { AccountActions, LedgerView } from "@/components/accounts/ledger";
import { listAccounts } from "@/server/kernel/books/accounts";
import { isDay, yearOf, yearSpan } from "@/server/kernel/books/dates";
import { accountLedger } from "@/server/kernel/books/reads";
import { booksPage } from "../../books-page";

// An account's ledger (0.7, A2): this financial year to today unless the address says otherwise.
export default async function LedgerPage({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  await connection();
  const { ws, id } = await params;
  const q = await searchParams;
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => {
    const account = (await listAccounts(tx, ctx)).find((a) => a.id === id);
    if (!account) return null;
    const to = isDay(q.to) ? q.to : b.today;
    const from = isDay(q.from) ? q.from : yearSpan(yearOf(to, b.yearStart), b.yearStart).from;
    const ledger = await accountLedger(tx, ctx, id, { from, to });
    return { ledger: { ...ledger, account: { ...ledger.account, grp: account.grp, active: account.active, taxRole: account.taxRole } }, from, to };
  });
  if (!value) notFound();
  return (
    <BooksFrame admin={role === "admin"} started={started} actions={role !== "viewer" ? <AccountActions account={value.ledger.account} /> : null}>
      <LedgerView {...value} />
    </BooksFrame>
  );
}
