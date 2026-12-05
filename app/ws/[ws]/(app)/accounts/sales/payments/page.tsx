import { connection } from "next/server";
import { PaymentsPage } from "../../side-pages";

// Sales › Receipts (0.7, A3).
export default async function ReceiptsPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  return <PaymentsPage ws={(await params).ws} side="sales" />;
}
