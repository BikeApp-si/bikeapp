// Speed at any size (G4): fills one sheet with many rows in a scratch database of its own, then times the everyday
// actions through the same kernel calls the pages make, as a person under row security, and writes what it measured
// to docs/measures.md. Not part of pnpm test.
//
//   pnpm measure --rows=10000000            fill (if needed) and measure
//   pnpm measure --rows=200000 --drop       ...then drop the scratch database
//
// MEASURE_DATABASE_URL names the scratch database (made if it isn't there; default freewheel_measure on the
// development Postgres); its user must be able to make databases and roles.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import type { CapabilityFile } from "../src/appfile/file.ts";
import { connect } from "../src/db.ts";
import { ensureKernel, installApp, setupCompany } from "../src/kernel/company.ts";
import { asPerson } from "../src/kernel/reads.ts";
import { write } from "../src/kernel/write.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { APP_ROLE, appRoleSql } from "../src/tables/security.ts";
import { sheetView } from "../src/web/pages/sheet.ts";
import { readRecord } from "../src/web/pages/record.tsx";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}`))?.split("=")[1] ?? (process.argv.includes(`--${name}`) ? "" : undefined);
const ROWS = Number(arg("rows") ?? 1_000_000);
const RUNS = Number(arg("runs") ?? 7);
const url = new URL(process.env.MEASURE_DATABASE_URL ?? "postgres://freewheel:freewheel@localhost:5433/freewheel_measure");
const dbName = url.pathname.slice(1);
const C = "measure";
const T = `"${schemaFor(C)}"."deals__deals"`;
const PEOPLE = Array.from({ length: 20 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`, name: `Person ${String.fromCharCode(65 + i)}`, email: `p${i}@measure.example` }));
const ADMIN = PEOPLE[0]!.id;
const OWNER = PEOPLE[5]!.id; // sees only the deals they own (about 1 in 19)
const NOW = new Date("2026-12-09T09:00:00Z");

const file: CapabilityFile = {
  name: "Deals",
  icon: "handshake",
  sheets: [
    {
      id: "companies",
      name: "Companies",
      kind: "list",
      titleColumn: "name",
      columns: [{ id: "name", name: "Name", type: "text", required: true }],
    },
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      titleColumn: "customer",
      columns: [
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "company", name: "Company", type: "link", link: { sheet: "companies", pick: true } },
        { id: "value", name: "Value", type: "money" },
        { id: "closes", name: "Closes on", type: "date" },
        { id: "owner", name: "Owner", type: "person" },
        { id: "kind", name: "Kind", type: "choice", options: [{ id: "new", name: "New" }, { id: "renewal", name: "Renewal" }, { id: "upsell", name: "Upsell" }] },
        { id: "notes", name: "Notes", type: "long_text" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "lead", name: "Lead", start: true },
        { id: "qualified", name: "Qualified" },
        { id: "proposal", name: "Proposal" },
        { id: "won", name: "Won", end: "final" },
        { id: "lost", name: "Lost", end: "exit" },
      ],
    },
  ],
  roles: [
    { id: "managers", name: "Managers", members: { kind: "people", people: [ADMIN] }, can: ["see", "add", "edit", "delete", "move_steps", "customize"], scope: "all" },
    { id: "owners", name: "Owners", members: { kind: "column", sheet: "deals", column: "owner" }, can: ["see", "edit", "move_steps"], scope: "own", sheets: ["deals"], scopeColumns: { deals: { column: "owner" } } },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see"], scope: "all", sheets: ["companies"] },
  ],
  rules: [],
  later: [],
};

const WORDS_A = ["Acme", "Northwind", "Pinecone", "Orbit", "Kova", "Brightline", "Quill", "Harbor", "Juniper", "Summit", "Cobalt", "Maple", "Atlas", "Ember", "Lumen", "Vertex", "Willow", "Granite", "Halcyon", "Nimbus"];
const WORDS_B = ["Health", "Labs", "Media", "Logistics", "Foods", "Energy", "Capital", "Studio", "Systems", "Retail", "Motors", "Partners", "Clinic", "Works", "Group"];
const arr = (xs: string[]) => `(array[${xs.map((x) => `'${x}'`).join(",")}])`;

async function ensureDatabase() {
  const admin = postgres({ host: url.hostname, port: Number(url.port), user: url.username, password: url.password, database: "postgres", onnotice: () => {} });
  const [db] = await admin`select 1 from pg_database where datname = ${dbName}`;
  if (!db) await admin.unsafe(`create database "${dbName}"`);
  await admin.end();
}

async function dropDatabase() {
  const admin = postgres({ host: url.hostname, port: Number(url.port), user: url.username, password: url.password, database: "postgres", onnotice: () => {} });
  await admin.unsafe(`drop database if exists "${dbName}" with (force)`);
  await admin.end();
}

// The company, its people, the app, a thousand companies to link to, and the deals: written straight into the
// table (millions of rows through the kernel would take days), with the indexes made again after, as a bulk load is.
async function fill(owner: postgres.Sql) {
  const [has] = await owner.unsafe<{ n: string }[]>(`select coalesce((select reltuples::bigint from pg_class where oid = to_regclass('${T}')), -1)::text as n`);
  if (Number(has!.n) >= ROWS * 0.98) return console.log(`The table already has about ${has!.n} rows.`);
  await owner.unsafe(`drop schema if exists "${schemaFor(C)}" cascade`);
  await setupCompany(owner, C, PEOPLE.map((p, i) => ({ ...p, admin: i === 0 })));
  await installApp(owner, C, { key: "deals", id: "deals", file }, ADMIN);
  const s = `"${schemaFor(C)}"`;
  await owner.unsafe(`insert into ${s}.deals__companies (__version, name) select 1, ${arr(WORDS_A)}[1 + g % 20] || ' ' || ${arr(WORDS_B)}[1 + (g / 20) % 15] || ' ' || g from generate_series(1, 1000) g`);
  const indexes = await owner.unsafe<{ name: string; def: string }[]>(`select indexname as name, indexdef as def from pg_indexes where schemaname = '${schemaFor(C)}' and tablename = 'deals__deals' and indexname not like '%pkey'`);
  for (const i of indexes) await owner.unsafe(`drop index ${s}."${i.name}"`);
  await owner.unsafe(`alter table ${T} set (autovacuum_enabled = false)`);
  const people = `(array[${PEOPLE.slice(1).map((p) => `'${p.id}'::uuid`).join(",")}])`;
  const chunk = 1_000_000;
  const started = Date.now();
  for (let from = 1; from <= ROWS; from += chunk) {
    const to = Math.min(ROWS, from + chunk - 1);
    await owner.unsafe(`insert into ${T} (__version, __created_by, customer, company, value, closes, owner, kind, notes, status)
      select 1, '${ADMIN}'::uuid,
        ${arr(WORDS_A)}[1 + g % 20] || ' ' || ${arr(WORDS_B)}[1 + (g / 20) % 15] || ' ' || g,
        c.ids[1 + g % 1000],
        case when g % 17 = 0 then null else (hashint4(g) & 1073741823) % 10000000 end,
        case when g % 23 = 0 then null else date '2019-01-01' + (abs(hashint4(g + 1)) % 2900) end,
        ${people}[1 + g % 19],
        (array['new','renewal','upsell'])[1 + g % 3],
        case when g % 5 = 0 then 'Called ' || ${arr(WORDS_A)}[1 + (g / 7) % 20] || ' about the ' || ${arr(WORDS_B)}[1 + g % 15] || ' order' end,
        (array['lead','qualified','proposal','won','lost'])[1 + (abs(hashint4(g + 2)) % 5)]
      from generate_series(${from}, ${to}) g, (select array_agg(__id order by __seq) as ids from ${s}.deals__companies) c`);
    console.log(`  ${to.toLocaleString("en-US")} rows (${Math.round((Date.now() - started) / 1000)} s)`);
  }
  console.log("Making the indexes again...");
  await owner.unsafe(`set maintenance_work_mem = '1GB'`);
  await owner.unsafe(`set max_parallel_maintenance_workers = 4`);
  for (const i of indexes) await owner.unsafe(i.def);
  await owner.unsafe(`alter table ${T} reset (autovacuum_enabled)`);
  console.log("Vacuum and analyze...");
  await owner.unsafe(`vacuum (analyze) ${T}`);
  await owner.unsafe(`vacuum (analyze) ${s}.deals__companies`);
  console.log(`Filled in ${Math.round((Date.now() - started) / 1000)} s.`);
}

type Result = { action: string; who: string; median: number; best: number; worst: number; note: string };

async function time(fn: () => Promise<unknown>): Promise<number[]> {
  await fn(); // warm: the first call reads pages from disk and plans the statements
  const out: number[] = [];
  for (let i = 0; i < RUNS; i++) {
    const t = performance.now();
    await fn();
    out.push(performance.now() - t);
  }
  return out.sort((a, b) => a - b);
}

async function main() {
  await ensureDatabase();
  const owner = connect(url.toString());
  await owner.unsafe(appRoleSql);
  await owner.unsafe(`alter role ${APP_ROLE} login password '${APP_ROLE}'`);
  await fill(owner);
  // The kernel brought up to this version, as the service does at start (a filled table keeps its rows).
  await owner.unsafe(`update "${schemaFor(C)}".company set kernel = null`);
  await ensureKernel(owner, C);
  await owner.unsafe(`analyze ${T}`);
  // Reads and writes as the service makes them: the app's own role, under row security.
  const appUrl = new URL(url.toString());
  appUrl.username = APP_ROLE;
  appUrl.password = APP_ROLE;
  const sql = connect(appUrl.toString());
  const results: Result[] = [];
  const view = (who: string, qy: Parameters<typeof sheetView>[2]) => asPerson(sql, C, who, NOW, (call) => sheetView(call, "deals", { sheet: "deals", ...qy }));
  const measure = async (action: string, who: string, fn: () => Promise<unknown>, note = "") => {
    const ts = await time(fn);
    const r = { action, who: who === ADMIN ? "manager (every row)" : "owner (own rows)", median: ts[Math.floor(ts.length / 2)]!, best: ts[0]!, worst: ts.at(-1)!, note };
    results.push(r);
    console.log(`${action.padEnd(48)} ${r.who.padEnd(20)} ${r.median.toFixed(1).padStart(8)} ms`);
  };
  const first = await view(ADMIN, {});
  // One row in the middle of the table, by its name (the fill names row g as below), owned by OWNER.
  const g = Math.floor(ROWS / 2 / 19) * 19 + 4;
  const ONE = `${WORDS_A[g % 20]} ${WORDS_B[Math.floor(g / 20) % 15]} ${g}`;
  const [rowId] = (await view(ADMIN, { search: ONE })).rows.map((r) => r.id);
  if (!rowId) throw new Error(`No row named ${ONE}.`);
  console.log(`Table: ${first.count.toLocaleString("en-US")} rows${first.about ? " (about)" : ""}.`);

  for (const who of [ADMIN, OWNER]) {
    await measure("Open the table (first 100 rows, count, sums)", who, () => view(who, {}));
    const start = await view(who, {});
    await measure("Scroll: the next 100 rows", who, () => view(who, { at: start.next ?? undefined }));
    await measure("Scroll: 100 rows, 5,000 rows down", who, () => view(who, { at: start.about ? "0.0.5000" : "5000" }));
    await measure("Sort by money, high to low", who, () => view(who, { sort: { column: "value", dir: "desc" } }));
    await measure("Sort by a date, earliest first", who, () => view(who, { sort: { column: "closes", dir: "asc" } }));
    await measure("Sort by text (customer), A to Z", who, () => view(who, { sort: { column: "customer", dir: "asc" } }));
    await measure("Sort by step", who, () => view(who, { sort: { column: "status", dir: "asc" } }));
    await measure("Sort by person", who, () => view(who, { sort: { column: "owner", dir: "asc" } }));
    await measure("Sort by linked row (company)", who, () => view(who, { sort: { column: "company", dir: "asc" } }));
    await measure("Search: a common word (\"northwind\")", who, () => view(who, { search: "northwind" }));
    await measure(`Search: one row ("${ONE}")`, who, () => view(who, { search: ONE }));
    await measure("Search: a word in no row (\"zebra\")", who, () => view(who, { search: "zebra" }));
    await measure("Filter: one step (Won)", who, () => view(who, { filters: [{ column: "status", op: "in", values: ["won"] }] }));
    await measure("Filter: money from 9,990,000", who, () => view(who, { filters: [{ column: "value", op: "between", from: 999_000_000 }] }));
    await measure("Filter: one person", who, () => view(who, { filters: [{ column: "owner", op: "in", values: [OWNER] }] }));
    await measure("Group by step (headings, counts, sums)", who, () => view(who, { group: { column: "status" } }));
    await measure("Group by person", who, () => view(who, { group: { column: "owner" } }));
    await measure("Group by month of a date", who, () => view(who, { group: { column: "closes", by: "month" } }));
    await measure("Board by step (5 columns, 25 cards each)", who, () => view(who, { layout: "board" }));
  }
  await measure("Open a record", ADMIN, () => asPerson(sql, C, ADMIN, NOW, (call) => readRecord(call, "deals", rowId!)));
  let n = 0;
  const ctx = { company: C, person: ADMIN, way: "screen" as const, today: "2026-12-09", now: NOW };
  await measure("Change a cell (the kernel's write, Audit log included)", ADMIN, () => write(sql, ctx, [{ kind: "change", app: "deals", sheet: "deals", row: rowId!, values: { value: 100_000 + n++ } }]));

  const [size] = await owner.unsafe<{ table: string; indexes: string }[]>(`select pg_size_pretty(pg_table_size('${T}')) as table, pg_size_pretty(pg_indexes_size('${T}')) as indexes`);
  const [ver] = await owner.unsafe<{ v: string }[]>(`select current_setting('server_version') as v`);
  writeReport(results, { rows: first.count, about: first.about, table: size!.table, indexes: size!.indexes, pg: ver!.v });
  await sql.end();
  await owner.end();
  if (arg("drop") !== undefined) await dropDatabase();
}

function writeReport(results: Result[], t: { rows: number; about: boolean; table: string; indexes: string; pg: string }) {
  const ms = (x: number) => (x < 10 ? x.toFixed(1) : Math.round(x).toString());
  const over = results.filter((r) => r.median >= 100);
  const lines = [
    "# Speed at any size: what we measured (G4)",
    "",
    `Measured ${NOW.toISOString().slice(0, 10)} by \`pnpm measure --rows=${ROWS}\` (scripts/measure.ts), on one sheet of ${ROWS.toLocaleString("en-US")} rows`,
    `(counted as ${t.about ? "about " : ""}${t.rows.toLocaleString("en-US")}; table ${t.table}, indexes ${t.indexes}), Postgres ${t.pg} in Docker on ${os.cpus()[0]?.model ?? "this machine"},`,
    `${os.cpus().length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB. Each action ran once to warm up, then ${RUNS} times; the middle time is the one that counts.`,
    "Every time is the kernel's whole read or write as the page asks for it (the person's access, the rows, their",
    "names and the steps they can move to, the count and the sums), under row security as the app's own role, but",
    "not the HTML drawn from it or the network. The target: under 100 ms each.",
    "",
    "| Action | As | Middle (ms) | Best | Worst | |",
    "|---|---|---:|---:|---:|---|",
    ...results.map((r) => `| ${r.action} | ${r.who} | ${ms(r.median)} | ${ms(r.best)} | ${ms(r.worst)} | ${r.median < 100 ? "under 100 ms" : "**over 100 ms**"} |`),
    "",
    over.length ? `${over.length} of ${results.length} actions were over 100 ms; see the notes below.` : `Every action was under 100 ms.`,
    "",
  ];
  // The notes under the table are written by hand, and kept from one run to the next.
  const file = path.join(import.meta.dirname, "../../docs/measures.md");
  const before = existsSync(file) ? readFileSync(file, "utf8") : "";
  const notes = before.includes("\n## Notes") ? before.slice(before.indexOf("\n## Notes") + 1) : "";
  writeFileSync(file, lines.join("\n") + notes);
  console.log("Wrote docs/measures.md");
}

await main();
