// Bike 1's extra seeds for the flows of 0.5 and 0.7 (seed/index.ts: seedCostCentres, seedOfficeRent,
// seedSpendingLimits, seedLeaveLedger, seedStock, seedDuplicateContract), on a copy of Fernwood, through Freewheel's
// kernel: each app's new version installed as Customize leaves it (test/fixtures.ts), then rows written through the
// one door. Freewheel runs on the real today (the clock isn't pinned), so the writes are made today.
import type postgres from "postgres";
import type { CapabilityFile } from "../../src/appfile/file.ts";
import { installApp } from "../../src/kernel/company.ts";
import { fillNewComputed } from "../../src/kernel/customize/apply.ts";
import { asPerson, listRows } from "../../src/kernel/reads.ts";
import { runRepeats } from "../../src/kernel/repeats.ts";
import { write, type Ctx } from "../../src/kernel/write.ts";
import { dayIn } from "../../src/lib/format.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { costCentresVersion, leaveLedgerVersion, repeatsVersion, spendingLimitsVersion, stockFile } from "../../test/fixtures.ts";
import { fernwood } from "../seed.ts";

type App = { id: string; key: string; file: CapabilityFile };

async function appNamed(sql: postgres.Sql, address: string, name: string): Promise<App> {
  const S = q(schemaFor(address));
  const apps = await sql.unsafe<App[]>(`select a.id, a.key, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`);
  const app = apps.find((a) => a.file.name === name);
  if (!app) throw new Error(`${address} has no ${name}.`);
  return app;
}

async function personId(sql: postgres.Sql, address: string, first: string): Promise<string> {
  const [p] = await sql.unsafe<{ id: string }[]>(`select id from ${q(schemaFor(address))}.people where email = $1`, [`${first}@fernwood.dev`]);
  return p!.id;
}

const ctxFor = (address: string, person: string, now = new Date()): Ctx => ({ company: address, person, way: "screen", today: dayIn(now, "America/Chicago"), now });

async function add(sql: postgres.Sql, ctx: Ctx, app: string, sheet: string, values: Record<string, unknown>): Promise<string> {
  return (await write(sql, ctx, [{ kind: "add", app, sheet, values }])).rows[0]!;
}

// M28: Spend's cost centres under each other (m28-a), with Fernwood's expenses on them.
export async function costCentres(sql: postgres.Sql, address: string) {
  const spend = await appNamed(sql, address, "Spend");
  const wade = await personId(sql, address, "wade");
  await installApp(sql, address, { key: spend.key, id: spend.id, file: costCentresVersion(spend.file) }, wade);
  const ctx = ctxFor(address, wade);
  const centre = async (name: string, owner: string, under?: string) => add(sql, ctx, spend.key, "centres", { name, owner: await personId(sql, address, owner), ...(under ? { under } : {}) });
  const top = await centre("Fernwood Labs", "wade");
  const eng = await centre("Engineering", "priya", top);
  const platform = await centre("Platform", "kim", eng);
  const cloud = await centre("Cloud hosting", "kim", platform);
  const web = await centre("Web", "omar", eng);
  const growth = await centre("Growth", "dev", top);
  const ops = await centre("Operations", "krishna", top);
  const office = await centre("Office", "jon", ops);
  const on: Record<string, string> = {
    "Domain renewal": top,
    "Conference ticket": eng,
    "AWS, September": cloud,
    "Datadog, extra hosts": cloud,
    "Figma, annual seat": web,
    "Notion, team plan": web,
    "Canva Pro": growth,
    "Client dinner, Kova": growth,
    "Train to Dallas": growth,
    "Uber, Oct 3": growth,
    "Lyft, Aug 27": growth,
    "Parking, Austin": growth,
    "Amazon order 114-2290": ops,
    "Coffee for interviews": ops,
    Postage: ops,
    "HDMI adapters": ops,
    "Office plants": office,
  };
  const expenses = await asPerson(sql, address, wade, new Date(), (call) => listRows(call, spend.key, "expenses"));
  for (const e of expenses) {
    const c = on[String(e.data.what)];
    if (c) await write(sql, ctx, [{ kind: "change", app: spend.key, sheet: "expenses", row: e.id, values: { centre: c } }]);
  }
}

// M32: the office rent repeating in Spend, saved on Sep 15, and the daily job run, so it has caught up the rent of
// every 1st since (Oct 1 first).
export async function officeRent(sql: postgres.Sql, address: string) {
  const spend = await appNamed(sql, address, "Spend");
  const wade = await personId(sql, address, "wade");
  await installApp(sql, address, { key: spend.key, id: spend.id, file: repeatsVersion(spend.file, wade) }, wade, new Date("2026-09-15T15:00:00Z"));
  await runRepeats(sql, address, new Date());
}

// M30: Spend's spending limits (m30-a to m30-c). Meals is $75 until Oct 31 and $90 from Nov 1, 2026.
export async function spendingLimits(sql: postgres.Sql, address: string, extra: [string, string, number][] = []) {
  const spend = await appNamed(sql, address, "Spend");
  const wade = await personId(sql, address, "wade");
  await installApp(sql, address, { key: spend.key, id: spend.id, file: spendingLimitsVersion(spend.file) }, wade);
  const ctx = ctxFor(address, wade);
  const limits: [string, string, number][] = [
    ["meals", "2025-01-01", 6000],
    ["meals", "2026-01-01", 7500],
    ["meals", "2026-11-01", 9000],
    ["travel", "2026-01-01", 50000],
    ["software", "2026-01-01", 20000],
    ["software", "2026-07-01", 30000],
    ["cloud", "2026-01-01", 200000],
    ["office", "2026-01-01", 25000],
    ...extra,
  ];
  for (const [category, from, limit] of limits) await add(sql, ctx, spend.key, "limits", { category, from, limit });
}

// M29: Time off's leave ledger (m29-a, m29-b), with two entries; Maya's balance left as it is (12 days left).
export async function leaveLedger(sql: postgres.Sql, address: string) {
  const timeOff = await appNamed(sql, address, "Time off");
  const wade = await personId(sql, address, "wade");
  const after = leaveLedgerVersion(timeOff.file);
  await installApp(sql, address, { key: timeOff.key, id: timeOff.id, file: after }, wade);
  await asPerson(sql, address, wade, new Date(), (call) => fillNewComputed(call, new Map([[timeOff.id, { before: timeOff.file, after }]])));
  const ctx = ctxFor(address, wade);
  await add(sql, ctx, timeOff.key, "leave", { entry: "Personal, Oct 9–10", who: await personId(sql, address, "omar"), days: -2, added: "2026-10-08" });
  await add(sql, ctx, timeOff.key, "leave", { entry: "Sick, Oct 20", who: await personId(sql, address, "kim"), days: -1, added: "2026-10-20" });
}

// M29: Stock, office equipment kept as a ledger of moves in and out (m29-c), with Laptops at 2.
export async function stock(sql: postgres.Sql, address: string) {
  const [wade, jon] = [await personId(sql, address, "wade"), await personId(sql, address, "jon")];
  const id = crypto.randomUUID();
  await installApp(sql, address, { key: "stock", id, file: stockFile([wade, jon]) }, wade);
  const ctx = ctxFor(address, jon);
  const item = (name: string) => add(sql, ctx, "stock", "items", { name });
  const [laptops, monitors] = [await item("Laptops"), await item("Monitors")];
  await item("Chairs");
  const move = (move: string, it: string, quantity: number, date: string) => add(sql, ctx, "stock", "moves", { move, item: it, quantity, date });
  await move("Bought from the supplier", laptops, 5, "2026-10-02");
  await move("Bought from the supplier", monitors, 8, "2026-10-02");
  await move("Given to new starters", laptops, -3, "2026-10-14");
  await move("Given to new starters", monitors, -2, "2026-10-14");
}

// 0.7 (S4): Northwind's contract entered twice, the second time as "northwind", for Duplicates and gaps.
export async function duplicateContract(sql: postgres.Sql, address: string) {
  const contracts = await appNamed(sql, address, "Customer contracts");
  const wade = await personId(sql, address, "wade");
  const rows = await asPerson(sql, address, wade, new Date(), (call) => listRows(call, contracts.key, "contracts"));
  const northwind = rows.find((r) => r.data.customer === "Northwind")!;
  const sheet = contracts.file.sheets.find((s) => s.id === "contracts")!;
  const typed = sheet.columns.filter((c) => !["computed", "step", "file"].includes(c.type)).map((c) => c.id);
  const values = Object.fromEntries(Object.entries(northwind.data).filter(([k, v]) => typed.includes(k) && v !== null && v !== undefined));
  await add(sql, ctxFor(address, wade), contracts.key, "contracts", { ...values, customer: "northwind" });
}

// A copy of Fernwood, then each of these on it.
export const fernwoodWith =
  (...extras: ((sql: postgres.Sql, address: string) => Promise<void>)[]) =>
  async (sql: postgres.Sql, address: string) => {
    await fernwood(sql, address);
    for (const x of extras) await x(sql, address);
  };
