// Fernwood's report history for the Step 11 tests (11a–11g, 12d), from Bike 1's seed/history: the rows the report
// screens add up, made with the same lists and the same split, so the numbers are the screens':
//   11c  Q4 so far by team, as of Oct 26 10:02: Budget $140,000, Spent $95,300, 128 purchases
//   11e  Engineering by month: Jul $18,200, Aug $21,500, Sep $19,800, Oct $49,200 (41 purchases)
//   11f  November starters: Ana (Nov 2), Leo (Nov 10), Mei (Nov 16), their onboarding and laptops
//   11g  Cloud expenses: Jul $4,100, Aug $4,400, Sep $4,700, Oct 1–26 $5,200 (16 expenses)
//   12d  After Oct 26 10:02, 11 more purchases: $101,900 and 139 purchases when run again
// The apps are only what those reports read (a purchase's Total is kept on it, not added up from its lines), plus
// Customer contracts, which is Wade's and not Lena's. Rows come in as imports, at the times Bike 1's seed gives them.
import type postgres from "postgres";
import type { CapabilityFile } from "../src/appfile/file.ts";
import type { ReportQuery } from "../src/kernel/report/schema.ts";
import { installApps, setupCompany } from "../src/kernel/company.ts";
import { importRows } from "../src/kernel/write.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { contractsFile } from "./fixtures.ts";

export const REPORT_ASKED = new Date("2026-10-26T15:02:00Z"); // 12c: Oct 26, 10:02 in Chicago
export const NEXT_DAY = new Date("2026-10-27T15:00:00Z"); // 12d: Oct 27, 10:00
const IMPORTED = new Date("2026-10-12T10:00:00Z");

export const STEP11 = {
  byTeam: "Show spend by team this quarter against each team’s budget.",
  engineering: "Show Engineering month by month since July.",
  starters: "Who starts in November, and are their onboarding and laptop ready?",
  cloud: "How much did we spend on cloud in 2025?",
};

const counted = { op: "in" as const, args: [{ col: "Purchases.Status" }, "Approved", "Ordered", "Received"] };
// 11c: Q4 so far by team, against each team's Q4 budget (Bike 1's seed/history/reports.ts).
export const BY_TEAM: ReportQuery = {
  from: [{ capability: "Spend", sheet: "Purchases", as: null }, { capability: "Tools and budgets", sheet: "Budgets", as: null }],
  join: [{ source: "Budgets", on: { equal: ["Budgets.Team", "Purchases.Team"] } }],
  where: { op: "and", args: [counted, { op: "between", args: [{ col: "Purchases.Date" }, "2026-10-01", { ref: "today" }] }, { op: "eq", args: [{ col: "Budgets.Quarter" }, "Q4"] }] },
  groupBy: [{ column: "Purchases.Team" }],
  measures: [
    { fn: "sum", source: "Budgets", column: "Budgets.Budget", where: null, as: "Budget", hidden: false },
    { fn: "sum", source: "Purchases", column: "Purchases.Total", where: null, as: "Spent", hidden: false },
  ],
  computed: [
    { as: "Left", expr: { op: "sub", args: [{ col: "Budget" }, { col: "Spent" }] }, template: null, empty: null, format: "money" },
    { as: "Used", expr: { op: "mul", args: [{ op: "div", args: [{ col: "Spent" }, { col: "Budget" }] }, 100] }, template: null, empty: null, format: "percent" },
  ],
  orderBy: [{ column: "Spent", dir: "desc" }],
  limit: null,
};
// Bike 1's other Step 11 queries (seed/history/reports.ts), as they are.
const base = { join: [], groupBy: [], measures: [], computed: [], orderBy: [], limit: null, where: null } satisfies Partial<ReportQuery>;
// 11e: Engineering by month since July, against a third of each quarter's budget.
export const ENGINEERING: ReportQuery = {
  ...base,
  from: [{ capability: "Spend", sheet: "Purchases", as: null }, { capability: "Tools and budgets", sheet: "Budgets", as: null }],
  join: [{ source: "Budgets", on: { equal: ["Budgets.Team", "Purchases.Team"] } }],
  where: { op: "and", args: [counted, { op: "eq", args: [{ col: "Purchases.Team" }, "Engineering"] }, { op: "between", args: [{ col: "Purchases.Date" }, "2026-07-01", { ref: "today" }] }, { op: "eq", args: [{ col: "Budgets.Quarter" }, "Q4"] }] },
  groupBy: [{ month: "Purchases.Date" }],
  measures: [
    { fn: "sum", source: "Purchases", column: "Purchases.Total", where: null, as: "Spent", hidden: false },
    { fn: "sum", source: "Budgets", column: "Budgets.Budget", where: null, as: "Quarter budget", hidden: true },
  ],
  computed: [{ as: "Budget", expr: { op: "div", args: [{ col: "Quarter budget" }, 3] }, template: null, empty: null, format: "money" }],
};
// 11f: November starters, their first week and their laptop (needs seedReportHistory's `hiring`).
export const STARTERS: ReportQuery = {
  ...base,
  from: [
    { capability: "Hiring", sheet: "Candidates", as: null },
    { capability: "Onboarding", sheet: "Plans", as: null },
    { capability: "Onboarding", sheet: "Tasks", as: null },
    { capability: "Spend", sheet: "Purchases", as: null },
  ],
  join: [
    { source: "Plans", on: { equal: ["Plans.Name", "Candidates.Name"] } },
    { source: "Tasks", on: { link: "Tasks.Plan" } },
    { source: "Purchases", on: { names: ["Purchases.What", "Candidates.Name"] } },
  ],
  where: { op: "between", args: [{ col: "Candidates.Start date" }, "2026-11-01", "2026-11-30"] },
  groupBy: [{ column: "Candidates.Name" }, { column: "Candidates.Opening" }, { column: "Candidates.Start date" }],
  measures: [
    { fn: "count", source: "Tasks", column: null, where: null, as: "Tasks", hidden: true },
    { fn: "count", source: "Tasks", column: null, where: { op: "eq", args: [{ col: "Tasks.Status" }, "Done"] }, as: "Done", hidden: true },
    { fn: "first", source: "Purchases", column: "Purchases.Status", where: null, as: "Laptop status", hidden: true },
  ],
  computed: [
    { as: "Onboarding", expr: null, template: "{Done} of {Tasks} tasks done", empty: "Not started", format: "text" },
    { as: "Laptop", expr: null, template: "{Laptop status}", empty: "No request", format: "text" },
  ],
  orderBy: [{ column: "Start date", dir: "asc" }],
};
// 11g: cloud expenses by month (Spend has them only from Jul 1, 2026).
export const CLOUD_REPORT: ReportQuery = {
  ...base,
  from: [{ capability: "Spend", sheet: "Expenses", as: null }],
  where: { op: "and", args: [{ op: "eq", args: [{ col: "Expenses.Category" }, "Cloud"] }, { op: "between", args: [{ col: "Expenses.Date" }, "2025-01-01", { ref: "today" }] }] },
  groupBy: [{ month: "Expenses.Date" }],
  measures: [{ fn: "sum", source: "Expenses", column: "Expenses.Amount", where: null, as: "Cloud", hidden: false }],
};

const NAMES = ["wade", "lena", "maya", "krishna", "priya", "omar", "nina", "dev", "rita", "jon", "aisha"] as const;
type Name = (typeof NAMES)[number];
export const ID = Object.fromEntries(NAMES.map((n, i) => [n, `00000000-0000-4000-8000-00000000f${String(i + 1).padStart(3, "0")}`])) as Record<Name, string>;
const FULL: Record<Name, string> = { wade: "Wade Wilson", lena: "Lena Park", maya: "Maya Chen", krishna: "Krishna Rao", priya: "Priya Shah", omar: "Omar Haddad", nina: "Nina Brooks", dev: "Dev Patel", rita: "Rita Gomez", jon: "Jon Bell", aisha: "Aisha Khan" };

const TEAMS = ["engineering", "marketing", "sales", "operations", "people"].map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1) }));
type Team = "engineering" | "marketing" | "sales" | "operations" | "people";

const finance = (people: string[]) => [{ id: "finance", name: "Finance", members: { kind: "people" as const, people }, can: ["see" as const, "add" as const, "edit" as const, "delete" as const, "move_steps" as const], scope: "all" as const }];

const spend = (): CapabilityFile => ({
  name: "Spend",
  icon: "wallet",
  description: "Expenses and purchases",
  sheets: [
    {
      id: "purchases",
      name: "Purchases",
      kind: "list",
      row: { one: "purchase", many: "purchases" },
      titleColumn: "what",
      columns: [
        { id: "what", name: "What", type: "text", required: true },
        { id: "team", name: "Team", type: "choice", options: TEAMS },
        { id: "date", name: "Date", type: "date" },
        { id: "supplier", name: "Supplier", type: "text" },
        { id: "total", name: "Total", type: "money" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "submitted", name: "Submitted", start: true },
        { id: "approved", name: "Approved" },
        { id: "ordered", name: "Ordered" },
        { id: "received", name: "Received", end: "final" },
        { id: "rejected", name: "Rejected", end: "exit" },
      ],
    },
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      row: { one: "expense", many: "expenses" },
      titleColumn: "what",
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "date", name: "Date", type: "date", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "category", name: "Category", type: "choice", options: ["Meals", "Travel", "Software", "Cloud", "Office", "Other"].map((n) => ({ id: n.toLowerCase(), name: n })) },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "submitted", name: "Submitted", start: true },
        { id: "approved", name: "Approved" },
        { id: "paid", name: "Paid", end: "final" },
        { id: "rejected", name: "Rejected", end: "exit" },
      ],
    },
  ],
  roles: finance([ID.lena, ID.wade]),
  rules: [],
  later: [],
});

const budgets = (): CapabilityFile => ({
  name: "Tools and budgets",
  icon: "wrench",
  sheets: [
    {
      id: "budgets",
      name: "Budgets",
      kind: "list",
      row: { one: "budget", many: "budgets" },
      titleColumn: "quarter",
      columns: [
        { id: "team", name: "Team", type: "choice", options: TEAMS, required: true },
        { id: "quarter", name: "Quarter", type: "text", required: true },
        { id: "budget", name: "Budget", type: "money", required: true },
      ],
    },
  ],
  roles: finance([ID.lena, ID.wade, ID.krishna]),
  rules: [],
  later: [],
});

const onboarding = (): CapabilityFile => ({
  name: "Onboarding",
  icon: "user-plus",
  sheets: [
    {
      id: "plans",
      name: "Plans",
      kind: "list",
      row: { one: "plan", many: "plans" },
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "start_date", name: "Start date", type: "date" },
      ],
    },
    {
      id: "tasks",
      name: "Tasks",
      kind: "list",
      row: { one: "task", many: "tasks" },
      titleColumn: "task",
      columns: [
        { id: "plan", name: "Plan", type: "link", link: { sheet: "plans" }, required: true },
        { id: "task", name: "Task", type: "text", required: true },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "to_do", name: "To do", start: true },
        { id: "done", name: "Done", end: "final" },
      ],
    },
  ],
  roles: finance([ID.lena, ID.wade]),
  rules: [],
  later: [],
});

// Only for the report history's own test (11f): the starters' candidate rows. Kept out of the other report tests,
// whose recorded prompts list the apps an admin can see.
const hiring = (): CapabilityFile => ({
  name: "Hiring",
  icon: "users",
  sheets: [
    {
      id: "openings",
      name: "Openings",
      kind: "list",
      row: { one: "opening", many: "openings" },
      titleColumn: "role",
      columns: [{ id: "role", name: "Role", type: "text", required: true }],
    },
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      row: { one: "candidate", many: "candidates" },
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "opening", name: "Opening", type: "link", link: { sheet: "openings" } },
        { id: "start_date", name: "Start date", type: "date" },
      ],
    },
  ],
  roles: finance([ID.lena, ID.wade]),
  rules: [],
  later: [],
});

// ── Bike 1's lists, as they are ──

const ASKER: Record<Team, Name[]> = { engineering: ["priya", "maya", "omar"], marketing: ["nina", "dev"], sales: ["rita", "dev"], operations: ["krishna", "jon"], people: ["aisha"] };
const SUPPLIERS: Record<Team, string[]> = {
  engineering: ["AWS", "JetBrains", "GitHub", "Apple", "Datadog", "Linear"],
  marketing: ["Google Ads", "LinkedIn", "Canva", "Vimeo", "Printful"],
  sales: ["Salesforce", "Gong", "Apollo", "Delta", "Hilton"],
  operations: ["Staples", "WeWork", "FedEx", "Dell"],
  people: ["Lattice", "Greenhouse", "Eventbrite"],
};
const ITEMS: Record<Team, string[]> = {
  engineering: ["Cloud hosting", "IDE licenses", "CI minutes", "Test devices", "Monitoring", "Issue tracker seats"],
  marketing: ["Search ads", "Sponsored posts", "Design seats", "Video hosting", "Event swag"],
  sales: ["CRM seats", "Call recording", "Prospect data", "Client travel", "Hotel"],
  operations: ["Office supplies", "Meeting rooms", "Shipping", "Monitors"],
  people: ["Review software", "Job posts", "Team event"],
};

// n whole-dollar amounts adding up to total exactly, varied but the same every run.
function split(total: number, n: number, salt: number): number[] {
  const weights = Array.from({ length: n }, (_, i) => 3 + ((i * 7 + salt * 5) % 9));
  const sum = weights.reduce((a, b) => a + b, 0);
  const out = weights.map((w) => Math.max(10, Math.round((total * w) / sum / 10) * 10));
  out[n - 1] = total - out.slice(0, -1).reduce((a, b) => a + b, 0);
  return out;
}

const day = (month: number, d: number) => `2026-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const COUNTED = ["approved", "ordered", "received"] as const;
type Purchase = { what: string; team: Team; by: Name; date: string; supplier: string; status: string; dollars: number };

function month(team: Team, m: number, total: number, n: number, lastDay: number): Purchase[] {
  return split(total, n, m + team.length).map((dollars, i) => ({
    what: `${ITEMS[team][i % ITEMS[team].length]}`,
    team,
    by: ASKER[team][i % ASKER[team].length]!,
    date: day(m, 1 + ((i * 5 + m) % lastDay)),
    supplier: SUPPLIERS[team][i % SUPPLIERS[team].length]!,
    status: COUNTED[(i + m) % 3]!,
    dollars,
  }));
}

const PURCHASES: Purchase[] = [
  ...month("engineering", 7, 18_200, 9, 28),
  ...month("engineering", 8, 21_500, 10, 28),
  ...month("engineering", 9, 19_800, 9, 28),
  ...[1, 2, 3].map((i) => ({ what: `Yearly license ${i === 1 ? "(JetBrains)" : i === 2 ? "(GitHub)" : "(Datadog)"}`, team: "engineering" as Team, by: "priya" as Name, date: day(10, 2 + i * 4), supplier: ["JetBrains", "GitHub", "Datadog"][i - 1]!, status: "approved", dollars: 8_200 })),
  { what: "Laptop for Ana Ruiz", team: "engineering", by: "priya", date: day(10, 19), supplier: "Apple", status: "ordered", dollars: 2_400 },
  ...month("engineering", 10, 22_200, 9, 26),
  ...month("marketing", 10, 21_800, 38, 26),
  ...month("sales", 10, 14_100, 34, 26),
  ...month("operations", 10, 6_300, 25, 26),
  ...month("people", 10, 3_900, 18, 26),
  ...[7, 8, 9].flatMap((m) => [month("marketing", m, 6_000, 6, 28), month("sales", m, 8_000, 6, 28), month("operations", m, 4_000, 5, 28), month("people", m, 2_500, 4, 28)].flat()),
  ...([["marketing", 1_200], ["marketing", 640], ["sales", 2_300], ["sales", 410], ["engineering", 3_100], ["operations", 520]] as const).map(([team, dollars], i) => ({
    what: `${ITEMS[team][i % ITEMS[team].length]} (duplicate)`,
    team,
    by: ASKER[team][0]!,
    date: day(10, 4 + i * 3),
    supplier: SUPPLIERS[team][0]!,
    status: "rejected",
    dollars,
  })),
  { what: "Laptop for Mei Chen", team: "engineering", by: "wade", date: day(10, 22), supplier: "Apple", status: "submitted", dollars: 2_400 },
];

const LATER: Purchase[] = (
  [
    ["engineering", 3_200, 3],
    ["marketing", 1_500, 2],
    ["sales", 900, 2],
    ["operations", 700, 2],
    ["people", 300, 2],
  ] as const
).flatMap(([team, total, n]) => split(total, n, 4).map((dollars, i) => ({ what: ITEMS[team][(i + 2) % ITEMS[team].length]!, team, by: ASKER[team][0]!, date: day(10, 26 + (i % 2)), supplier: SUPPLIERS[team][i]!, status: "approved", dollars })));

const BUDGETS: [Team, string, number][] = [
  ["engineering", "Q3", 60_000], ["marketing", "Q3", 24_000], ["sales", "Q3", 30_000], ["operations", "Q3", 15_000], ["people", "Q3", 9_000],
  ["engineering", "Q4", 60_000], ["marketing", "Q4", 25_000], ["sales", "Q4", 30_000], ["operations", "Q4", 15_000], ["people", "Q4", 10_000],
];
const CLOUD: [number, number, number][] = [[7, 4_100, 28], [8, 4_400, 28], [9, 4_700, 28], [10, 5_200, 24]];
const CLOUD_VENDORS = ["AWS", "Google Cloud", "Datadog", "Vercel"];

// The six onboarding tasks of a plan, the first `done` of them Done.
const TASKS = ["Laptop and accounts", "Design tools", "Meet the team", "First design review", "Product walkthrough", "30-day check-in"];

// A Fernwood with the report history, as Wade's company at this address.
export async function seedReportHistory(sql: postgres.Sql, company: string, opts: { hiring?: boolean } = {}): Promise<void> {
  await sql.unsafe(`drop schema if exists "${schemaFor(company)}" cascade`);
  await setupCompany(
    sql,
    company,
    NAMES.map((n) => ({ id: ID[n], name: FULL[n], email: `${n}@fernwood.dev`, admin: n === "wade" || n === "lena" })),
    { timeZone: "America/Chicago" },
  );
  await sql.unsafe(`update "${schemaFor(company)}".company set name = 'Fernwood Labs', short_name = 'Fernwood'`);
  await installApps(
    sql,
    company,
    [
      { key: "contracts", id: "contracts", file: contractsFile([ID.wade]) },
      { key: "spend", id: "spend", file: spend() },
      { key: "tools", id: "tools", file: budgets() },
      { key: "onboarding", id: "onboarding", file: onboarding() },
      ...(opts.hiring ? [{ key: "hiring", id: "hiring", file: hiring() }] : []),
    ],
    ID.wade,
    IMPORTED,
  );
  const ctx = (at: Date) => ({ company, person: ID.wade, way: "import" as const, today: at.toISOString().slice(0, 10), now: at });
  const purchases = (list: Purchase[], at: Date) =>
    importRows(sql, ctx(at), "spend", "purchases", list.map((p) => ({ values: { what: p.what, team: p.team, date: p.date, supplier: p.supplier, total: p.dollars * 100, status: p.status } })));
  await purchases(PURCHASES, IMPORTED);
  await purchases(LATER.slice(0, 6), new Date("2026-10-26T19:30:00Z"));
  await purchases(LATER.slice(6), new Date("2026-10-27T14:10:00Z"));
  await importRows(
    sql,
    ctx(IMPORTED),
    "spend",
    "expenses",
    CLOUD.flatMap(([m, total, last]) =>
      split(total, 4, m).map((dollars, i) => ({ values: { what: `${CLOUD_VENDORS[i]}, ${["July", "August", "September", "October"][m - 7]}`, date: day(m, Math.min(last, 3 + i * 7)), amount: dollars * 100, category: "cloud", status: "paid" } })),
    ),
  );
  await importRows(sql, ctx(IMPORTED), "tools", "budgets", BUDGETS.map(([team, quarter, dollars]) => ({ values: { team, quarter, budget: dollars * 100 } })));
  const plans = await importRows(sql, ctx(IMPORTED), "onboarding", "plans", [
    { values: { name: "Ana Ruiz", start_date: "2026-11-02" } },
    { values: { name: "Leo Grant", start_date: "2026-11-10" } },
    { values: { name: "Mei Chen", start_date: "2026-11-16" } },
  ]);
  const [ana, , mei] = plans.rows;
  await importRows(sql, ctx(IMPORTED), "onboarding", "tasks", [
    ...TASKS.map((task, i) => ({ values: { plan: ana, task, status: i < 4 ? "done" : "to_do" } })),
    ...TASKS.map((task, i) => ({ values: { plan: mei, task, status: i === 2 ? "done" : "to_do" } })),
  ]);
  if (opts.hiring) {
    const openings = await importRows(sql, ctx(IMPORTED), "hiring", "openings", ["Senior backend engineer", "Sales executive", "Product designer"].map((role) => ({ values: { role } })));
    await importRows(sql, ctx(IMPORTED), "hiring", "candidates", [
      { values: { name: "Ana Ruiz", opening: openings.rows[0], start_date: "2026-11-02" } },
      { values: { name: "Leo Grant", opening: openings.rows[1], start_date: "2026-11-10" } },
      { values: { name: "Mei Chen", opening: openings.rows[2], start_date: "2026-11-16" } },
      { values: { name: "Sam Ortiz", opening: openings.rows[0], start_date: "2026-12-01" } },
    ]);
  }
  await importRows(sql, ctx(IMPORTED), "contracts", "contracts", [
    { values: { customer: "Northwind", value: 3_840_000, start: "2025-11-15", owner: ID.wade } },
    { values: { customer: "Brightline", value: 5_760_000, start: "2025-02-03", owner: ID.wade } },
  ]);
}
