import { connection } from "next/server";
import { DocumentsPage } from "../side-pages";

// Sales (0.7, A3): tax invoices and credit notes.
export default async function SalesPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  return <DocumentsPage ws={(await params).ws} side="sales" />;
}
