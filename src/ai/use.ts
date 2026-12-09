import type postgres from "postgres";
import { mustBeAdmin } from "../kernel/settings.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";

// Settings › AI's "This month" (Bike 1's O3, docs/design/o3/a-ai-tab.png): the company's AI calls this calendar month
// (UTC), their cost in dollars at Anthropic's list prices (prices.ts, logged with each call), what they were for and
// the newest ones. The open Bike's monthly cap reads the same total.

const PURPOSE: Record<string, string> = {
  "workspace-planner": "Building and changing apps", "capability-designer": "Building and changing apps", "logic-writer": "Building and changing apps",
  "import-mapping": "Building and changing apps", "import-question": "Building and changing apps", "customize-planner": "Building and changing apps",
  "customize-router": "Building and changing apps", "customize-guide": "Building and changing apps", "customize-advisor": "Building and changing apps",
  "customize-suggestions": "Building and changing apps", "company-rule-writer": "Building and changing apps",
  "report-writer": "Reports", "report-sentence": "Reports", "dashboard-designer": "Dashboards", "dashboard-summary": "Dashboards",
  "tutorial-writer": "How to use",
  "ontology-writer": "Ontology", "coherence-check": "Ontology",
  "filter-words": "Filters and forms", "read-into-fields": "Filters and forms",
  "setup-reader": "Setup",
  "ai-step": "AI steps",
};
// One call's "what", before its app's name: "Customize · Customer contracts".
const WHAT: Record<string, string> = {
  "workspace-planner": "Building", "capability-designer": "Building", "logic-writer": "Building", "import-mapping": "Importing", "import-question": "Importing",
  "customize-planner": "Customize", "customize-router": "Customize", "customize-guide": "Customize", "customize-advisor": "Customize",
  "customize-suggestions": "Customize", "company-rule-writer": "Company rules", "report-writer": "Report", "report-sentence": "Report", "dashboard-designer": "Dashboard", "dashboard-summary": "Dashboard",
  "tutorial-writer": "How to use", "ontology-writer": "Ontology", "coherence-check": "Ontology", "filter-words": "Filters",
  "read-into-fields": "Reading a document", "setup-reader": "Setup", "ai-step": "AI step",
};
export const purposeOf = (prompt: string) => PURPOSE[prompt] ?? "Other";

export function monthOf(now: Date): { start: Date; end: Date } {
  return { start: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), end: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)) };
}

type Db = postgres.Sql | postgres.TransactionSql;

// This month's dollars, for the cap.
export async function spentThisMonth(sql: Db, company: string, now = new Date()): Promise<number> {
  const { start, end } = monthOf(now);
  const [r] = await sql.unsafe<{ usd: string }[]>(`select coalesce(sum(cost_usd), 0) as usd from ${q(schemaFor(company))}.ai_calls where at >= $1 and at < $2`, [start.toISOString(), end.toISOString()]);
  return Number(r?.usd ?? 0);
}

export type AiUse = {
  from: Date;
  usd: number;
  byPurpose: { what: string; calls: number; usd: number }[];
  newest: { at: Date; what: string; who: string; usd: number }[];
};

// Admins only, like the rest of Settings.
export async function aiUse(sql: postgres.Sql, company: string, by: string, now = new Date()): Promise<AiUse> {
  const s = q(schemaFor(company));
  const { start, end } = monthOf(now);
  const calls = await sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    return tx.unsafe<{ prompt: string; usd: string; at: Date; who: string | null; app: string | null }[]>(
      `select c.prompt, c.cost_usd as usd, c.at, p.name as who, v.file ->> 'name' as app
       from ${s}.ai_calls c
       left join ${s}.people p on p.id = c.person
       left join ${s}.apps a on a.id = c.app
       left join ${s}.app_versions v on v.app = a.id and v.version = a.version
       where c.at >= $1 and c.at < $2
       order by c.at desc, c.seq desc`,
      [start.toISOString(), end.toISOString()],
    );
  });
  const groups = new Map<string, { what: string; calls: number; usd: number }>();
  let usd = 0;
  for (const c of calls) {
    const what = purposeOf(c.prompt);
    const g = groups.get(what) ?? { what, calls: 0, usd: 0 };
    g.calls++;
    g.usd += Number(c.usd);
    usd += Number(c.usd);
    groups.set(what, g);
  }
  return {
    from: start,
    usd,
    byPurpose: [...groups.values()].sort((a, b) => b.usd - a.usd || a.what.localeCompare(b.what)),
    newest: calls.slice(0, 20).map((c) => ({ at: c.at, what: c.app ? `${WHAT[c.prompt] ?? "Other"} · ${c.app}` : (WHAT[c.prompt] ?? "Other"), who: c.who ?? "Bike", usd: Number(c.usd) })),
  };
}
