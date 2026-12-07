// Customize's flows (customize.spec.ts), each on its own copy of Fernwood, as Bike 1's tests/e2e/global-setup.ts
// seeds them: step 6 on fernwood-6; Sales leads added on fernwood-c1 and fernwood-c2 (C1, C2); Income and expenses
// added on fernwood-c3 (C3).
import { randomUUID } from "node:crypto";
import type postgres from "postgres";
import type { CapabilityFile } from "../../src/appfile/file.ts";
import { saveSuggestions } from "../../src/chat/customize-suggestions.ts";
import { installApp } from "../../src/kernel/company.ts";
import { schemaFor } from "../../src/tables/apply.ts";
import { q } from "../../src/tables/ddl.ts";
import { write } from "../../src/kernel/write.ts";
import { salesLeadsFile } from "../../test/fixtures.ts";
import { fernwood, type Seed } from "../seed.ts";

const TODAY = new Date("2026-10-27T15:00:00Z");
const idsOf = async (sql: postgres.Sql, address: string) => ((await fernwood(sql, address)) as { ids: Map<string, string> }).ids;

// Step 6 (6b): as Bike 1's seed leaves it, the apps' versions saved by Wade (the replay keeps no one's name on them)
// and Customer contracts' three chips written for its current version.
const step6: Seed = async (sql, address) => {
  const ids = await idsOf(sql, address);
  const S = q(schemaFor(address));
  await sql.unsafe(`update ${S}.app_versions set created_by = $1 where created_by is null`, [ids.get("wade")!]);
  const [contracts] = await sql.unsafe<{ id: string; version: number }[]>(`select a.id, a.version from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where v.file->>'name' = 'Customer contracts'`);
  await saveSuggestions(sql, address, contracts!.id, contracts!.version, ["Add a legal review for big contracts", "Remind owners earlier", "Let Lena see every contract"]);
};

// Bike 1's seedSalesLeads: Sales leads as the pilot had it (Lead owners see their own leads, Wade and Dev every lead),
// with a lead each for Rita and Leo.
const salesLeads: Seed = async (sql, address) => {
  const ids = await idsOf(sql, address);
  const wade = ids.get("wade")!;
  const app = randomUUID();
  await installApp(sql, address, { key: "sales-leads", id: app, file: salesLeadsFile([wade, ids.get("dev")!]) }, wade, TODAY);
  for (const [who, company] of [["rita", "Northwind"], ["leo", "Kova"]] as const)
    await write(sql, { company: address, person: wade, way: "screen", today: "2026-10-27", now: TODAY }, [{ kind: "add", app, sheet: "leads", values: { company, owner: ids.get(who)! } }]);
};

// Bike 1's tests/customize-c3.ts: Income and expenses with six entries (two without a category, none with a receipt).
const CATEGORIES = ["Sales", "Services", "Other income", "Salaries", "Software", "Travel", "Office", "Marketing", "Taxes", "Other"];
const options = (xs: string[]) => xs.map((n) => ({ id: n.toLowerCase().replace(/[^a-z0-9]+/g, "_"), name: n }));
function incomeExpensesFile(finance: string[]): CapabilityFile {
  return {
    name: "Income and expenses",
    icon: "wallet",
    sheets: [
      {
        id: "entries",
        name: "Entries",
        kind: "list",
        row: { one: "entry", many: "entries" },
        titleColumn: "description",
        columns: [
          { id: "description", name: "Description", type: "text", required: true },
          { id: "type", name: "Type", type: "choice", options: options(["Income", "Expense"]), required: true },
          { id: "category", name: "Category", type: "choice", options: options(CATEGORIES) },
          { id: "amount", name: "Amount", type: "money", required: true },
          { id: "date", name: "Date", type: "date", required: true, default: { kind: "today" } },
          { id: "paid_to", name: "Paid to or received from", type: "text" },
          { id: "recorded_by", name: "Recorded by", type: "person", default: { kind: "creator" } },
          { id: "receipt", name: "Receipt", type: "file" },
          { id: "notes", name: "Notes", type: "long_text" },
        ],
      },
    ],
    roles: [
      { id: "owner", name: "Finance", members: { kind: "people", people: finance }, can: ["see", "add", "edit", "customize"], scope: "all" },
      { id: "recorders", name: "Recorders", members: { kind: "column", sheet: "entries", column: "recorded_by" }, can: ["see", "add", "edit"], scope: "own", scopeColumns: { entries: { column: "recorded_by" } } },
    ],
    rules: [],
    later: [],
  };
}
const ENTRIES: [string, string, string | null, number, string, string][] = [
  ["Client retainer, Northwind", "income", "services", 1200000, "2026-10-01", "Northwind"],
  ["Figma, team plan", "expense", "software", 7500, "2026-10-03", "Figma"],
  ["Flights to Austin", "expense", "travel", 64000, "2026-10-08", "United"],
  ["Office snacks", "expense", null, 4200, "2026-10-10", "Costco"],
  ["test", "expense", null, 100, "2026-10-12", ""],
  ["Payroll, October", "expense", "salaries", 3800000, "2026-10-31", "Gusto"],
];
const incomeExpenses: Seed = async (sql, address) => {
  const ids = await idsOf(sql, address);
  const wade = ids.get("wade")!;
  const app = randomUUID();
  await installApp(sql, address, { key: "income-and-expenses", id: app, file: incomeExpensesFile([wade]) }, wade, TODAY);
  for (const [description, type, category, amount, date, paid_to] of ENTRIES)
    await write(sql, { company: address, person: wade, way: "screen", today: "2026-10-27", now: TODAY }, [{ kind: "add", app, sheet: "entries", values: { description, type, ...(category ? { category } : {}), amount, date, paid_to } }]);
};

export default {
  "fernwood-6": step6,
  "fernwood-c1": salesLeads,
  "fernwood-c2": salesLeads,
  "fernwood-c3": incomeExpenses,
} satisfies Record<string, Seed>;
