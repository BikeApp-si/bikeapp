// The Company rules tab's chat (Bike 1's server/chat/company-rules.ts, 0.2 M14), like Customize: a message becomes a
// preview (the rule writer's answer, compiled and checked by the kernel, each part replayed on the last 90 days, and
// warnings), Apply saves the next version of the company's rules with a Part / Status reply. Nothing is live until the
// admin clicks Apply. The work a message or Apply starts runs as a job, after the response.
import type postgres from "postgres";
import { AiError, ask, TRY_AGAIN } from "../ai/gateway.ts";
import { companyRuleWriter, type CompanyRuleOutput } from "../ai/prompts/company-rule-writer@4.ts";
import { companyRulesSchema, type CompanyRule } from "../appfile/company.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { enqueue } from "../jobs/queue.ts";
import { register } from "../jobs/run.ts";
import { addMessage, getPlan, markCreated, readChat, startChat, touchChat, type Part, type Who } from "../kernel/chats.ts";
import { compileCompanyRules, type CompiledCompany } from "../kernel/company-compile.ts";
import { previewCompanyRules } from "../kernel/company-preview.ts";
import { problemsOf, saveCompanyRules } from "../kernel/company-rules.ts";
import { KernelError } from "../kernel/company.ts";
import { describeCapability } from "../kernel/plans/structure.ts";
import { companyFormats } from "../kernel/settings.ts";
import { formatDay } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { workFor, type ChatJob } from "./work.ts";

type Db = postgres.Sql | postgres.TransactionSql;

// A preview as the chat keeps it (plans.draft): the rules as they would be saved, and how the reply draws them.
export type CompanyDraft = {
  kind: "company";
  version: number; // the company rules' version it was made from
  rules: CompanyRule[];
  ruleId: string | null; // the rule added or changed (null: removed)
  change: "add" | "change" | "remove";
  text: string;
  reply: string;
  when: string | null;
  then: string | null;
  appliesTo: { where: string; when: string }[];
  preview: { rows: { title: string; where: string; on: string }[] };
  warnings: string[];
  button: string;
  collapsed: { lead: string; tail: string };
};

const S = (company: string) => q(schemaFor(company));

async function mustBeAdmin(db: Db, w: Who) {
  const [p] = await db.unsafe<{ admin: boolean }[]>(`select admin from ${S(w.company)}.people where id = $1`, [w.person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}

// The admin's own Company rules chat: one continuing conversation.
export async function companyChatFor(db: Db, w: Who): Promise<string | null> {
  await mustBeAdmin(db, w);
  const [c] = await db.unsafe<{ id: string }[]>(`select id from ${S(w.company)}.chats where author = $1 and kind = 'company' order by created_at, seq limit 1`, [w.person]);
  return c?.id ?? null;
}

// A preview in the chat; it replaces the one waiting. Unlike an app's plan, the chat goes on after an Apply.
export async function saveDraft(tx: postgres.TransactionSql, w: Who, chatId: string, messageId: string, draft: CompanyDraft): Promise<{ id: string }> {
  await readChat(tx, w, chatId);
  const [last] = await tx.unsafe<{ id: string; version: number; status: string }[]>(`select id, version, status from ${S(w.company)}.plans where chat = $1 order by version desc limit 1`, [chatId]);
  if (last?.status === "waiting") await tx.unsafe(`update ${S(w.company)}.plans set status = 'replaced' where id = $1`, [last.id]);
  const [row] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w.company)}.plans (chat, message, version, draft, created_at) values ($1, $2, $3, $4, $5) returning id`, [
    chatId,
    messageId,
    (last?.version ?? 0) + 1,
    tx.json(draft as never),
    (w.now ?? new Date()).toISOString(),
  ]);
  return row!;
}

const jobOf = (w: Who, chatId: string, replyId: string): ChatJob => ({ company: w.company, person: w.person, chatId, replyId, ...(w.now ? { now: w.now.toISOString() } : {}) });

// A message in the Company rules chat: written now; the work runs as a job.
export async function sendCompanyRules(sql: postgres.Sql, w: Who, text: string): Promise<{ chatId: string }> {
  if (!text.trim()) throw new KernelError("Type a message first.");
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, w);
    let chatId = await companyChatFor(tx, w);
    if (chatId) await addMessage(tx, w, chatId, { from: "person", text: text.trim() });
    else {
      chatId = (await startChat(tx, w, "company", { text: text.trim() })).chatId;
      await touchChat(tx, w, chatId, { title: "Company rules" });
    }
    const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" });
    await enqueue(tx, w.company, w.person, "company-rules", { job: jobOf(w, chatId, replyId), text: text.trim() }, { message: replyId, ...(w.now ? { at: w.now } : {}) });
    return { chatId };
  });
}

type AppRow = { id: string; file: CapabilityFile };

export async function runCompanyRules(sql: postgres.Sql, job: ChatJob, text: string): Promise<void> {
  const k = workFor(sql, job);
  const finish = (m: { text: string; parts?: Part[]; status?: "done" | "failed" }) => k.say({ text: m.text, parts: m.parts ?? [], status: m.status ?? "done" });
  const s = S(job.company);
  try {
    // In sidebar order, as the plans list them: the same every time, so the request is too.
    const apps = await sql.unsafe<AppRow[]>(`select a.id, v.file from ${s}.apps a join ${s}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`);
    const files = new Map(apps.map((a) => [a.id, a.file] as const));
    const [co] = await sql.unsafe<{ name: string | null; time_zone: string }[]>(`select name, time_zone from ${s}.company`);
    const list = await sql.unsafe<{ id: string; name: string; email: string; title: string | null }[]>(`select id, name, email, title from ${s}.people order by name`);
    const names = new Map(list.map((p) => [p.id, p.name]));
    const emails = new Map(list.map((p) => [p.email.toLowerCase(), p.id]));
    const [saved] = await sql.unsafe<{ version: number; rules: CompanyRule[] }[]>(`select version, rules from ${s}.company_rules order by version desc limit 1`);
    const current = saved?.rules ?? [];
    const version = saved?.version ?? 0;
    const where = (r: CompanyRule) => r.applications.map((a) => placeOf(files, a.capabilityId, a.trigger.sheet));
    const { messages } = await readChat(sql, k.w, job.chatId);
    const conversation = messages
      .slice(0, -2)
      .filter((m) => m.status === "done")
      .map((m) => ({ from: m.from, text: m.text || (m.parts.some((p) => p.kind === "company") ? "(sent a preview)" : "") }))
      .filter((m) => m.text);

    let compiled: CompiledCompany | null = null;
    const out = await ask(
      companyRuleWriter,
      {
        company: { name: co?.name ?? job.company, timeZone: co?.time_zone ?? "UTC" },
        capabilities: apps.map((a) => describeCapability(a.id, files, (id) => names.get(id))),
        people: list.map((p) => ({ name: p.name, email: p.email, title: p.title })),
        rules: current.map((r) => ({ id: r.id, text: r.text, applies_to: where(r) })),
        conversation,
        request: text,
      },
      k.ai,
      {
        // The kernel's checks are the AI's: a name that doesn't exist, a part that doesn't fit, a loop.
        check: (o) => {
          if (o.type === "clarify") return o.clarify?.options.length ? [] : ["A question needs its choices."];
          if (o.type === "refuse") return [];
          compiled = compileCompanyRules(o, files, emails, current);
          if (compiled.problems.length) return compiled.problems;
          const parsed = companyRulesSchema.safeParse(compiled.rules);
          return parsed.success ? problemsOf(files, new Set(names.keys()), parsed.data) : parsed.error.issues.map((i) => i.message);
        },
      },
    );
    if (out.type === "clarify" || out.type === "refuse" || !compiled) return void (await finish(notARule(out)));
    const c: CompiledCompany = compiled;
    const change = out.type === "remove" ? ("remove" as const) : out.type === "change" ? ("change" as const) : ("add" as const);

    const preview = await previewCompanyRules(sql, k.w, c.rules, c.changed?.id ?? null);
    if (preview.problems.length) return void (await finish({ text: `I can't apply that: ${preview.problems[0]}` }));
    const formats = await companyFormats(sql, job.company);
    const rule = c.changed ?? c.removed!;
    const draft: CompanyDraft = {
      kind: "company",
      version,
      rules: c.rules,
      ruleId: c.changed?.id ?? null,
      change,
      text: rule.text,
      reply: out.reply,
      when: c.changed?.reading.when ?? null,
      then: c.changed?.reading.then ?? null,
      appliesTo: (c.changed?.applications ?? []).map((a) => ({ where: placeOf(files, a.capabilityId, a.trigger.sheet), when: c.readings[a.id] ?? "" })),
      preview: {
        rows: preview.parts
          .flatMap((p) => p.preview.items.map((i) => ({ title: i.title, where: p.capability, on: i.on })))
          .sort((a, b) => (a.on < b.on ? 1 : a.on > b.on ? -1 : 0))
          .map((r) => ({ ...r, on: formatDay(r.on, formats) })),
      },
      warnings: preview.warnings,
      button: change === "remove" ? "Remove this rule" : "Apply",
      collapsed: { lead: change === "remove" ? "Removing" : change === "change" ? "Changing" : "Adding", tail: rule.text.replace(/\.$/, "") },
    };
    const plan = await sql.begin((tx) => saveDraft(tx, k.w, job.chatId, job.replyId, draft));
    await finish({ text: "", parts: [{ kind: "company", planId: plan.id }] });
  } catch (e) {
    if (!(e instanceof AiError) && !(e instanceof KernelError)) console.error(e);
    await finish({ text: e instanceof AiError || e instanceof KernelError ? e.message : TRY_AGAIN, status: "failed" });
  }
}

// "Spend · Expenses".
export const placeOf = (files: ReadonlyMap<string, { name: string; sheets: { id: string; name: string }[] }>, capabilityId: string, sheetId: string) => {
  const f = files.get(capabilityId);
  return `${f?.name ?? "An app"} · ${f?.sheets.find((s) => s.id === sheetId)?.name ?? sheetId}`;
};

// A question with choices, or what a company rule can't be.
function notARule(out: CompanyRuleOutput): { text: string; parts: Part[] } {
  if (out.type === "clarify" && out.clarify) return { text: out.reply, parts: [{ kind: "buttons", buttons: out.clarify.options.map((o) => ({ action: "reply", label: o })) }] };
  return { text: out.reply, parts: [] };
}

// --- Apply ---------------------------------------------------------------------------------------------------

export const REPLACED = "That preview has been replaced or applied.";

export async function applyCompanyFromChat(sql: postgres.Sql, w: Who, chatId: string, planId: string): Promise<void> {
  await sql.begin(async (tx) => {
    await mustBeAdmin(tx, w);
    const plan = await getPlan(tx, w, planId);
    if (plan.chatId !== chatId || plan.status !== "waiting" || (plan.draft as { kind?: string }).kind !== "company") throw new KernelError(REPLACED);
    const draft = plan.draft as CompanyDraft;
    await addMessage(tx, w, chatId, { from: "person", text: draft.button });
    const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" });
    await enqueue(tx, w.company, w.person, "company-rules-apply", { job: jobOf(w, chatId, replyId), planId }, { message: replyId, ...(w.now ? { at: w.now } : {}) });
  });
}

export const CHECK_RULES = "Check every part fits its app";
export const NOTHING_YET = "Nothing changes for anyone until every part is done.";

// The Part / Status rows: each place the rule applies (or stops), then the check.
export const applyParts = (d: CompanyDraft) => [
  ...(d.change === "remove" ? [`Stop “${d.text.replace(/\.$/, "")}”`] : d.appliesTo.map((a) => `${d.change === "change" ? "Update" : "Add"} it in ${a.where}`)),
  CHECK_RULES,
];

export async function runApplyCompany(sql: postgres.Sql, job: ChatJob, planId: string): Promise<void> {
  const k = workFor(sql, job);
  let rows: { label: string; state: "done" | "doing" | "next" | "failed" }[] = [];
  let text = "";
  const show = (extra: Part[] = [], status?: "done" | "failed") => k.say({ text, parts: [{ kind: "status", head: "Part", rows, note: NOTHING_YET }, ...extra], ...(status ? { status } : {}) });
  try {
    const plan = await getPlan(sql, k.w, planId);
    const draft = plan.draft as CompanyDraft;
    const labels = applyParts(draft);
    text = draft.change === "remove" ? "Removing the company rule. This takes a few seconds." : "Applying the company rule. This takes a few seconds.";
    rows = labels.map((label, i) => ({ label, state: i === 0 ? "doing" : "next" }));
    await show();
    for (let i = 1; i < labels.length; i++) {
      rows = rows.map((r, j) => ({ ...r, state: j < i ? "done" : j === i ? "doing" : "next" }));
      await show();
    }
    // Refused when the company's rules changed since the preview: what was previewed is no longer what would be saved.
    const saved = await saveCompanyRules(sql, job.company, job.person, draft.rules, k.now(), { basedOn: draft.version });
    await markCreated(sql, k.w, planId, null, null);
    rows = rows.map((r) => ({ ...r, state: "done" }));
    await show([{ kind: "text", text: `Done. Company rules are at version ${saved.version}.` }], "done");
  } catch (e) {
    if (!(e instanceof KernelError)) console.error(e);
    rows = rows.map((r) => (r.state === "doing" ? { ...r, state: "failed" } : r));
    await show([{ kind: "text", text: e instanceof KernelError ? e.message : TRY_AGAIN }], "failed");
  }
}

// F16 · company rules: the worker's runners for the jobs a message and Apply queue.
export function registerCompanyRules(sql: postgres.Sql): void {
  register<{ job: ChatJob; text: string }>("company-rules", (p) => runCompanyRules(sql, p.job, p.text));
  register<{ job: ChatJob; planId: string }>("company-rules-apply", (p) => runApplyCompany(sql, p.job, p.planId));
}
