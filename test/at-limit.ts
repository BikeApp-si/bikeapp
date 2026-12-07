import type postgres from "postgres";
import type { CapabilityFile, Sheet } from "../src/appfile/file.ts";
import { LIMITS } from "../src/appfile/validate.ts";
import { installApp } from "../src/kernel/company.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";

// Bike 1's tests/at-limit.ts: brings an app up to the sheet limit (LIMITS.sheets) with small list sheets, as an
// admin's Customize would, so a test can ask for one more sheet and see it refused. Fixed names, in this order, so
// every run sends the model the same file (and Bike 1's recorded requests match).
const EXTRA = ["Referrals", "Agencies", "Job boards", "Notes", "Sources", "Events"];

const sheet = (name: string): Sheet => ({ id: name.toLowerCase().replace(/\s+/g, "_"), name, kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }] });

export async function fillToSheetLimit(sql: postgres.Sql, company: string, appName: string, by: string): Promise<void> {
  const S = q(schemaFor(company));
  const apps = await sql.unsafe<{ id: string; key: string; file: CapabilityFile }[]>(`select a.id, a.key, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`);
  const app = apps.find((a) => a.file.name === appName);
  if (!app) throw new Error(`No ${appName} in this company.`);
  const file = structuredClone(app.file);
  const room = LIMITS.sheets - file.sheets.length;
  if (room <= 0) return;
  file.sheets.push(...EXTRA.filter((n) => !file.sheets.some((s) => s.name === n)).slice(0, room).map(sheet));
  await installApp(sql, company, { key: app.key, id: app.id, file }, by);
}
