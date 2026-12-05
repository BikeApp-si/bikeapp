import Link from "next/link";
import { connection } from "next/server";
import { BooksFrame } from "@/components/accounts/books-frame";
import { JournalList } from "@/components/accounts/journals";
import { listJournals } from "@/server/kernel/books/reads";
import { booksPage } from "../books-page";

// Journals (0.7, A2): newest first, drafts and posted.
export default async function JournalsPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  const { value, role, started } = await booksPage((await params).ws, async (tx, ctx, b) => (b.started ? listJournals(tx, ctx) : []));
  const action =
    started && role !== "viewer" ? (
      <Link href="/accounts/journals/new" className="inline-flex h-9 items-center rounded-[6px] bg-primary px-3.5 text-[15px] font-medium text-white hover:bg-primary-hover">
        New journal
      </Link>
    ) : null;
  return (
    <BooksFrame admin={role === "admin"} started={started} actions={action}>
      <JournalList journals={value} />
    </BooksFrame>
  );
}
