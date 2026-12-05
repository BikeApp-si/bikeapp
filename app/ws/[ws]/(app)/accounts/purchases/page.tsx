import { connection } from "next/server";
import { DocumentsPage } from "../side-pages";

// Purchases (0.7, A4): bills and debit notes.
export default async function PurchasesPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  return <DocumentsPage ws={(await params).ws} side="purchases" />;
}
