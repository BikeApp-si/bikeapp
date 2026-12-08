// Each app's colour (0.4, M23), from Bike 1's capability colours: the next in the cycle after the app added before
// it, by the order apps were added (apps.position, which a rename or a new version never changes). Freewheel never
// removes an app, so no one shifts. Each company counts its own.
import type postgres from "postgres";
import { CAP_COLOR_ORDER, type CapColor } from "../lib/cap-colors.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

export async function appColours(sql: postgres.Sql | postgres.TransactionSql, company: string): Promise<Map<string, CapColor>> {
  const apps = await sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(company))}.apps order by position`);
  return new Map(apps.map((a, i) => [a.id, CAP_COLOR_ORDER[i % CAP_COLOR_ORDER.length]!]));
}
