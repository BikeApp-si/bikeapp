// A small sales company for the dashboard tests (G3): a Sales CRM whose reps each see only their own deals, its leads
// every deal, and Payroll, which only Ada sees. Today is Dec 9, 2026.
//   Ada (admin, sees all): 3 open deals; won $65,000 this month, $10,000 last month
//   Maya (her own):        2 open deals; won $40,000 this month, $10,000 last month
//   Omar (his own):        1 open deal;  won $25,000 this month, none last month
import type postgres from "postgres";
import type { CapabilityFile } from "../src/appfile/file.ts";
import { installApps, setupCompany } from "../src/kernel/company.ts";
import { importRows } from "../src/kernel/write.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";

export const TODAY = new Date("2026-12-09T15:00:00Z");
const NAMES = ["ada", "ben", "maya", "omar"] as const;
export const ID = Object.fromEntries(NAMES.map((n, i) => [n, `00000000-0000-4000-8000-0000000d${String(i + 1).padStart(4, "0")}`])) as Record<(typeof NAMES)[number], string>;
export const EMAIL = Object.fromEntries(NAMES.map((n) => [n, `${n}@sales.example`])) as Record<(typeof NAMES)[number], string>;

const sales = (): CapabilityFile => ({
  name: "Sales CRM",
  icon: "handshake",
  sheets: [
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      row: { one: "deal", many: "deals" },
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "owner", name: "Owner", type: "person", default: { kind: "creator" } },
        { id: "amount", name: "Amount", type: "money" },
        { id: "close", name: "Close date", type: "date" },
        { id: "stage", name: "Stage", type: "step" },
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
    { id: "leads", name: "Sales leads", members: { kind: "people", people: [ID.ada, ID.ben] }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" },
    { id: "reps", name: "Reps", members: { kind: "everyone" }, can: ["see", "add", "edit"], scope: "own", scopeColumns: { deals: { column: "owner" } } },
  ],
  rules: [],
  later: [],
});

const payroll = (): CapabilityFile => ({
  name: "Payroll",
  icon: "banknote",
  sheets: [{ id: "pay", name: "Pay", kind: "list", titleColumn: "who", columns: [{ id: "who", name: "Who", type: "text", required: true }, { id: "amount", name: "Amount", type: "money" }] }],
  roles: [{ id: "payroll", name: "Payroll", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "delete"], scope: "all" }],
  rules: [],
  later: [],
});

const DEALS: [string, keyof typeof ID, number, string, string | null][] = [
  ["Northwind", "maya", 40000, "won", "2026-12-03"],
  ["Brightline", "omar", 25000, "won", "2026-12-05"],
  ["Acme", "maya", 10000, "won", "2026-11-20"],
  ["Globex", "omar", 60000, "proposal", "2027-01-15"],
  ["Initech", "maya", 15000, "qualified", "2027-01-30"],
  ["Umbrella", "omar", 5000, "lost", "2026-11-10"],
  ["Hooli", "maya", 30000, "lead", null],
];

export async function seedSales(sql: postgres.Sql, company: string): Promise<void> {
  await sql.unsafe(`drop schema if exists ${q(schemaFor(company))} cascade`);
  await setupCompany(sql, company, [
    { id: ID.ada, name: "Ada Lovelace", email: EMAIL.ada, admin: true },
    { id: ID.ben, name: "Ben Carter", email: EMAIL.ben, admin: true },
    { id: ID.maya, name: "Maya Chen", email: EMAIL.maya },
    { id: ID.omar, name: "Omar Haddad", email: EMAIL.omar },
  ]);
  await sql.unsafe(`update ${q(schemaFor(company))}.company set name = 'Sales Co'`);
  const at = new Date("2026-12-01T09:00:00Z");
  await installApps(sql, company, [{ key: "sales", id: "sales", file: sales() }, { key: "payroll", id: "payroll", file: payroll() }], ID.ada, at);
  const ctx = { company, person: ID.ada, way: "import" as const, today: "2026-12-01", now: at };
  await importRows(sql, ctx, "sales", "deals", DEALS.map(([name, owner, dollars, stage, close]) => ({ values: { name, owner: ID[owner], amount: dollars * 100, stage, close } })));
  await importRows(sql, ctx, "payroll", "pay", [{ values: { who: "Maya Chen", amount: 900000 } }]);
}
