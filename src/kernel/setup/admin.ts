// Setup is for admins only, checked here (Bike 1's admin.ts).
import type postgres from "postgres";
import { KernelError } from "../company.ts";

export async function mustBeAdmin(tx: postgres.TransactionSql | postgres.Sql, schema: string, person: string): Promise<void> {
  const [p] = await tx.unsafe<{ admin: boolean }[]>(`select admin from ${schema}.people where id = $1`, [person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}
