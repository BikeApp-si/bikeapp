// An app's Customize chat (6b–6l), from Bike 1's server/chat/customize.ts. A message becomes a preview: prompt 3's
// changes, compiled and checked by the kernel, prompt 4 for its rules, then what it does to today's rows. Apply runs
// the change set with a Part / Status reply (6d, 6i). Nothing is live until the admin clicks Apply.
// C2: a typed message first goes to the router (prompt 9): a change goes to the planner, a question to the guide
// (prompt 10), which explains and changes nothing; advice (prompt 11) to the advisor; a word or two gets "Do it" or
// "Explain first". A message from a button already says where it goes. Every refusal becomes a guide answer: why,
// and requests that work. AI proposes, Bike checks: every answer is compiled and checked by the kernel before it is
// shown, and only Apply changes anything.
import type postgres from "postgres";
import { AiError, ask, BuildRefused, TRY_AGAIN, type Who } from "../ai/gateway.ts";
import type { CustomizeOutput } from "../ai/prompts/customize-planner@12.ts";
import type { CustomizeInput } from "../ai/prompts/customize-planner@14.ts";
import { customizePlannerBooksN3, customizePlannerN3 } from "../ai/prompts/customize-planner@16.ts";
import { customizeRouter } from "../ai/prompts/customize-router@3.ts";
import { logicWriterN3 } from "../ai/prompts/logic-writer@9.ts";
import { logicWriterBooksN3 } from "../ai/prompts/logic-writer@10.ts";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { LIMITS } from "../appfile/validate.ts";
import { booksForAi } from "../books/drafts.ts";
import { formatDay, type Formats } from "../lib/format.ts";
import { schemaFor } from "../tables/apply.ts";
import { tableName } from "../tables/compile.ts";
import { q } from "../tables/ddl.ts";
import { accessSummary } from "../kernel/access-summary.ts";
import { impactText } from "../kernel/customize/impact.ts";
import type { Ctx } from "../kernel/call.ts";
import { addMessage, readChat, renameChat, startChat, touchChat, updateMessage, type Part } from "../kernel/chats.ts";
import { KernelError } from "../kernel/company.ts";
import { customizeProblems, previewCustomize, applyCustomize } from "../kernel/customize/apply.ts";
import { applyChanges, type Change } from "../kernel/customize/changes.ts";
import { changesPer, compileCustomize, ruleChanges, tryEdits, type Compiled, type CustomizeWorld } from "../kernel/customize/compile.ts";
import { customizeDescription } from "../kernel/customize/context.ts";
import type { CustomizeChange } from "../kernel/customize/draft.ts";
import { moveView } from "../kernel/customize/move-view.ts";
import { customizeChat, waitingChange, type Waiting } from "../kernel/customize/propose.ts";
import { renderCapabilityText } from "../kernel/customize/text.ts";
import { refusal } from "../kernel/customize/words.ts";
import { logEvent } from "../kernel/events.ts";
import { describeCapability } from "../kernel/plans/structure.ts";
import type { DraftRule } from "../kernel/plans/draft.ts";
import { previewRepeatRule, previewRule } from "../kernel/preview.ts";
import { capabilityProfile } from "../kernel/profile.ts";
import { appsFor, asPerson } from "../kernel/reads.ts";
import { companyFormats } from "../kernel/settings.ts";
import { readCall, todayOf } from "../kernel/waiting.ts";
import { adviceAnswer } from "./customize-advice.ts";
import { guideAnswer } from "./customize-guide.ts";
import { writeSuggestions } from "./customize-suggestions.ts";

export type W = { company: string; person: string; now?: Date };
type SetRule = { kind: "set_rule"; rule: Rule };
export type Work = () => Promise<void>;

// Where a message goes: typed (the router decides), or from a button: plan (a choice or a suggested request), explain,
// and the two answers to "Do it or explain first?", which act on the message before.
export const VIAS = ["typed", "plan", "explain", "do_it", "explain_first"] as const;
export type Via = (typeof VIAS)[number];

// A rename's rows and the rules and connections that move with it (6h).
export type RenameView = { from: string; to: string; count: number; rows: { one: string; many: string }; insteadOfRemoval: boolean; uses: { kind: string; text: string }[] };
// A preview waiting in the chat: Freewheel's waiting change (propose.ts), with what Bike 1's draft shows besides.
export type CustomizeDraft = Omit<Waiting, "words"> & {
  words: { explain: string; part?: string; where: string }[];
  version: number;
  button: string;
  renames: RenameView[];
  rule: null | {
    when: string;
    then: string;
    daily: boolean;
    // A repeating rule (M32): the next date, the row it adds and the dates it would have added (the kernel's preview).
    repeats?: { next: string | null; columns: string[]; values: { text: string; person?: boolean }[]; past: number; pastWords: string };
    rows: { one: string; many: string };
    preview: { columns: string[]; rows: string[][] };
  };
  collapsed: { lead: string; tail: string };
  // The kernel's sentence about today's rows (impact.ts): rows that would wait at a new step, date rules that act
  // today, steps renamed that hold rows, and who sees what differently.
  impact: string;
  moveParts?: string[];
};

type Job = { company: string; person: string; chatId: string; replyId: string; appId: string; now?: Date };

const S = (company: string) => q(schemaFor(company));
const plural = (n: number, w: { one: string; many: string }) => `${n} ${n === 1 ? w.one : w.many}`;
const and_ = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type App = { id: string; key: string; version: number; file: CapabilityFile };
async function appsOf(sql: postgres.Sql | postgres.TransactionSql, company: string): Promise<App[]> {
  return [...(await sql.unsafe<App[]>(`select a.id, a.key, a.version, v.file from ${S(company)}.apps a join ${S(company)}.app_versions v on v.app = a.id and v.version = a.version where a.removed_at is null order by a.position`))];
}

async function mustBeAdmin(sql: postgres.Sql | postgres.TransactionSql, w: W) {
  const [p] = await sql.unsafe<{ admin: boolean }[]>(`select admin from ${S(w.company)}.people where id = $1`, [w.person]);
  if (!p?.admin) throw new KernelError("Only admins can do that.");
}

// Bike 1's mustCustomize: an admin customizes only an app they can see (one they have a role in), so an admin left
// out of an app's roles can't reach it, its rows or its chat this way.
async function mustSee(tx: postgres.TransactionSql, w: W, appId: string) {
  const call = await readCall(tx, w.company, w.person, await todayOf(tx, w.company, w.now ?? new Date()));
  if (!(await appsFor(call)).some((a) => a.id === appId)) throw new KernelError("That app doesn't exist.");
}

// A message in the Customize chat: the admin's message and Bike's working reply are written now; the work (the AI)
// runs after, and fills in the reply.
export async function sendCustomize(sql: postgres.Sql, w: W, appRef: string, text: string, via: Via = "typed"): Promise<{ chatId: string; replyId: string; work: Work }> {
  if (!VIAS.includes(via)) throw new KernelError("That can't be sent here.");
  if (!text.trim()) throw new KernelError("Type a message first.");
  return sql.begin(async (tx) => {
    await mustBeAdmin(tx, w);
    const app = (await appsOf(tx, w.company)).find((a) => a.id === appRef || a.key === appRef);
    if (!app) throw new KernelError("That app doesn't exist.");
    await mustSee(tx, w, app.id);
    let chatId = await customizeChat(tx, w, app.id);
    if (chatId) await addMessage(tx, w, chatId, { from: "person", text: text.trim() });
    else {
      chatId = (await startChat(tx, w, "customize", { text: text.trim() })).chatId;
      await touchChat(tx, w, chatId, { title: `Customize ${app.file.name}`, apps: [app.id] });
    }
    const replyId = await addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" });
    const job: Job = { company: w.company, person: w.person, chatId, replyId, appId: app.id, ...(w.now ? { now: w.now } : {}) };
    return { chatId, replyId, work: () => runCustomize(sql, job, text.trim(), via) };
  });
}

// The apps this one connects to: those its file names, and those whose files name it.
function connectedTo(capId: string, files: ReadonlyMap<string, CapabilityFile>): string[] {
  const mine = JSON.stringify(files.get(capId));
  return [...files].filter(([id, f]) => id !== capId && (mine.includes(id) || JSON.stringify(f).includes(capId))).map(([id]) => id);
}

// Every app it isn't connected to, by name: its sheets and what names their rows, so a typed column can be linked to
// one (M27). Sorted by name, so the request is the same every time.
function otherCapabilities(capId: string, files: ReadonlyMap<string, CapabilityFile>) {
  const near = new Set([capId, ...connectedTo(capId, files)]);
  return [...files]
    .filter(([id]) => !near.has(id))
    .map(([, f]) => ({ name: f.name, sheets: f.sheets.filter((s) => s.kind !== "lines").map((s) => ({ name: s.name, named_by: s.columns.find((c) => c.id === s.titleColumn)?.name ?? "" })) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const UNSURE = "Should I change it, or explain first?";

// What the AI is told about the company, read once per message: every app, People with their titles, the company's
// name, time zone and money, its formats, which of this app's sheets have no rows, and today.
async function worldOf(sql: postgres.Sql, job: Job) {
  return sql.begin(async (tx) => {
    const apps = await appsOf(tx, job.company);
    const people = [...(await tx.unsafe<{ id: string; name: string; email: string; title: string | null }[]>(`select id, name, email, title from ${S(job.company)}.people order by name`))];
    const [co] = await tx.unsafe<{ name: string | null; time_zone: string; currency: string | null }[]>(`select name, time_zone, currency from ${S(job.company)}.company`);
    const app = apps.find((a) => a.id === job.appId)!;
    const empty = new Set<string>();
    for (const s of app.file.sheets) if (!(await hasRows(tx, job.company, app, s.id))) empty.add(s.id);
    const today = await todayOf(tx, job.company, job.now ?? new Date());
    return { apps, people, company: { name: co?.name ?? job.company, timeZone: co?.time_zone ?? "UTC", currency: co?.currency ?? "USD" }, empty, today, formats: await companyFormats(tx, job.company) };
  });
}

async function hasRows(tx: postgres.TransactionSql, company: string, app: App, sheetId: string): Promise<boolean> {
  const [r] = await tx.unsafe<{ k: boolean }[]>(`select exists (select 1 from ${S(company)}.${q(tableName(app.key, sheetId))}) as k`);
  return !!r?.k;
}

export async function runCustomize(sql: postgres.Sql, job: Job, typed: string, via: Via = "typed"): Promise<void> {
  const w: W = { company: job.company, person: job.person, ...(job.now ? { now: job.now } : {}) };
  const finish = (m: { text: string; parts?: Part[]; status?: "done" | "failed" }) => updateMessage(sql, w, job.replyId, { text: m.text, parts: m.parts ?? [], status: m.status ?? "done" });
  const who: Who = { sql, company: job.company, person: job.person, app: job.appId, chat: job.chatId, ...(job.now ? { now: () => job.now! } : {}) };

  try {
    const world = await worldOf(sql, job);
    const files = new Map(world.apps.map((a) => [a.id, a.file] as const));
    const names = new Map(world.people.map((p) => [p.id, p.name]));
    const personName = (id: string) => names.get(id);
    const app = world.apps.find((a) => a.id === job.appId)!;
    const file = app.file;
    const w_: CustomizeWorld = { capId: job.appId, files, people: new Map(world.people.map((p) => [p.email.toLowerCase(), p.id])), empty: world.empty };
    const ctx: Ctx = { company: job.company, person: job.person, way: "screen", today: world.today, ...(job.now ? { now: job.now } : {}) };
    const { messages } = await readChat(sql, w, job.chatId);
    const conversation = messages
      .slice(0, -2)
      .filter((m) => m.status === "done")
      .map((m) => ({ from: m.from, text: m.text || m.parts.flatMap((p) => (p.kind === "text" ? [p.text] : [])).join(" ") || (m.parts.some((p) => p.kind === "change") ? "(sent a preview)" : "") }))
      .filter((m) => m.text);
    const sections = renderCapabilityText(file, { capId: job.appId, files, personName, viewerId: null, formats: world.formats });
    const text0 = sections.map((s) => [s.heading, ...s.lines].join("\n")).join("\n\n");
    // "Do it" and "Explain first" act on the admin's message before the question.
    const earlier = messages.slice(0, -2).filter((m) => m.from === "person");
    const text = via === "do_it" || via === "explain_first" ? (earlier.at(-1)?.text ?? typed) : typed;
    const lastBike = messages.slice(0, -2).findLast((m) => m.from === "bike");
    const refusedLast = !!lastBike && (lastBike.parts.some((p) => p.kind === "guide" && p.refusal) || lastBike.text.startsWith("I can't apply that."));
    const routed = async (): Promise<"change" | "explain" | "advise" | "unsure"> => {
      try {
        return (await ask(customizeRouter, { capability: file.name, conversation: conversation.slice(-4), refused: refusedLast, message: text }, who, { building: false })).way;
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        return "change"; // as before the router: the planner answers questions too
      }
    };
    const way = via === "typed" ? await routed() : via === "plan" || via === "do_it" ? "change" : "explain";
    if (way === "unsure") return void (await finish({ text: UNSURE, parts: [{ kind: "buttons", buttons: [{ action: "do_it", label: "Do it" }, { action: "explain_first", label: "Explain first" }] }] }));

    const input: CustomizeInput = {
      user: { name: names.get(job.person) ?? "", email: world.people.find((p) => p.id === job.person)?.email ?? "" },
      company: world.company,
      capability: customizeDescription(job.appId, files, personName, { withForm: true, withAccess: true }),
      text: text0,
      connected: connectedTo(job.appId, files).map((id) => describeCapability(id, files, personName)),
      others: otherCapabilities(job.appId, files),
      people: world.people.map((p) => ({ name: p.name, email: p.email, title: p.title })),
      conversation,
      request: text,
      empty_sheets: file.sheets.filter((s) => world.empty.has(s.id) && s.kind !== "lines").map((s) => s.name).sort(),
    };
    // The kernel's checks on a set of changes, as Apply would check them (C1), so the AI's one retry fixes what the
    // kernel finds, and a question's choices or a suggestion are offered only when each one would apply.
    let compiled: Compiled | null = null;
    let kernelSaid: string[] = [];
    const kernelProblems = async (changes: CustomizeChange[]): Promise<string[]> => {
      const c = compileCustomize(changes, w_);
      // With rule sentences, the logic writer writes the rules next and its check sees the whole change set.
      if (c.problems.length || c.rules.length) return c.problems;
      const t = tryEdits(w_, c.changes, c);
      return t.edits ? sql.begin((tx) => customizeProblems(tx, job.company, t.edits, world.today)) : t.problems;
    };
    const guide = async (refused?: string) =>
      guideAnswer(
        {
          sections,
          capability: input.capability,
          access: await asPerson(sql, job.company, job.person, job.now ?? new Date(), (call) => accessSummary(call, job.appId)),
          conversation: conversation.slice(-6),
          message: text,
          ...(refused ? { refusal: refused.replace(/^I can't apply that\. /, "") } : {}),
        },
        who,
        kernelProblems,
      );
    // Advice (C3), on the large model; if it fails, the guide answers, and failing that a plain answer.
    if (way === "advise") {
      try {
        const counts = await asPerson(sql, job.company, job.person, job.now ?? new Date(), (call) => capabilityProfile(call, job.appId));
        const others = [...files].filter(([id]) => id !== job.appId).map(([, f]) => f.name).sort((a, b) => a.localeCompare(b));
        const room = Math.max(0, LIMITS.sheets - file.sheets.length);
        return void (await finish(await adviceAnswer({ text: text0, capability: input.capability, counts, others, room, conversation: conversation.slice(-6), message: text }, who, kernelProblems)));
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
      }
    }
    if (way === "explain" || way === "advise") {
      try {
        return void (await finish(await guide()));
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        // Never only "I couldn't do that" to a question: what Bike knows about the app, plainly.
        return void (await finish(plainAnswer(file)));
      }
    }
    // A change Bike can't make is taught: why, and requests that work. Without the guide, the plain refusal stays.
    const teach = async (reason: string): Promise<boolean> => {
      try {
        await finish(await guide(reason));
        return true;
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        return false;
      }
    };
    const check = async (o: CustomizeOutput): Promise<string[]> => {
      kernelSaid = [];
      if (o.type === "clarify") {
        if (!o.clarify) return ["A question needs its choices."];
        const out: string[] = [];
        for (const opt of o.clarify.options) for (const p of await kernelProblems(opt.changes)) out.push(`The choice “${opt.label}” wouldn't apply: ${p}`);
        return out;
      }
      if (o.type !== "change") return [];
      if (!o.changes.length) return ["A change needs at least one change."];
      // The chat is named by it once applied (12b), so it stays short: two to four words asked for, up to six let
      // through (M25), so a valid change isn't refused over its name.
      const words = o.title?.trim().split(/\s+/).length ?? 0;
      if (words < 2 || words > 6)
        return [
          o.title?.trim()
            ? `title: “${o.title.trim()}” is ${words} ${words === 1 ? "word" : "words"}; it must be two to four, naming the main thing it adds or changes (“Legal review step”, “Earlier renewal reminders”), even when there are several changes.`
            : "title: two to four words naming what it adds or changes.",
        ];
      compiled = compileCustomize(o.changes, w_);
      kernelSaid = await kernelProblems(o.changes);
      return kernelSaid;
    };
    // Bike's replies so far, to never give the same refusal twice.
    const said = new Set(messages.filter((m) => m.from === "bike").map((m) => m.text.trim()));
    // A6: with the books started, the planner knows invoices and bills live in Accounts (version 17); otherwise 16.
    const books = await sql.begin((tx) => booksForAi(tx, job.company, world.today));
    const planner = books ? customizePlannerBooksN3 : customizePlannerN3;
    const planned = async (refused?: string): Promise<CustomizeOutput> => {
      try {
        return await ask(planner, refused ? { ...input, refused } : input, who, { check });
      } catch (e) {
        // The retry still failed the kernel: say why, in plain words.
        if (e instanceof AiError && !(e instanceof BuildRefused) && kernelSaid.length) throw new AiError(refusal(kernelSaid));
        throw e;
      }
    };
    // A refusal Bike already gave becomes one question with choices that apply; failing that, a new sentence.
    const notAgain = async (said_: string): Promise<CustomizeOutput | string> => {
      if (!said.has(said_.trim())) return said_;
      try {
        return await planned(said_);
      } catch (e) {
        if (!(e instanceof AiError)) throw e;
        return `${said_} Say what you'd like in its place, in other words, and I'll try that.`;
      }
    };

    let out: CustomizeOutput;
    try {
      out = await planned();
    } catch (e) {
      if (!(e instanceof AiError) || e.message === TRY_AGAIN || e instanceof BuildRefused) throw e;
      if (await teach(e.message)) return;
      const next = await notAgain(e.message);
      if (typeof next === "string") return void (await finish({ text: next }));
      out = next;
    }
    if (out.type === "refuse") {
      if (await teach(out.reply)) return;
      const next = await notAgain(out.reply);
      if (typeof next === "string") return void (await finish({ text: next }));
      out = next;
    }
    if (out.type !== "change" || !compiled) return void (await finish(notAChange(out, app)));
    const c: Compiled = compiled;

    // Prompt 4 writes the rules, against the app as the other changes leave it.
    let rules: SetRule[] = [];
    if (c.rules.length) {
      const shaped = new Map(files);
      const before = tryEdits(w_, c.changes, c);
      if (!before.edits) {
        if (await teach(refusal(before.problems))) return;
        return void (await finish({ text: refusal(before.problems) }));
      }
      shaped.set(job.appId, before.edits.get(job.appId)!.after);
      const logicInput = {
        company: { name: world.company.name, timeZone: world.company.timeZone },
        capabilities: [job.appId, ...connectedTo(job.appId, files)].map((id) => describeCapability(id, shaped, personName)),
        people: world.people.map((p) => ({ name: p.name, email: p.email, title: p.title })),
        sentences: c.rules.map((r) => r.sentence),
      };
      const checks = {
        check: async (o: { rules: DraftRule[] }) => {
          const r = ruleChanges(c, o.rules, w_);
          if (r.problems.length) return r.problems;
          const t = tryEdits(w_, [...c.changes, ...r.changes], c);
          return t.edits ? sql.begin((tx) => customizeProblems(tx, job.company, t.edits, world.today)) : t.problems;
        },
      };
      // A6: with the books started, the logic writer can raise drafts in them (version 10); otherwise version 9.
      const written = books
        ? await ask(logicWriterBooksN3, { ...logicInput, books: { accounts: books.accounts, gstRates: books.taxRates } }, who, checks)
        : await ask(logicWriterN3, logicInput, who, checks);
      rules = ruleChanges(c, written.rules as DraftRule[], w_).changes;
      if (written.could_not.length && !rules.length) return void (await finish({ text: written.could_not.map((x) => x.reason).join(" ") }));
    }

    const made = tryEdits(w_, [...c.changes, ...rules], c);
    if (!made.edits) {
      if (await teach(refusal(made.problems))) return;
      return void (await finish({ text: refusal(made.problems) }));
    }
    // Freewheel applies one app's changes at a time: this app's, with its own rules reworded by a rename. (A rule in
    // another app that names what was renamed keeps its words; its ids are unchanged, so it still works.)
    const changes = changesPer(w_, [...c.changes, ...rules], c).get(job.appId)!;
    const words = c.words.map((x) => x.explain);
    const preview = await previewCustomize(sql, ctx, job.appId, changes, words);
    // A change the kernel refuses (a step with rows can't be removed, a loop) is said as it is; nothing to apply.
    if (preview.problems.length) {
      if (await teach(refusal(preview.problems))) return;
      return void (await finish({ text: refusal(preview.problems) }));
    }
    const draft = await draftOf(sql, ctx, job, app, out, c, rules, changes, preview.version, preview.moves.map(moveView), preview.moves, world.formats, impactText(preview.impact!));
    const planId = await saveDraft(sql, w, job, draft);
    await finish({ text: "", parts: [{ kind: "change", planId }] });
  } catch (e) {
    if (!(e instanceof AiError) && !(e instanceof KernelError)) console.error(e);
    await finish({ text: e instanceof AiError || e instanceof KernelError ? e.message : TRY_AGAIN, status: "failed" });
  }
}

// When the guide can't answer: what the app has and what can be asked, from the kernel alone (no AI).
export function plainAnswer(file: CapabilityFile): { text: string; parts: Part[] } {
  const sheets = file.sheets.filter((s) => s.kind !== "lines").map((s) => s.name);
  const room = LIMITS.sheets - file.sheets.length;
  return {
    text: [
      `I couldn't put a full answer together this time. ${file.name} has ${sheets.length === 1 ? "one sheet" : `${sheets.length} sheets`}, ${and_(sheets)}${room > 0 ? `, and room for ${room === 1 ? "one more" : `${room} more`}` : ", the most an app can have"}.`,
      "Ask me for a change in your own words, such as a new sheet, a question, a step, a rule, or who can see what, and I'll show it before anything changes. Or ask again, more specifically.",
    ].join("\n\n"),
    parts: [{ kind: "guide", section: null }],
  };
}

// A question with choices (6l), rows that are changed in the Data tab (6k), or what Bike can't do.
function notAChange(out: CustomizeOutput, app: App): { text: string; parts: Part[] } {
  if (out.type === "clarify" && out.clarify)
    return {
      text: out.reply,
      // Each choice was checked by the kernel; pressed, it goes straight to the planner.
      parts: [{ kind: "buttons", buttons: out.clarify.options.map((o) => ({ action: "plan", label: o.label })) }, ...(out.clarify.hint ? [{ kind: "text" as const, text: out.clarify.hint, muted: true }] : [])],
    };
  if (out.type === "data_task") return { text: out.reply, parts: [{ kind: "link", label: `Open ${app.file.sheets[0]!.name}`, href: `/a/${app.key}` }] };
  return { text: out.reply, parts: [] };
}

async function draftOf(
  sql: postgres.Sql,
  ctx: Ctx,
  job: Job,
  app: App,
  out: CustomizeOutput,
  c: Compiled,
  rules: SetRule[],
  changes: Change[],
  version: number,
  moves: ReturnType<typeof moveView>[],
  moved: Awaited<ReturnType<typeof previewCustomize>>["moves"],
  fmt: Formats,
  impact: string,
): Promise<CustomizeDraft> {
  const table = (sheetId: string) => `${S(job.company)}.${q(tableName(app.key, sheetId))}`;
  const before = app.file;
  const after = applyChanges(before, changes);

  // A step renamed: how many rows are at it, and the rules and connections that name it.
  const renames: RenameView[] = [];
  for (const r of c.renames) {
    if (!r.stepId) continue;
    const sheet = before.sheets.find((s) => s.id === r.sheetId)!;
    const stepCol = sheet.columns.find((x) => x.type === "step")!;
    const [{ k }] = (await sql.unsafe<{ k: number }[]>(`select count(*)::int as k from ${table(sheet.id)} where ${q(stepCol.id)} = $1`, [r.stepId])) as unknown as [{ k: number }];
    const reworded = (u: (typeof r.uses)[number]) => (u.ruleId && after.rules.find((x) => x.id === u.ruleId)?.text) || u.text;
    renames.push({ from: r.from, to: r.to, count: k, rows: sheet.row ?? { one: "row", many: "rows" }, insteadOfRemoval: r.insteadOfRemoval, uses: r.uses.map((u) => ({ kind: u.kind, text: reworded(u) })) });
  }

  // A single new rule (6f) reads as When / Then with what it would have done.
  const onlyRule = !c.changes.length && rules.length === 1 && !c.rules[0]!.replaces ? rules[0]!.rule : null;
  let rule: CustomizeDraft["rule"] = null;
  if (onlyRule) {
    const sheet = after.sheets.find((s) => s.id === onlyRule.trigger.sheet)!;
    // A repeating rule's past dates have no rows to list.
    const repeats = onlyRule.trigger.kind === "repeats";
    const p = repeats ? null : await previewRule(sql, ctx, app.id, onlyRule).catch(() => null);
    const a = onlyRule.actions.find((x) => x.kind === "notify" || x.kind === "ask_person");
    const personCol = a?.kind === "notify" ? a.columns?.[0] : a?.kind === "ask_person" ? a.column : undefined;
    const title = sheet.columns.find((x) => x.id === sheet.titleColumn)!;
    const person = sheet.columns.find((x) => x.id === personCol);
    const names = new Map((await sql.unsafe<{ id: string; name: string }[]>(`select id, name from ${S(job.company)}.people`)).map((x) => [x.id, x.name]));
    const list: string[][] = [];
    for (const item of p?.items ?? []) {
      const [r] = person ? await sql.unsafe(`select ${q(person.id)} as v from ${table(sheet.id)} where __id = $1`, [item.rowId]) : [];
      list.push([item.title, ...(person ? [names.get(String(r?.v)) ?? ""] : []), formatDay(item.on, fmt)]);
    }
    const repeat = repeats ? await previewRepeatRule(sql, ctx, app.id, onlyRule).catch(() => null) : null;
    rule = {
      // A repeating rule's When is the kernel's own words for its schedule ("Every month on the 1st, from Nov 8, 2026").
      when: repeat?.schedule ?? onlyRule.reading.when,
      then: onlyRule.reading.then,
      daily: onlyRule.trigger.kind === "date_reached" || repeats,
      ...(repeat ? { repeats: { next: repeat.next, columns: repeat.columns, values: repeat.values, past: repeat.past, pastWords: repeat.pastWords } } : {}),
      rows: sheet.row ?? { one: "row", many: "rows" },
      // The first column is named for the row ("Contract"), as 6f shows it.
      preview: { columns: [sheet.row ? capFirst(sheet.row.one) : title.name, ...(person ? [person.name] : []), "Would have run"], rows: list },
    };
  }

  const fixes = renames.flatMap((r) => r.uses.filter((u) => u.kind !== "total"));
  const n = c.words.length;
  const linking = moves.find((m) => m.button)?.button;
  const button = onlyRule ? "Add this rule" : fixes.length ? "Apply with these fixes" : (linking ?? (n === 1 ? "Apply" : `Apply ${n} changes`));
  const connections = fixes.filter((u) => u.kind === "connection").length;
  const ruleCount = fixes.length - connections;
  const tail = fixes.length
    ? `${and_([connections ? plural(connections, { one: "connection", many: "connections" }) : "", ruleCount ? plural(ruleCount, { one: "rule", many: "rules" }) : ""].filter(Boolean))} moved to ${renames[0]!.to}`
    : onlyRule
      ? "1 rule"
      : moved.some((m) => m.cantMap.length)
        ? "nothing can move yet"
        : plural(n, { one: "change", many: "changes" });
  return {
    kind: "customize",
    app: app.id,
    basedOn: app.version,
    version,
    title: out.title ?? "",
    reply: out.reply,
    changes,
    words: c.words,
    renames,
    rule,
    button,
    collapsed: { lead: out.reply.split(/[.:]/)[0]!.trim(), tail },
    impact,
    ...(moved.length ? { moveParts: moved.map((m) => (m.as === "text" ? `Write ${plural(m.linked.length, { one: m.rowOne, many: m.rowMany })}'s ${m.column} as text` : `Link ${plural(m.linked.length, { one: m.rowOne, many: m.rowMany })} to ${m.target}`)) } : {}),
  };
}

// The preview, kept on Bike's reply; any change still waiting in the chat is replaced.
async function saveDraft(sql: postgres.Sql, w: W, job: Job, draft: CustomizeDraft): Promise<string> {
  return sql.begin(async (tx) => {
    await tx.unsafe(`update ${S(w.company)}.plans set status = 'replaced' where chat = $1 and status = 'waiting'`, [job.chatId]);
    const [{ v }] = (await tx.unsafe<{ v: number }[]>(`select coalesce(max(version), 0) + 1 as v from ${S(w.company)}.plans where chat = $1`, [job.chatId])) as unknown as [{ v: number }];
    const [row] = await tx.unsafe<{ id: string }[]>(`insert into ${S(w.company)}.plans (chat, message, version, draft, app, created_at) values ($1, $2, $3, $4, $5, $6) returning id`, [
      job.chatId, job.replyId, v, tx.json(draft as never), draft.app, (w.now ?? new Date()).toISOString(),
    ]);
    await logEvent(tx, w.company, { at: w.now ?? new Date(), who: w.person, app: draft.app, event: "customize.preview", details: { version: draft.version, changes: draft.words.map((x) => x.explain).join("; ") }, chat: job.chatId });
    return row!.id;
  });
}

// --- Apply (6d–6e, 6i–6j) ------------------------------------------------------------------------------------

export const CHECK_PART = "Check every connection still points at something";
export const NOTHING_YET = "Nothing changes for anyone until every part is done.";

// The Part / Status rows: each change, each data move, each rename's rows, each rule it moved, then the connection check.
export function applyParts(d: Pick<CustomizeDraft, "words" | "renames" | "moveParts">): string[] {
  return [
    ...d.words.map((x) => x.part ?? x.explain),
    ...(d.moveParts ?? []),
    ...(d.renames ?? []).flatMap((r) => [
      ...(r.count ? [`The ${plural(r.count, r.rows)} at ${r.from} are now at ${r.to}`] : []),
      ...r.uses.filter((u) => u.kind !== "total").map((u) => `${u.kind === "connection" ? "Connection" : "Rule"}: ${u.text.replace(/\.$/, "")}`),
    ]),
    CHECK_PART,
  ];
}

// Apply: the admin's click and Bike's working reply now; the change set and the reply's Part / Status after.
export async function applyFromChat(sql: postgres.Sql, w: W, chatId: string, planId: string): Promise<{ work: Work }> {
  const plan = await waitingChange(sql, w, planId);
  if (plan.chatId !== chatId || plan.status !== "waiting") throw new KernelError("That preview has been replaced or applied.");
  const draft = plan.draft as CustomizeDraft;
  await mustBeAdmin(sql, w);
  const app = (await appsOf(sql, w.company)).find((a) => a.id === draft.app);
  if (!app) throw new KernelError("That app doesn't exist.");
  await sql.begin((tx) => mustSee(tx, w, app.id));
  const today = await sql.begin((tx) => todayOf(tx, w.company, w.now ?? new Date()));
  const ctx: Ctx = { company: w.company, person: w.person, way: "screen", today, ...(w.now ? { now: w.now } : {}) };
  // A data move with rows it can't map has no Apply (m27-b); the kernel would refuse it too.
  const preview = await previewCustomize(sql, ctx, app.id, draft.changes, draft.words.map((x) => x.explain));
  if (preview.moves.some((m) => m.cantMap.length)) throw new KernelError("Some rows can’t be moved yet, so nothing can move. Send your message again once they can.");
  const button = draft.button ?? preview.moves.map((m) => moveView(m).button).find(Boolean) ?? `Apply ${plural(draft.words.length, { one: "change", many: "changes" })}`;
  const replyId = await sql.begin(async (tx) => {
    await addMessage(tx, w, chatId, { from: "person", text: button });
    return addMessage(tx, w, chatId, { from: "bike", text: "", status: "working" });
  });
  return { work: () => runApply(sql, ctx, w, chatId, replyId, planId, app) };
}

async function runApply(sql: postgres.Sql, ctx: Ctx, w: W, chatId: string, replyId: string, planId: string, app: App): Promise<void> {
  const plan = await waitingChange(sql, w, planId);
  const draft = plan.draft as CustomizeDraft;
  const labels = applyParts({ words: draft.words as CustomizeDraft["words"], renames: draft.renames ?? [], ...(draft.moveParts ? { moveParts: draft.moveParts } : {}) });
  const text = `Applying the change${draft.words.length + (draft.renames?.length ?? 0) > 1 ? "s" : ""} to ${app.file.name}. This takes a few seconds.`;
  // The change set is one transaction that takes well under a second, so the list is shown once it is finished
  // (plan §9j F11 default 2).
  const show = (state: "done" | "failed", extra: Part[]) =>
    updateMessage(sql, w, replyId, { text, parts: [{ kind: "status", head: "Part", rows: labels.map((label, i) => ({ label, state: state === "done" ? "done" : i === 0 ? "failed" : "next" })), note: NOTHING_YET }, ...extra], status: state });
  try {
    const out = await applyCustomize(sql, ctx, app.id, draft.changes, { basedOn: draft.basedOn, words: draft.words.map((x) => x.explain), chat: chatId, title: draft.title ?? null });
    await sql.unsafe(`update ${S(w.company)}.plans set status = 'created', change_set = $2 where id = $1`, [planId, out.changeSet]);
    // Named by what it last changed (12b): "Customer contracts: Legal review step".
    if (draft.title) await renameChat(sql, w, chatId, `${app.file.name}: ${draft.title}`);
    await show("done", [{ kind: "text", text: `Done. ${app.file.name} is at version ${out.version}.` }]);
    await writeSuggestions(sql, { company: w.company, person: w.person, appId: app.id, ...(w.now ? { now: w.now } : {}) }, out.version);
  } catch (e) {
    if (!(e instanceof KernelError)) console.error(e);
    await show("failed", [{ kind: "text", text: e instanceof KernelError ? e.message : TRY_AGAIN }]);
  }
}
