import type { z } from "zod";
import type { Expr } from "../../appfile/expr.ts";
import type { CapabilityFile, checkSchema, Column, Mover, Rule, Sheet, Step, viewSchema } from "../../appfile/file.ts";
import { LinkError, linkInstead, textInstead, type LinkInstead } from "./link-instead.ts";
import { AccessChangeError, defaultAccess, setSheetAccess, type SheetAccess } from "./sheet-access.ts";

// A Customize change, by ids, as the kernel applies it to a capability file (6c–6l). Prompt 3 says what to
// change in names; compile.ts turns that into these. Each one only adds or renames, so no row moves: rows keep
// their column and step ids, and a rename changes a name only. The one exception (M27): link_column, a typed
// column turned into a link, whose rows the kernel moves on Apply (move.ts).

type View = z.infer<typeof viewSchema>;
type Check = z.infer<typeof checkSchema>;
type Sort = NonNullable<Sheet["sort"]>;

export type Change =
  | { kind: "add_sheet"; sheet: Sheet }
  | { kind: "add_column"; sheet: string; column: Column; after?: string }
  | { kind: "add_step"; sheet: string; step: Step; after: string }
  // Nothing named: the capability itself.
  | { kind: "rename"; sheet?: string; column?: string; step?: string; name: string }
  | { kind: "set_step_movers"; sheet: string; step: string; moveOut?: Mover; moveIn?: Mover }
  | { kind: "add_person_to_role"; role: string; person: string }
  // A rule added, or one with the same id replaced (prompt 4 writes it).
  | { kind: "set_rule"; rule: Rule }
  // F11 (decided Dec 6): a rule taken out, a change of its own that moves no rows; the earlier version keeps it, so
  // undoing the change brings it back. Refused while another rule depends on it (company.ts).
  | { kind: "remove_rule"; rule: string }
  | { kind: "set_role_view"; role: string; view: View }
  | { kind: "set_labels"; sheet: string; row?: { one: string; many: string }; addAction?: string; buttons?: Record<string, string> }
  | { kind: "set_hint_column"; sheet: string; column: string; hintFor: string | null }
  | { kind: "set_default_sort"; sheet: string; sort: Sort | null }
  | { kind: "add_sheet_check"; sheet: string; check: Check }
  // 0.3: the sheet's form (null: none, one Details tab), and a question shown only sometimes (null: always).
  | { kind: "set_form"; sheet: string; form: Sheet["form"] | null }
  | { kind: "set_show_when"; sheet: string; column: string; showWhen: Expr | null }
  // M29: a computed column's formula written again; its values are worked out again on Apply (fillNewComputed).
  | { kind: "set_formula"; sheet: string; column: string; expr: Expr }
  // C1: who sees a sheet's rows, per role (sheet-access.ts).
  | ({ kind: "set_sheet_access" } & SheetAccess)
  // M27: a typed column becomes a link to another sheet; the typed values are kept, read only.
  | ({ kind: "link_column" } & LinkInstead)
  // N1 (Dec 6), changes that never break rows: choices added; a question made optional or required (required is
  // checked against today's rows), kept unique (checked for rows that share a value); and, on a sheet with no rows
  // (check.ts), anything: choices, questions and steps removed, a question's type changed.
  | { kind: "add_choices"; sheet: string; column: string; choices: { id: string; name: string }[] }
  | { kind: "remove_choices"; sheet: string; column: string; choices: string[] }
  | { kind: "set_required"; sheet: string; column: string; required: boolean }
  | { kind: "set_unique"; sheet: string; column: string; unique: boolean }
  | { kind: "remove_column"; sheet: string; column: string }
  | { kind: "remove_step"; sheet: string; step: string }
  | { kind: "set_type"; sheet: string; column: string; type: Column["type"]; options?: { id: string; name: string }[] }
  // N1: a choice made plain text on a sheet with rows, a data move like link_column: the choice is kept, read only.
  | { kind: "choice_as_text"; sheet: string; column: string };

export class ChangeError extends Error {}

function sheetOf(file: CapabilityFile, id: string): Sheet {
  const s = file.sheets.find((x) => x.id === id);
  if (!s) throw new ChangeError(`${file.name} has no sheet “${id}”.`);
  return s;
}

function stepOf(sheet: Sheet, id: string): Step {
  const s = sheet.steps?.find((x) => x.id === id);
  if (!s) throw new ChangeError(`${sheet.name} has no step “${id}”.`);
  return s;
}

function columnOf(sheet: Sheet, id: string): Column {
  const c = sheet.columns.find((x) => x.id === id);
  if (!c) throw new ChangeError(`${sheet.name} has no column “${id}”.`);
  return c;
}

function roleOf(file: CapabilityFile, id: string) {
  const r = file.roles.find((x) => x.id === id);
  if (!r) throw new ChangeError(`${file.name} has no role “${id}”.`);
  return r;
}

function applyOne(file: CapabilityFile, c: Change): void {
  switch (c.kind) {
    case "add_sheet":
      if (file.sheets.some((s) => s.id === c.sheet.id)) throw new ChangeError(`${file.name} already has a sheet “${c.sheet.id}”.`);
      file.sheets.push(c.sheet);
      // Roles that see only some rows get a way to see the new sheet's, or leave it to admins (C1).
      defaultAccess(file, c.sheet);
      return;
    case "add_column": {
      const sheet = sheetOf(file, c.sheet);
      if (sheet.columns.some((x) => x.id === c.column.id)) throw new ChangeError(`${sheet.name} already has a column “${c.column.id}”.`);
      // Before the step column when no place is named, so the step stays last as the tables show it.
      const at = c.after ? sheet.columns.indexOf(columnOf(sheet, c.after)) + 1 : sheet.columns.findIndex((x) => x.type === "step");
      sheet.columns.splice(at < 0 ? sheet.columns.length : at, 0, c.column);
      return;
    }
    case "add_step": {
      const sheet = sheetOf(file, c.sheet);
      if (sheet.steps?.some((x) => x.id === c.step.id)) throw new ChangeError(`${sheet.name} already has a step “${c.step.id}”.`);
      const after = stepOf(sheet, c.after);
      sheet.steps!.splice(sheet.steps!.indexOf(after) + 1, 0, c.step);
      return;
    }
    case "rename": {
      if (!c.sheet) {
        file.name = c.name;
        return;
      }
      const sheet = sheetOf(file, c.sheet);
      if (c.step) stepOf(sheet, c.step).name = c.name;
      else if (c.column) columnOf(sheet, c.column).name = c.name;
      else sheet.name = c.name;
      return;
    }
    case "set_step_movers": {
      const step = stepOf(sheetOf(file, c.sheet), c.step);
      for (const k of ["moveOut", "moveIn"] as const) {
        if (!c[k]) continue;
        if (c[k] === "anyone") delete step[k];
        else step[k] = c[k];
      }
      return;
    }
    case "add_person_to_role": {
      const role = roleOf(file, c.role);
      if (role.members.kind !== "people") throw new ChangeError(`${role.name} is whoever a column names, so nobody is added to it by name.`);
      if (!role.members.people.includes(c.person)) role.members.people.push(c.person);
      return;
    }
    case "remove_rule": {
      const i = file.rules.findIndex((r) => r.id === c.rule);
      if (i < 0) throw new ChangeError(`${file.name} has no rule “${c.rule}”.`);
      file.rules.splice(i, 1);
      return;
    }
    case "set_rule": {
      const i = file.rules.findIndex((r) => r.id === c.rule.id);
      if (i >= 0) file.rules[i] = c.rule;
      else file.rules.push(c.rule);
      return;
    }
    case "set_role_view":
      roleOf(file, c.role).view = c.view;
      return;
    case "set_labels": {
      const sheet = sheetOf(file, c.sheet);
      if (c.row) sheet.row = c.row;
      if (c.addAction) sheet.addAction = c.addAction;
      for (const [id, button] of Object.entries(c.buttons ?? {})) stepOf(sheet, id).button = button;
      return;
    }
    case "set_hint_column": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (c.hintFor) col.hintFor = c.hintFor;
      else delete col.hintFor;
      return;
    }
    case "set_default_sort": {
      const sheet = sheetOf(file, c.sheet);
      if (c.sort) sheet.sort = c.sort;
      else delete sheet.sort;
      return;
    }
    case "add_sheet_check": {
      const sheet = sheetOf(file, c.sheet);
      if (sheet.checks?.some((x) => x.id === c.check.id)) throw new ChangeError(`${sheet.name} already has a check “${c.check.id}”.`);
      sheet.checks = [...(sheet.checks ?? []), c.check];
      return;
    }
    case "set_form": {
      const sheet = sheetOf(file, c.sheet);
      for (const id of [...(c.form?.tabs.flatMap((t) => t.sections.flatMap((s) => s.columns)) ?? []), ...(c.form?.quick ?? [])]) columnOf(sheet, id);
      if (c.form) sheet.form = c.form;
      else delete sheet.form;
      return;
    }
    case "set_show_when": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (c.showWhen) col.showWhen = c.showWhen;
      else delete col.showWhen;
      return;
    }
    case "set_formula": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (col.type !== "computed") throw new ChangeError(`${col.name} is answered, not worked out, so it has no formula to change.`);
      col.expr = c.expr;
      return;
    }
    case "link_column": {
      try {
        const out = linkInstead(file, c);
        file.sheets = out.sheets;
        file.roles = out.roles;
      } catch (e) {
        if (e instanceof LinkError) throw new ChangeError(e.message);
        throw e;
      }
      return;
    }
    case "add_choices": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (col.type !== "choice") throw new ChangeError(`${col.name} isn't a choice, so it has no choices to add to.`);
      const have = col.options ?? [];
      const fresh = c.choices.filter((o) => !have.some((h) => h.id === o.id || h.name.toLowerCase() === o.name.trim().toLowerCase()));
      if (!fresh.length) throw new ChangeError(`${col.name} already has ${c.choices.map((o) => `“${o.name}”`).join(", ")}.`);
      col.options = [...have, ...fresh.map((o) => ({ id: o.id, name: o.name.trim() }))];
      return;
    }
    case "remove_choices": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (col.type !== "choice") throw new ChangeError(`${col.name} isn't a choice, so it has no choices to remove.`);
      for (const id of c.choices) if (!col.options?.some((o) => o.id === id)) throw new ChangeError(`${col.name} has no choice “${id}”.`);
      col.options = (col.options ?? []).filter((o) => !c.choices.includes(o.id));
      if (!col.options.length) throw new ChangeError(`${col.name} would have no choices left.`);
      return;
    }
    case "set_required": {
      const sheet = sheetOf(file, c.sheet);
      const col = columnOf(sheet, c.column);
      if (col.type === "computed" || col.type === "step" || col.replacedBy) throw new ChangeError(`${col.name} is filled in by Bike, so it isn't asked as required or optional.`);
      if (!c.required && col.id === sheet.titleColumn) throw new ChangeError(`${col.name} names each ${sheet.row?.one ?? "row"}, so it stays required.`);
      if (c.required) col.required = true;
      else delete col.required;
      return;
    }
    case "set_unique": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (c.unique) col.unique = true;
      else delete col.unique;
      return;
    }
    case "remove_column": {
      const sheet = sheetOf(file, c.sheet);
      const col = columnOf(sheet, c.column);
      if (col.id === sheet.titleColumn) throw new ChangeError(`${col.name} names each ${sheet.row?.one ?? "row"}, so it can't be removed; it can be renamed.`);
      if (col.type === "step") throw new ChangeError(`${col.name} holds each ${sheet.row?.one ?? "row"}'s step, so it can't be removed.`);
      sheet.columns = sheet.columns.filter((x) => x.id !== col.id);
      // Out of the form, the sort, hints and role views; a rule, check or formula that reads it is refused by the checks.
      if (sheet.form) {
        for (const t of sheet.form.tabs) for (const sec of t.sections) sec.columns = sec.columns.filter((x) => x !== col.id);
        if (sheet.form.quick) sheet.form.quick = sheet.form.quick.filter((x) => x !== col.id);
      }
      if (sheet.sort?.column === col.id) delete sheet.sort;
      else if (sheet.sort?.then?.column === col.id) delete sheet.sort.then;
      for (const x of sheet.columns) if (x.hintFor === col.id) delete x.hintFor;
      for (const r of file.roles) {
        if (r.view?.sheet !== sheet.id) continue;
        r.view.columns = r.view.columns.filter((v) => v.column !== col.id);
        for (const v of r.view.columns) if (v.hint === col.id) delete v.hint;
        if (r.view.form) r.view.form = r.view.form.filter((f) => (Array.isArray(f) ? !f.includes(col.id) : f !== col.id)) as typeof r.view.form;
      }
      return;
    }
    case "remove_step": {
      const sheet = sheetOf(file, c.sheet);
      const st = stepOf(sheet, c.step);
      if (st.start) throw new ChangeError(`${st.name} is where every ${sheet.row?.one ?? "row"} starts, so it can't be removed; it can be renamed.`);
      sheet.steps = sheet.steps!.filter((x) => x.id !== st.id);
      return;
    }
    case "set_type": {
      const col = columnOf(sheetOf(file, c.sheet), c.column);
      if (["step", "computed", "link"].includes(c.type) || ["step", "computed"].includes(col.type)) throw new ChangeError(`${col.name} can't become a ${c.type.replaceAll("_", " ")} question this way.`);
      col.type = c.type;
      if (c.type === "choice") col.options = c.options ?? [];
      else delete col.options;
      if (col.type !== "link") delete col.link;
      if (c.type !== "number") {
        delete col.min;
        delete col.max;
      }
      if (!["text", "email", "phone"].includes(c.type)) delete col.unique;
      delete col.default;
      return;
    }
    case "choice_as_text": {
      try {
        const out = textInstead(file, c);
        file.sheets = out.sheets;
        file.roles = out.roles;
      } catch (e) {
        if (e instanceof LinkError) throw new ChangeError(e.message);
        throw e;
      }
      return;
    }
    case "set_sheet_access": {
      const { kind: _kind, ...access } = c;
      try {
        setSheetAccess(file, access);
      } catch (e) {
        if (e instanceof AccessChangeError) throw new ChangeError(e.message);
        throw e;
      }
      return;
    }
  }
}

// The file as the changes leave it. Neither the file nor the changes passed in are ever changed: each change is
// copied first, so a sheet or column it adds is the file's own and a later change to it can't reach back into the
// change (found on Nov 3: the same changes applied twice failed with "already has a column"). Pure: the same file
// and changes always give the same result.
export function applyChanges(file: CapabilityFile, changes: readonly Change[]): CapabilityFile {
  const out = structuredClone(file);
  for (const c of changes) applyOne(out, structuredClone(c));
  return out;
}
