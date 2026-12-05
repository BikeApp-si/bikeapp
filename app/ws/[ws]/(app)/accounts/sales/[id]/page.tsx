import { connection } from "next/server";
import { DocumentPage } from "../../side-pages";

// One invoice or credit note (0.7, A3).
export default async function SalesDocumentPage({ params, searchParams }: { params: Promise<{ ws: string; id: string }>; searchParams: Promise<{ kind?: string; against?: string }> }) {
  await connection();
  const { ws, id } = await params;
  return <DocumentPage ws={ws} id={id} side="sales" query={await searchParams} />;
}
