import type postgres from "postgres";
import { logEvent } from "../../kernel/events.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { ensureBilling, type PlanName } from "./credits.ts";
import { building } from "../../tenancy.ts";

// The Bike team's side of AI credits (Bike 1's hosted/ai/credit-admin.ts, P1): set a company's plan and grant top-ups
// agreed in writing, until there's a checkout. Run by the Bike team's own command, never from a company's pages. Each
// change is in the company's Audit log, by the Bike team, so its admins see it.

const PLANS: PlanName[] = ["business", "education", "enterprise"];

async function inCompany<T>(given: postgres.Sql, company: string, fn: (tx: postgres.TransactionSql, s: string) => Promise<T>): Promise<T> {
  // The Bike team's own command: as the owner, across companies.
  const sql = building(given);
  const [c] = await sql.unsafe(`select 1 from bike.companies where address = $1`, [company]);
  if (!c) throw new Error(`No company at ${company}.`);
  return sql.begin(async (tx) => {
    await ensureBilling(tx, company);
    const s = q(schemaFor(company));
    await tx.unsafe(`insert into ${s}.billing (one) values (true) on conflict (one) do nothing`);
    return fn(tx, s);
  });
}

const team = (by: string, details: Record<string, unknown> = {}) => ({ who: null, details: { by: "Bike team", name: by, ...details } });

export async function grantCredits(sql: postgres.Sql, company: string, credits: number, by: string, note?: string, at = new Date()) {
  if (!Number.isInteger(credits) || credits === 0) throw new Error("Credits must be a whole number other than 0.");
  return inCompany(sql, company, async (tx, s) => {
    await tx.unsafe(`insert into ${s}.ai_credit_grants (credits, kind, note, by, at) values ($1, $2, $3, $4, $5)`, [credits, credits > 0 ? "top_up" : "adjust", note ?? null, by, at.toISOString()]);
    await logEvent(tx, company, { at, event: "credits.granted", ...team(by, { credits, ...(note ? { note } : {}) }) });
  });
}

// A company's plan. It changes what a paid month comes with; it doesn't start the months again (paid does).
export async function setPlan(sql: postgres.Sql, company: string, plan: PlanName, by: string, monthlyCredits?: number, at = new Date()) {
  if (!PLANS.includes(plan)) throw new Error(`The plan is one of ${PLANS.join(", ")}.`);
  if (plan === "enterprise" && !(Number.isInteger(monthlyCredits) && monthlyCredits! > 0)) throw new Error("Enterprise needs its monthly credits.");
  return inCompany(sql, company, async (tx, s) => {
    await tx.unsafe(`update ${s}.billing set plan = $1, monthly_credits = $2`, [plan, plan === "enterprise" ? monthlyCredits! : null]);
    await logEvent(tx, company, { at, event: "billing.plan_set", ...team(by, { plan, ...(plan === "enterprise" ? { monthlyCredits } : {}) }) });
  });
}

// The company pays from now: its trial is over and its paid months start today (5,000 the first, 2,500 after).
export async function markPaid(sql: postgres.Sql, company: string, by: string, at = new Date()) {
  return inCompany(sql, company, async (tx, s) => {
    const [b] = await tx.unsafe<{ paid_at: Date | null }[]>(`select paid_at from ${s}.billing for update`);
    if (b?.paid_at) throw new Error(`${company} is paid already.`);
    await tx.unsafe(`update ${s}.billing set paid_at = $1`, [at.toISOString()]);
    await logEvent(tx, company, { at, event: "billing.paid", ...team(by) });
  });
}
