import { connection } from "next/server";
import { notFound } from "next/navigation";
import { BooksFrame } from "@/components/accounts/books-frame";
import { BooksSetup } from "@/components/accounts/books-setup";
import { booksPeople, getBookSettings } from "@/server/kernel/books/setup";
import { booksPage } from "../books-page";

// Accounts › Setup (0.7, A2), admins only (the kernel refuses everyone else too).
export default async function BooksSetupPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  const { value, role, started } = await booksPage((await params).ws, async (tx, ctx, b) => (b.role === "admin" ? { settings: await getBookSettings(tx, ctx), people: await booksPeople(tx, ctx) } : null));
  if (!value) notFound();
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      <BooksSetup {...value} />
    </BooksFrame>
  );
}
