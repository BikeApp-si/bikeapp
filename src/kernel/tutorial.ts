import type { AccessSummary } from "./access-summary.ts";

// From Bike 1's server/kernel/tutorial.ts: an app's tutorial (0.4, M24) checked against the access it was written
// for, so nobody reads a step they can't take. Only the check is carried over; writing, keeping and the card aren't
// built in Freewheel yet.

export type TutorialStep = { title: string; text: string; does: { kind: "add" | "edit" | "move" | "read" | "wait"; sheet: string; step: string | null } };
export type Tutorial = { purpose: string; steps: TutorialStep[]; waits: string[]; cannot: string[] };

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
