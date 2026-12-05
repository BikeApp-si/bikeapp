import { connection } from "next/server";
import { PartiesPage } from "../../side-pages";

// Sales › Customers (0.7, A3).
export default async function CustomersPage({ params }: { params: Promise<{ ws: string }> }) {
  await connection();
  return <PartiesPage ws={(await params).ws} side="sales" />;
}
