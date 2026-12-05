import { connection } from "next/server";
import { notFound } from "next/navigation";
import { BooksFrame } from "@/components/accounts/books-frame";
import { JournalEditor, JournalSheet } from "@/components/accounts/journal";
import { listAccounts } from "@/server/kernel/books/accounts";
import { getJournal } from "@/server/kernel/books/reads";
import { KernelError } from "@/server/kernel/context";
import { booksPage } from "../../books-page";

// One journal (0.7, A2): "new" or a draft to write, for the books' posters; a posted one to read, and to reverse.
export default async function JournalPage({ params }: { params: Promise<{ ws: string; id: string }> }) {
  await connection();
  const { ws, id } = await params;
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => {
    const accounts = (await listAccounts(tx, ctx)).filter((a) => a.active).map((a) => ({ id: a.id, code: a.code, name: a.name }));
    if (id === "new") return { journal: null, accounts, today: b.today, links: { reverses: null, reversedBy: null } };
    if (!/^[0-9a-f-]{36}$/.test(id)) return null;
    try {
      const journal = await getJournal(tx, ctx, id);
      const numberOf = async (other: string | null) => (other ? (await getJournal(tx, ctx, other)).number : null);
      return { journal, accounts, today: b.today, links: { reverses: await numberOf(journal.reverses), reversedBy: await numberOf(journal.reversedBy) } };
    } catch (e) {
      if (e instanceof KernelError) return null;
      throw e;
    }
  });
  if (!value || (id === "new" && role === "viewer")) notFound();
  const write = role !== "viewer" && (!value.journal || value.journal.status === "draft");
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      {write ? <JournalEditor journal={value.journal} accounts={value.accounts} today={value.today} /> : <JournalSheet journal={value.journal!} canPost={role !== "viewer"} today={value.today} links={value.links} />}
    </BooksFrame>
  );
}
