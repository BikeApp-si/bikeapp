import { connection } from "next/server";
import { PaymentsPage } from "../../side-pages";

// Purchases › Payments (0.7, A4).
export default async function SupplierPaymentsPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  return <PaymentsPage ws={(await params).ws} side="purchases" />;
}
