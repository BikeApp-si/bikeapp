import { connection } from "next/server";
import { TDS_SECTIONS } from "@/lib/tds";
import { PartiesPage } from "../../side-pages";

const SECTIONS = TDS_SECTIONS.map((t) => ({ id: t.id, label: t.label }));

// Purchases › Suppliers (0.7, A4), each with the TDS section its bills are deducted under.
export default async function SuppliersPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  return <PartiesPage ws={(await params).ws} side="purchases" sections={SECTIONS} />;
}
