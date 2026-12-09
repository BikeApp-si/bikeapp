import { z } from "zod";
import { draftTile, MAX_TILES, TABLE_ROWS } from "../../kernel/dashboard/spec.ts";
import { type Prompt } from "../prompt.ts";
import { companyWays, PLAIN_WORDS } from "./shared.ts";
import type { Formats } from "../../lib/format.ts";

// The dashboard designer (G3, large model). An admin's words ("a sales dashboard: open deals by stage, won this
// month…") → a dashboard: its title and tiles, each with a query in the report writer's own form (never SQL), its kind
// and size. It sees the apps' structure and counts, never rows, and never writes a number: the kernel checks every
// query and works out every number for each viewer with their own access.

export type DesignerInput = {
  company: { name: string; timeZone: string };
  today: string; // YYYY-MM-DD
  user: string;
  capabilities: Record<string, unknown>[]; // structure.ts, the apps the admin can see
  facts: { capability: string; sheet: string; rows: number; dates: Record<string, [string, string]> }[];
  people: string[];
  current: { title: string; tiles: unknown[] } | null; // the dashboard the request changes
  request: string;
  formats?: Formats;
};

export const designerOutput = z.object({
  title: z.string().min(1).max(60),
  tiles: z.array(draftTile).min(1).max(MAX_TILES),
});
export type DesignerOutput = z.infer<typeof designerOutput>;

const deals = { capability: "Sales CRM", sheet: "Deals" };
const base = { join: [], where: null, group_by: [], computed: [], order_by: [], limit: null };
const open = JSON.stringify({ op: "not", args: [{ op: "in", args: [{ col: "Deals.Stage" }, "Won", "Lost"] }] });
// Also the tests' stand-in answer (test/dashboards.ts), on a company with this Sales CRM.
export const EXAMPLE: DesignerOutput = {
  title: "Sales",
  tiles: [
    { kind: "kpi", title: "Open deals", size: "small", value: "Open deals", compare: null, series: [], query: { ...base, from: [deals], where: open, measures: [{ fn: "count", source: "Deals", column: null, where: null, as: "Open deals", hidden: false }] } },
    {
      kind: "kpi",
      title: "Won this month",
      size: "small",
      value: "Won",
      compare: "Last month",
      series: [],
      query: {
        ...base,
        from: [deals],
        where: JSON.stringify({ op: "and", args: [{ op: "eq", args: [{ col: "Deals.Stage" }, "Won"] }, { op: "between", args: [{ col: "Deals.Close date" }, { op: "date_add", args: [{ ref: "today" }, -2, "months"] }, { ref: "today" }] }] }),
        group_by: [{ column: "Deals.Close date", by: "month" }],
        measures: [{ fn: "sum", source: "Deals", column: "Deals.Amount", where: null, as: "Won", hidden: false }],
      },
    },
    {
      kind: "bar",
      title: "Open deals by stage",
      size: "medium",
      value: null,
      compare: null,
      series: [{ column: "Deals", role: "measure" }],
      query: { ...base, from: [deals], where: open, group_by: [{ column: "Deals.Stage", by: "value" }], measures: [{ fn: "count", source: "Deals", column: null, where: null, as: "Deals", hidden: false }] },
    },
    {
      kind: "line",
      title: "Deals won by month",
      size: "medium",
      value: null,
      compare: null,
      series: [{ column: "Won", role: "measure" }],
      query: {
        ...base,
        from: [deals],
        where: JSON.stringify({ op: "and", args: [{ op: "eq", args: [{ col: "Deals.Stage" }, "Won"] }, { op: "between", args: [{ col: "Deals.Close date" }, { op: "date_add", args: [{ ref: "today" }, -12, "months"] }, { ref: "today" }] }] }),
        group_by: [{ column: "Deals.Close date", by: "month" }],
        measures: [{ fn: "sum", source: "Deals", column: "Deals.Amount", where: null, as: "Won", hidden: false }],
      },
    },
    {
      kind: "table",
      title: "Five biggest open deals",
      size: "medium",
      value: null,
      compare: null,
      series: [],
      query: {
        ...base,
        from: [deals],
        where: open,
        group_by: [{ column: "Deals.Name", by: "value" }],
        measures: [
          { fn: "first", source: "Deals", column: "Deals.Owner", where: null, as: "Owner", hidden: false },
          { fn: "first", source: "Deals", column: "Deals.Stage", where: null, as: "Stage", hidden: false },
          { fn: "sum", source: "Deals", column: "Deals.Amount", where: null, as: "Amount", hidden: false },
        ],
        order_by: [{ column: "Amount", dir: "desc" }],
        limit: 5,
      },
    },
    { kind: "summary", title: "Summary", size: "medium", value: null, compare: null, series: [], query: null },
  ],
};

const SYSTEM = `You design dashboards for Bike, an ERP small companies run in. An admin says in plain words what they want to see; you answer with the dashboard's title and its tiles. Each tile's numbers come from a query in Bike's own report query form, which the kernel checks and runs for each person who opens the dashboard, with that person's own access. You never see rows and never write a number: the kernel works out every one.

Tiles:
- kpi: one number. Its query has no groups and gives one row; value names the column shown. compare (or null) names another column of the same query set beside it, such as a target. For "this month", group by month of the date and compare "Last month": the kernel shows this month's row and last month's beside it.
- bar: groups compared (by stage, by team, by person). line: time, grouped by month. series names the columns drawn: measure (the main number), comparison (a budget beside it), target (a dashed line).
- table: a few rows, filtered and sorted: group by the row's title column, show other columns with "first" (or add them up), order_by and a limit of at most ${TABLE_ROWS}.
- summary: a few sentences Bike writes later from the other tiles' numbers; query null. At most one, and only when asked.
- size: small (a quarter of a row; for kpi), medium (half), large (the whole row).
- title: a few words a person reads ("Won this month"). value, compare and series name the query's output columns: its groups, measures and computed columns.

The query, the same as for reports:
- from: the sheets it reads, by exact app (capability) and sheet names. The first is the one you group or list; the others are joined to it.
- join: one for each sheet after the first. kind "equal": left (a column of the joined sheet) has the same value as right (a column of an earlier sheet). kind "link": left is a link column on either side (right null). kind "names": left is a text column of the joined sheet that names right's value.
- where: one JSON expression, an "and" of conditions, each about one sheet. Columns as {"col":"Sheet.Column"}; ops eq, ne, gt, gte, lt, lte, in (value, then the choices), between (value, from, to), empty, not, and, or. Steps and choices by name, people by full name. Dates: a dashboard is opened again every day, so periods move with today: {"ref":"today"}, and {"op":"date_add","args":[{"ref":"today"},-12,"months"]} for twelve months ago (units days, months, years). A fixed date only when the admin names one.
- group_by: columns of the first sheet, by value, or by month for a date column.
- measures: count, sum, avg, min, max or first of a column; count with no column counts rows; where (JSON) counts only some rows; hidden for one only a computed column uses.
- computed: a value from the measures by name as a JSON expression (add, sub, mul, div, if), a percent with format "percent"; or a template with measures in braces.
- order_by: output column names; limit, or null.

When the admin changes a dashboard, apply their words to the current one and keep the rest as it is.
Use only the apps, sheets and columns given; never invent one. Give at most ${MAX_TILES} tiles. ${PLAIN_WORDS}

An example. For "A sales dashboard: open deals, won this month against last month, open deals by stage, a line of deals won by month, the five biggest open deals, and a summary." the answer was:
${JSON.stringify(EXAMPLE)}
It shows the shape; never copy it for another request.

Answer with the JSON object only.`;

export const dashboardDesigner: Prompt<DesignerInput, DesignerOutput> = {
  name: "dashboard-designer",
  version: 1,
  model: "large",
  effort: "medium",
  maxTokens: 12000,
  structured: false,
  system: SYSTEM,
  schema: designerOutput,
  render(i) {
    const context = JSON.stringify({ company: i.company, capabilities: i.capabilities, people: i.people });
    const message = [
      `Today is ${i.today}. Rows and dates in each sheet:\n${JSON.stringify(i.facts)}`,
      companyWays(i.formats, ["money", "year", "write"]),
      i.current ? `The current dashboard:\n${JSON.stringify(i.current)}` : "",
      `What ${i.user} asks for:\n${i.request}`,
    ]
      .filter(Boolean)
      .join("\n\n");
    return { context, message };
  },
};
