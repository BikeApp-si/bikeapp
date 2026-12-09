import type postgres from "postgres";
import type { AiEdition } from "../../ai/edition.ts";
import { mustBeAdmin } from "../../kernel/settings.ts";
import { schemaFor } from "../../tables/apply.ts";
import { q } from "../../tables/ddl.ts";
import { lockSql } from "../../tables/security.ts";
import { ownerFor } from "../../tenancy.ts";
import { CREDITS, creditsFor, TRIAL_DAYS } from "../pricing.ts";

// AI credits (Bike 1's hosted/ai/credits.ts, P1): what a company may spend on AI this month, and what it has. One plan,
// with a free trial: a new company is on its 30-day trial with 1,000 credits; once the Bike team marks it paid, its
// months run from that day (not calendar months): 5,000 the first, 2,500 each after; Enterprise an agreed number.
// Unpaid after the trial, nothing is left. Top-ups the Bike team grants count in the period they're granted. Nothing
// rolls over. The hosted service's own tables (its plan, the grants) live in each company's schema, made here.

// What a company is told when its AI credits are used up (P1). Work in its apps goes on; only building new things stops.
export const OVER_BUDGET = "This company has used this month's AI credits, so Bike can't build anything new until they refill. Work in your apps goes on as usual.";
export const TRIAL_OVER = "This company's free trial has ended, so Bike can't build anything new. Work in your apps goes on as usual.";

export type PlanName = "business" | "education" | "enterprise";
// startedAt: when the paid months start (paidAt); trialEndsAt: the trial's end, for a company not yet paid.
export type Plan = { plan: PlanName; startedAt: Date; monthlyCredits: number | null; paid: boolean; trialEndsAt: Date | null };
export type Period = { start: Date; end: Date; n: number }; // n: 1 for the first paid month; 0 for the trial

// The hosted service's tables in a company's schema: its plan (one row; none yet: Business, on its trial from the day the
// company was made) and the credits the Bike team granted. Made when first needed, safely again.
export const billingSql = (s: string) => [
  `create table if not exists ${s}.billing (one boolean primary key default true check (one), plan text not null default 'business', monthly_credits integer, paid_at timestamptz, trial_ends_at timestamptz)`,
  `create table if not exists ${s}.ai_credit_grants (id uuid primary key default gen_random_uuid(), seq bigint generated always as identity, credits integer not null, kind text not null, note text, by text not null, at timestamptz not null)`,
];

type Db = postgres.Sql | postgres.TransactionSql;

export async function ensureBilling(sql: Db, company: string): Promise<void> {
  const s = q(schemaFor(company));
  const [t] = await sql.unsafe<{ t: string | null }[]>(`select to_regclass($1) as t`, [`${s}.ai_credit_grants`]);
  if (t?.t) return;
  // Made by the owner, with row security on them as on every table of the company (F19).
  const owner = ownerFor(sql);
  for (const st of billingSql(s)) await owner.unsafe(st);
  await owner.unsafe(lockSql(schemaFor(company)));
}

const DAY = 24 * 60 * 60 * 1000;

// The same day of the month as the start, or the month's last day when it has fewer (Jan 31 → Feb 28).
function addMonths(d: Date, months: number): Date {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
}

// The period `now` falls in: the trial's 30 days until paid, then the paid month.
export function periodOf(p: Plan, now: Date): Period {
  if (!p.paid) {
    const end = p.trialEndsAt ?? new Date(p.startedAt.getTime() + TRIAL_DAYS * DAY);
    return { start: new Date(end.getTime() - TRIAL_DAYS * DAY), end, n: 0 };
  }
  if (now < p.startedAt) return { start: p.startedAt, end: addMonths(p.startedAt, 1), n: 1 };
  let n = (now.getUTCFullYear() - p.startedAt.getUTCFullYear()) * 12 + (now.getUTCMonth() - p.startedAt.getUTCMonth());
  if (addMonths(p.startedAt, n) > now) n--;
  return { start: addMonths(p.startedAt, n), end: addMonths(p.startedAt, n + 1), n: n + 1 };
}

// The credits a period comes with.
export function allowanceFor(p: Plan, period: Period): number {
  if (period.n === 0) return CREDITS.trial;
  if (p.plan === "enterprise") return p.monthlyCredits ?? CREDITS.monthly;
  return period.n === 1 ? CREDITS.onboarding : CREDITS.monthly;
}

export type Credits = { plan: PlanName; onTrial: boolean; period: Period; allowance: number; granted: number; used: number; left: number; trialEnded: boolean };

// Where a company stands this month.
export async function creditsOf(sql: postgres.Sql, company: string, now = new Date()): Promise<Credits> {
  return creditsIn(sql, company, now);
}

export async function creditsIn(sql: Db, company: string, now = new Date()): Promise<Credits> {
  await ensureBilling(sql, company);
  const s = q(schemaFor(company));
  const [w] = await sql.unsafe<{ plan: string | null; monthly: number | null; paid_at: Date | null; trial_ends_at: Date | null; created_at: Date | null }[]>(
    `select b.plan, b.monthly_credits as monthly, b.paid_at, b.trial_ends_at, c.created_at
     from (select 1) x left join ${s}.billing b on true left join bike.companies c on c.address = $1`,
    [company],
  );
  const p: Plan = { plan: (w?.plan ?? "business") as PlanName, startedAt: w?.paid_at ?? w?.created_at ?? now, monthlyCredits: w?.monthly ?? null, paid: !!w?.paid_at, trialEndsAt: w?.trial_ends_at ?? null };
  const period = periodOf(p, now);
  const range = [period.start.toISOString(), period.end.toISOString()];
  const [u] = await sql.unsafe<{ n: string }[]>(`select coalesce(sum(credits), 0) as n from ${s}.ai_calls where at >= $1 and at < $2`, range);
  const [g] = await sql.unsafe<{ n: string }[]>(`select coalesce(sum(credits), 0) as n from ${s}.ai_credit_grants where at >= $1 and at < $2`, range);
  const allowance = allowanceFor(p, period);
  const granted = Number(g?.n ?? 0);
  const used = Number(u?.n ?? 0);
  const trialEnded = !p.paid && now >= period.end;
  return { plan: p.plan, onTrial: !p.paid, period, allowance, granted, used, left: trialEnded ? 0 : Math.max(0, allowance + granted - used), trialEnded };
}

// What the credits went on, in plain words, from each call's prompt.
const SPENT_ON: Record<string, string> = {
  "workspace-planner": "Building apps", "capability-designer": "Building apps", "logic-writer": "Building apps", "import-mapping": "Building apps",
  "import-question": "Building apps", "setup-reader": "Building apps", "ontology-writer": "Building apps", "coherence-check": "Building apps", "tutorial-writer": "Building apps",
  "customize-planner": "Changing apps (Customize)", "customize-router": "Changing apps (Customize)", "customize-guide": "Changing apps (Customize)",
  "customize-advisor": "Changing apps (Customize)", "customize-suggestions": "Changing apps (Customize)", "company-rule-writer": "Changing apps (Customize)",
  "report-writer": "Reports", "report-sentence": "Reports", "dashboard-designer": "Dashboards", "dashboard-summary": "Dashboards",
  "ai-step": "AI steps in your apps",
  "read-into-fields": "Reading documents",
  "filter-words": "Finding rows in plain words",
};
export const spentOn = (prompt: string) => SPENT_ON[prompt] ?? "Other";

export type CreditsView = Credits & { spent: { on: string; credits: number }[] };

// Settings' AI credits (admins only): this month's credits, left, when they refill, and what they went on.
export async function creditsView(sql: postgres.Sql, company: string, by: string, now = new Date()): Promise<CreditsView> {
  const s = q(schemaFor(company));
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const c = await creditsIn(tx, company, now);
    const rows = await tx.unsafe<{ prompt: string; n: string }[]>(`select prompt, sum(credits) as n from ${s}.ai_calls where at >= $1 and at < $2 group by prompt`, [c.period.start.toISOString(), c.period.end.toISOString()]);
    const sums = new Map<string, number>();
    for (const r of rows) sums.set(spentOn(r.prompt), (sums.get(spentOn(r.prompt)) ?? 0) + Number(r.n));
    const spent = [...sums].map(([on, credits]) => ({ on, credits })).filter((x) => x.credits > 0).sort((a, b) => b.credits - a.credits || a.on.localeCompare(b.on));
    return { ...c, spent };
  });
}

// Recording runs and local development may run without limits; never in production (server/health checks it).
export const unlimited = (env: Record<string, string | undefined> = process.env) => env.AI_CREDITS_UNLIMITED === "1" && env.NODE_ENV !== "production";

// The gateway's check before a build, and each call's credits: the hosted service puts this in place at start.
export const hostedAi: AiEdition = {
  ownKey: false,
  async beforeBuild(who) {
    if (unlimited()) return null;
    const c = await creditsIn(who.sql, who.company, who.now?.() ?? new Date());
    if (c.trialEnded) return TRIAL_OVER;
    return c.left > 0 ? null : OVER_BUDGET;
  },
  creditsFor,
};

// ── The tasks the credits went on (P1, Settings-style AI credits page) ──

export type TaskKind = "Building apps" | "Customize" | "Reports" | "AI steps" | "Reading documents" | "Finding rows" | "Other";
const KIND_OF: Record<string, TaskKind> = {
  "Building apps": "Building apps", "Changing apps (Customize)": "Customize", Reports: "Reports",
  "AI steps in your apps": "AI steps", "Reading documents": "Reading documents", "Finding rows in plain words": "Finding rows",
};
const CHAT_KIND: Record<string, TaskKind> = { build: "Building apps", capability: "Building apps", customize: "Customize", report: "Reports" };

// A task without a chat, named by what it was (#15: these were all "Other AI"). Its key uses the name too, so the
// "How to use" of one capability and an import into it on the same day stay two tasks.
function chatlessTitle(prompt: string, kind: TaskKind, cap: string | null): string {
  const into = cap ? ` ${cap}` : "";
  switch (prompt) {
    case "tutorial-writer": return cap ? `How to use ${cap}` : "How to use";
    case "ontology-writer": case "coherence-check": return "Ontology page";
    case "import-mapping": case "import-question": return cap ? `Import into ${cap}` : "An import";
    case "setup-reader": return "Setup";
  }
  switch (kind) {
    case "AI steps": return `AI steps${cap ? ` in${into}` : ""}`;
    case "Reading documents": return `Read a document${cap ? ` into${into}` : ""}`;
    case "Finding rows": return `Found rows in plain words${cap ? ` in${into}` : ""}`;
    case "Customize": return `Customize suggestions${cap ? ` for${into}` : ""}`;
    case "Reports": return "A report";
    case "Building apps": return "Building apps";
    default: return "Other AI";
  }
}

export type AiTask = {
  key: string;
  title: string;
  kind: TaskKind;
  at: Date; // its latest call
  who: string; // the person who asked, "for {name}" for an AI step, or "Bike"
  credits: number;
  href: string | null; // the chat, only when this admin may open it (a chat is its author's)
};

// One task is everything one request used: a chat (a build, a Customize change with its retries, a report), or,
// without a chat, the calls of one kind on one app for one person on one day (an expense's AI steps, a receipt read).
// Newest first. Admins only.
export async function aiTasks(sql: postgres.Sql, company: string, by: string, now = new Date()): Promise<AiTask[]> {
  const s = q(schemaFor(company));
  const calls = await sql.begin(async (tx) => {
    await mustBeAdmin(tx, s, by);
    const c = await creditsIn(tx, company, now);
    const calls = await tx.unsafe<
      { prompt: string; credits: number; at: Date; chatId: string | null; app: string | null; person: string | null; chatTitle: string | null; chatKind: string | null; author: string | null; chatApps: string[] | null; capName: string | null; capKey: string | null; chatAppKey: string | null }[]
    >(
      `select x.prompt, x.credits, x.at, x.chat as "chatId", x.app, p.name as person, ch.title as "chatTitle", ch.kind as "chatKind", ch.author::text as author, ch.apps as "chatApps",
              v.file ->> 'name' as "capName", a.key as "capKey", ca.key as "chatAppKey"
       from ${s}.ai_calls x
       left join ${s}.people p on p.id = x.person
       left join ${s}.chats ch on ch.id = x.chat
       left join ${s}.apps a on a.id = x.app
       left join ${s}.app_versions v on v.app = a.id and v.version = a.version
       left join ${s}.apps ca on ca.id = ch.apps[1]
       where x.at >= $1 and x.at < $2`,
      [c.period.start.toISOString(), c.period.end.toISOString()],
    );
    return calls;
  });
  const tasks = new Map<string, AiTask & { n: number }>();
  for (const x of calls) {
    const kind = x.chatKind ? (CHAT_KIND[x.chatKind] ?? "Other") : (KIND_OF[spentOn(x.prompt)] ?? "Other");
    const named = x.chatId ? null : chatlessTitle(x.prompt, kind, x.capName ?? null);
    const key = x.chatId ? `chat:${x.chatId}` : `${kind}:${named}:${x.app ?? ""}:${x.person ?? ""}:${x.at.toISOString().slice(0, 10)}`;
    let t = tasks.get(key);
    if (!t) {
      const cap = x.capName ?? null;
      const appKey = x.capKey ?? x.chatAppKey ?? null;
      const title = x.chatId ? (x.chatTitle ?? (kind === "Customize" && cap ? `Customize ${cap}` : kind === "Reports" ? "A report" : "Building apps")) : named!;
      const mine = !!x.chatId && x.author === by;
      const href = !mine ? null : x.chatKind === "customize" && appKey ? `/a/${appKey}/customize` : `/home?chat=${x.chatId}`;
      const who = kind === "AI steps" && !x.chatId ? (x.person ? `for ${x.person}` : "Bike") : (x.person ?? "Bike");
      t = { key, title, kind, at: x.at, who, credits: 0, href, n: 0 };
      tasks.set(key, t);
    }
    t.credits += x.credits;
    t.n++;
    if (x.at > t.at) t.at = x.at;
  }
  return [...tasks.values()]
    .filter((t) => t.credits > 0)
    .map(({ n, ...t }) => (t.kind === "AI steps" && n > 1 ? { ...t, title: `${t.title} (${n})` } : t))
    .sort((a, b) => b.at.getTime() - a.at.getTime() || b.credits - a.credits);
}
