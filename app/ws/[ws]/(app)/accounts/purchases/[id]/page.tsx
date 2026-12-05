import { connection } from "next/server";
import { DocumentPage } from "../../side-pages";

// One bill or debit note (0.7, A4).
export default async function PurchaseDocumentPage({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ kind?: string; against?: string }> }) {
  await connection();
  const { ws, id } = await params;
  return <DocumentPage ws={ws} id={id} side="purchases" query={await searchParams} />;
}
