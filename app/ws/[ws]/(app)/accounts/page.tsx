import { connection } from "next/server";
import { AddAccount, Chart } from "@/components/accounts/chart";
import { BooksFrame } from "@/components/accounts/books-frame";
import { listAccounts } from "@/server/kernel/books/accounts";
import { debitSide, trialBalance } from "@/server/kernel/books/reads";
import { booksPage } from "./books-page";

// Accounts (0.7, A2): the chart of accounts, for admins and the books' people.
export default async function AccountsPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  const { value, role, started } = await booksPage((await params).ws, async (tx, ctx, b) => {
    if (!b.started) return [];
    const [accounts, tb] = [await listAccounts(tx, ctx), await trialBalance(tx, ctx, { to: b.today })];
    const net = new Map(tb.rows.map((r) => [r.id, r.debit - r.credit]));
    return accounts.map((a) => ({ ...a, balance: (net.get(a.id) ?? 0) * (debitSide(a.kind) ? 1 : -1) }));
  });
  const headings = [...new Set(value.map((a) => a.grp))].sort();
  return (
    <BooksFrame admin={role === "admin"} started={started} actions={started && role !== "viewer" ? <AddAccount headings={headings} /> : null}>
      <Chart accounts={value} />
    </BooksFrame>
  );
}
