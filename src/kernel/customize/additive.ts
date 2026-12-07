import type { CapabilityFile } from "../../appfile/file.ts";
import { sameJson } from "../../lib/same-json.ts";

// Only adds: every sheet, column, step, role and rule there before is still there, of the same kind, a link
// pointing where it did and a kept column kept. A typed column a link takes the place of (M27) stays, of the same
// kind; the move that fills the link is the kernel's (customize/move.ts).
// The one change allowed to an existing step: it stops being the last one when a step is added after it.
// Customize may also change a rule it keeps (rulesMayChange): a rule moves no data.
// empty (N1): sheets with no rows, by id, whose questions and steps may go or change type: nothing moves.
export function notAdditive(before: CapabilityFile, after: CapabilityFile, opts: { rulesMayChange?: boolean; rulesMayGo?: boolean; empty?: ReadonlySet<string> } = {}): string[] {
  const out: string[] = [];
  for (const s of before.sheets) {
    const a = after.sheets.find((x) => x.id === s.id);
    // A list may become a tree through a new column naming the row above: no row sits under another yet (M28).
    const becomesTree = s.kind === "list" && a?.kind === "tree" && !!a.tree && !s.columns.some((c) => c.id === a.tree!.parent);
    if (!a || (a.kind !== s.kind && !becomesTree)) {
      out.push(
        a && s.kind === "tree"
          ? `${s.name} would stop being a tree, which moves data.`
          : a && a.kind === "tree"
            ? `${s.name} can become a tree only through a new column naming the row each one sits under.`
            : a && (a.kind === "ledger" || s.kind === "ledger")
              ? `${s.name} can't ${s.kind === "ledger" ? "stop being a ledger" : "become a ledger"}: a ledger's entries are only added, so it starts as a new sheet.`
              : a && (a.kind === "dated" || s.kind === "dated")
                ? `${s.name} can't ${s.kind === "dated" ? "stop being kept by date" : "become kept by date"}: a sheet kept by date starts as a new sheet.`
                : `${before.name} would lose its ${s.name} sheet.`,
      );
      continue;
    }
    if (s.tree && a.tree?.parent !== s.tree.parent) out.push(`${s.name} would sit under each other through another column, which moves data.`);
    if (s.ledger && JSON.stringify(a.ledger) !== JSON.stringify(s.ledger)) out.push(`${s.name} would keep its balance another way, which moves data.`);
    if (s.dated && JSON.stringify(a.dated) !== JSON.stringify(s.dated)) out.push(`${s.name} would be kept by date another way, which moves data.`);
    if (opts.empty?.has(s.id)) continue;
    for (const c of s.columns) {
      const ac = a.columns.find((x) => x.id === c.id);
      if (!ac) out.push(`${s.name} would lose its ${c.name} column.`);
      else if (ac.type !== c.type) out.push(`${s.name} › ${c.name} would change from ${c.type} to ${ac.type}, which moves data.`);
      else if (c.link && (ac.link?.sheet !== c.link.sheet || (ac.link.capability ?? null) !== (c.link.capability ?? null))) out.push(`${s.name} › ${c.name} would point somewhere else, which moves data.`);
      else if (c.replacedBy && ac.replacedBy !== c.replacedBy) out.push(`${s.name} › ${c.name} is kept from before and stays as it is.`);
    }
    for (const st of s.steps ?? []) {
      const as = a.steps?.find((x) => x.id === st.id);
      if (!as) out.push(`${s.name} would lose its ${st.name} step.`);
      else if (as.end !== st.end && !(st.end === "final" && !as.end)) out.push(`${s.name} › ${st.name} would end differently.`);
    }
  }
  for (const r of before.roles) if (!after.roles.some((x) => x.id === r.id)) out.push(`${before.name} would lose its ${r.name} role.`);
  for (const r of before.rules) {
    const kept = after.rules.find((x) => x.id === r.id);
    // Freewheel (decided Dec 6): Customize may take a rule out; what depends on it is checked when it is saved.
    if (!kept && !opts.rulesMayGo) out.push(`${before.name} would lose its rule “${r.text}”.`);
    else if (!opts.rulesMayChange && !sameJson(kept, r)) out.push(`${before.name} would change its rule “${r.text}”.`);
  }
  return out;
}
