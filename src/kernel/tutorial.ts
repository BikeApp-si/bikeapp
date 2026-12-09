import { createHash } from "node:crypto";
import { q } from "../tables/ddl.ts";
import { accessSummary, summaryHash, type AccessSummary } from "./access-summary.ts";
import type { Call } from "./call.ts";
import { KernelError } from "./company.ts";

// From Bike 1's server/kernel/tutorial.ts: an app's tutorial (0.4, M24; G6), one per version and kind of access,
// checked against that access before it's kept, so nobody reads a step they can't take. Written once (src/tutorials/
// write.ts); read back by everyone with the same access. Its card shows on an app made from now on, and after a
// Customize change, for each person until "Got it", and again only when their own steps change.

export type TutorialStep = { title: string; text: string; does: { kind: "add" | "edit" | "move" | "read" | "wait"; sheet: string; step: string | null } };
export type Tutorial = { purpose: string; steps: TutorialStep[]; waits: string[]; cannot: string[] };
export type TutorialCard = { kind: "new" | "changed"; change: string | null; isNew: string[] } | null;

// What the person reads: their tutorial (or what's needed to write it), and its card.
export type TutorialState =
  | { ready: true; app: string; capability: string; tutorial: Tutorial; card: TutorialCard }
  | { ready: false; app: string; capability: string; company: string; summary: AccessSummary; version: number; hash: string };

const stepsHashOf = (t: Tutorial) => createHash("sha256").update(JSON.stringify(t.steps.map((s) => [s.title, s.text]))).digest("hex").slice(0, 32);
const S = (call: Call) => q(call.setup.schema);

async function kept(call: Call, app: string, version: number, hash: string) {
  const [t] = await call.tx.unsafe<{ id: string; page: Tutorial; steps_hash: string }[]>(`select id, page, steps_hash from ${S(call)}.tutorials where app = $1 and version = $2 and access_hash = $3`, [
    app,
    version,
    hash,
  ]);
  return t ?? null;
}

// Refused, as the summary is, when the person can't see the app.
export async function tutorialState(call: Call, appRef: string): Promise<TutorialState> {
  const summary = await accessSummary(call, appRef);
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef)!;
  const hash = summaryHash(summary);
  const have = await kept(call, app.id, app.version, hash);
  if (!have) {
    const [co] = await call.tx.unsafe<{ name: string | null }[]>(`select name from ${S(call)}.company`);
    return { ready: false, app: app.id, capability: summary.capability, company: co?.name ?? call.setup.company, summary, version: app.version, hash };
  }
  return { ready: true, app: app.id, capability: summary.capability, tutorial: have.page, card: await cardFor(call, app.id, have.page, have.steps_hash) };
}

async function cardFor(call: Call, app: string, tutorial: Tutorial, stepsHash: string): Promise<TutorialCard> {
  const [a] = await call.tx.unsafe<{ introduce: boolean; change_title: string | null }[]>(`select introduce, change_title from ${S(call)}.apps where id = $1`, [app]);
  if (!a?.introduce) return null;
  const [seen] = await call.tx.unsafe<{ tutorial: string; steps_hash: string }[]>(`select tutorial, steps_hash from ${S(call)}.tutorial_seen where person = $1 and app = $2`, [call.ctx.person, app]);
  if (!seen) return { kind: a.change_title ? "changed" : "new", change: a.change_title, isNew: [] };
  if (seen.steps_hash === stepsHash) return null;
  // Their steps changed since they last closed it: the ones they haven't read before are marked.
  const [before] = await call.tx.unsafe<{ page: Tutorial }[]>(`select page from ${S(call)}.tutorials where id = $1`, [seen.tutorial]);
  const read = new Set((before?.page.steps ?? []).map((s) => s.title));
  return { kind: "changed", change: a.change_title, isNew: tutorial.steps.filter((s) => !read.has(s.title)).map((s) => s.title) };
}

// Kept once per version and access; a second writer for the same key keeps the first.
export async function saveTutorial(call: Call, app: string, version: number, hash: string, t: Tutorial, at: Date = call.ctx.now ?? new Date()) {
  await call.tx.unsafe(`insert into ${S(call)}.tutorials (app, version, access_hash, page, steps_hash, written_at) values ($1, $2, $3, $4, $5, $6) on conflict do nothing`, [
    app,
    version,
    hash,
    call.tx.json(t as never),
    stepsHashOf(t),
    at.toISOString(),
  ]);
}

// "Got it": the tutorial this person read is the one they've closed.
export async function closeTutorial(call: Call, appRef: string, at: Date = call.ctx.now ?? new Date()): Promise<void> {
  const summary = await accessSummary(call, appRef);
  const app = call.setup.apps.find((a) => a.id === appRef || a.key === appRef)!;
  const t = await kept(call, app.id, app.version, summaryHash(summary));
  if (!t) throw new KernelError("There's no tutorial to close yet.");
  await call.tx.unsafe(
    `insert into ${S(call)}.tutorial_seen (person, app, tutorial, steps_hash, seen_at) values ($1, $2, $3, $4, $5) on conflict (person, app) do update set tutorial = excluded.tutorial, steps_hash = excluded.steps_hash, seen_at = excluded.seen_at`,
    [call.ctx.person, app.id, t.id, t.steps_hash, at.toISOString()],
  );
}

// The answer, checked against the access it was written for: every step something that access allows, and no
// sheet or step of the app named in a step that the reader doesn't have.
export function checkTutorial(summary: AccessSummary, t: Tutorial): string[] {
  const p: string[] = [];
  // An admin's "can't" names only what nobody can do here (S1): a limit the summary itself has.
  if (summary.admin) for (const line of t.cannot) if (!adminCannot(summary, line)) p.push(`“${line}”: this person is an admin and can do this; leave it out of cannot.`);
  const sheets = new Map(summary.sheets.map((s) => [s.name.toLowerCase(), s]));
  t.steps.forEach((s, i) => {
    const at = `Step ${i + 1} (“${s.title}”)`;
    const sheet = sheets.get(s.does.sheet.toLowerCase());
    if (!sheet) return void p.push(`${at}: “${s.does.sheet}” isn't a sheet this person sees.`);
    if (s.does.kind === "add" && !sheet.add) p.push(`${at}: this person can't add to ${sheet.name}.`);
    if (s.does.kind === "edit" && !sheet.edit) p.push(`${at}: this person can't change ${sheet.name}.`);
    // A ledger's entries are only added (M29): a wrong one is reversed, never changed or deleted.
    // Only an instruction to ("change it", "delete the move"), not saying it can't be ("never changed or deleted").
    if (sheet.reverse !== undefined && /\b(delete|change|edit) (it|them|the|a|an|this|that)\b/i.test(`${s.title} ${s.text}`))
      p.push(`${at}: ${sheet.many} are only added; a wrong one is reversed${sheet.reverse ? "" : " by someone who may add them"}, never changed or deleted.`);
    // A dated sheet's row in force is kept as it is (M30): a change is a new row from the date it changes.
    if (sheet.dated && s.does.kind === "edit" && !/\b(new one|add|still to come|later)\b/i.test(`${s.title} ${s.text}`))
      p.push(`${at}: ${sheet.many} in force aren't changed; a change is a new one from the date it changes.`);
    if (s.does.kind === "move" && !sheet.movesTo.some((m) => m.toLowerCase() === (s.does.step ?? "").toLowerCase()))
      p.push(`${at}: this person can't move ${sheet.many} to “${s.does.step ?? ""}”; that belongs under waits.`);
    // A step they take mustn't send them to a step they can't move into.
    if (s.does.kind === "add" || s.does.kind === "edit" || s.does.kind === "move")
      for (const name of sheet.steps)
        if (!sheet.movesTo.includes(name) && name !== s.does.step && mentions(`${s.title} ${s.text}`, `move it to ${name}`)) p.push(`${at}: this person can't move ${sheet.many} to ${name}.`);
  });
  return p;
}

const mentions = (text: string, phrase: string) => text.toLowerCase().includes(phrase.toLowerCase());

// One line of an admin's "can't", kept only when it names a limit nobody gets past: a step the submitter can't take
// (said as "your own"), a step only the submitter moves out of, a ledger nobody adds to (so nobody reverses), and sheets
// nobody adds to, deletes from or changes (a ledger's entries, a dated sheet's rows in force). Anything else an admin can do.
export function adminCannot(summary: AccessSummary, line: string): boolean {
  const l = line.toLowerCase();
  const sheets = summary.sheets;
  const rules = sheets.flatMap((s) => s.stepRules);
  if (/\b(approve|decline|reject|accept|decide)/.test(l)) return /\b(your own|you submitted|you added|you asked for|yourself|themselves)\b/.test(l) && rules.some((r) => r.includes("not by the person who submitted"));
  if (/\brevers/.test(l)) return sheets.some((s) => s.reverse === false);
  if (/\bmove\b.*\bout of\b/.test(l)) return rules.some((r) => r.startsWith("Out of "));
  if (/\b(delete|remove)/.test(l)) return sheets.some((s) => !s.delete);
  if (/\b(change|edit)/.test(l)) return sheets.some((s) => !s.edit || s.reverse !== undefined || s.dated);
  if (/\b(add|record|create|log)/.test(l)) return sheets.some((s) => !s.add);
  return false;
}
