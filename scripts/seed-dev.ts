// A company to look at while building pages (pnpm seed:dev): Fernwood Labs at fernwood.localhost:3200, with Wade as its
// admin, Krishna and Maya, and the contracts app with a few rows. Run against FREEWHEEL_DATABASE_URL; it starts over.
import { contractsFile } from "../test/fixtures.ts";
import { connect } from "../src/db.ts";
import { installApp } from "../src/kernel/company.ts";
import { createCompany, ensureDirectory } from "../src/kernel/directory.ts";
import { write } from "../src/kernel/write.ts";
import { schemaFor } from "../src/tables/apply.ts";

const sql = connect(process.env.FREEWHEEL_DATABASE_URL ?? "postgres://freewheel:freewheel@localhost:5433/freewheel_dev");
await ensureDirectory(sql);
await sql.unsafe(`drop schema if exists "${schemaFor("fernwood")}" cascade`);
await sql.unsafe(`delete from bike.companies where address = 'fernwood'`);
const { personId: wade } = await createCompany(sql, { address: "fernwood", name: "Fernwood Labs", timeZone: "Asia/Kolkata", admin: { name: "Wade Admin", email: "wade@fernwood.dev" } });
const s = schemaFor("fernwood");
const [krishna] = await sql.unsafe<{ id: string }[]>(`insert into "${s}".people (id, name, email) values (gen_random_uuid(), 'Krishna', 'krishna@fernwood.dev') returning id`);
await sql.unsafe(`insert into "${s}".people (id, name, email) values (gen_random_uuid(), 'Maya Chen', 'maya@fernwood.dev')`);
await installApp(sql, "fernwood", { key: "contracts", id: "contracts", file: contractsFile([wade]) });
const ctx = { company: "fernwood", person: wade, way: "screen" as const, today: new Date().toISOString().slice(0, 10) };
const rows: [string, number, string, string][] = [
  ["Northwind", 3_840_000, "2025-11-15", krishna!.id],
  ["Acme Health", 2_880_000, "2025-11-29", krishna!.id],
  ["Pinecone Labs", 1_920_000, "2025-12-04", wade],
  ["Orbit Health", 1_440_000, "2026-01-10", wade],
  ["Brightline", 5_760_000, "2025-02-03", krishna!.id],
  ["Kova", 1_080_000, "2026-03-10", wade],
];
for (const [customer, value, start, owner] of rows) await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer, value, start, owner } }]);
console.log("Fernwood Labs is at http://fernwood.localhost:3200 (wade@fernwood.dev, krishna@fernwood.dev, maya@fernwood.dev)");
await sql.end();
