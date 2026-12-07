import { describe, expect, it } from "vitest";
import { PEOPLE, salesLeadsFile } from "../../../test/fixtures.ts";
import type { CapabilityFile, Column, Sheet } from "../../appfile/file.ts";
import { validateFile } from "../../appfile/validate.ts";
import { applyChanges, ChangeError, type Change } from "./changes.ts";
import { accessLines, defaultAccess } from "./sheet-access.ts";

// C1: who sees a sheet a Customize change adds, and the change that says who sees a sheet. Pure: no database.

const people = new Set(Object.values(PEOPLE));
const valid = (f: CapabilityFile) => {
  const r = validateFile(f, { people });
  expect(r.ok ? [] : r.errors).toEqual([]);
};
const role = (f: CapabilityFile, id: string) => f.roles.find((r) => r.id === id)!;

function companies(extra: Column[] = []): Sheet {
  return {
    id: "companies",
    name: "Companies",
    kind: "list",
    row: { one: "company", many: "companies" },
    titleColumn: "name",
    columns: [{ id: "name", name: "Name", type: "text", required: true }, { id: "website", name: "Website", type: "url" }, ...extra],
  };
}
const owner: Column = { id: "owner", name: "Owner", type: "person", default: { kind: "creator" } };
const addCompanies = (extra: Column[] = []): Change => ({ kind: "add_sheet", sheet: companies(extra) });

describe("a new sheet under a role that sees its own rows", () => {
  it("is seen by its Owner column", () => {
    const f = applyChanges(salesLeadsFile(), [addCompanies([owner])]);
    expect(role(f, "lead_owners").scopeColumns).toEqual({ leads: { column: "owner" }, companies: { column: "owner" } });
    expect(role(f, "lead_owners").sheets).toBeUndefined();
    valid(f);
    expect(accessLines(salesLeadsFile(), f)).toEqual(["Lead owners see their own companies, by Owner."]);
  });

  it("is seen by the person column filled with whoever adds the row, when none is called Owner", () => {
    const f = applyChanges(salesLeadsFile(), [
      addCompanies([
        { id: "contact", name: "Contact", type: "person" },
        { id: "added_by", name: "Added by", type: "person", default: { kind: "creator" } },
      ]),
    ]);
    expect(role(f, "lead_owners").scopeColumns?.companies).toEqual({ column: "added_by" });
    valid(f);
  });

  it("is seen one link away when it points at a sheet the role decides by a person column", () => {
    const f = applyChanges(salesLeadsFile(), [
      { kind: "add_sheet", sheet: { ...companies([{ id: "lead", name: "Lead", type: "link", link: { sheet: "leads" } }]), id: "calls", name: "Calls", row: { one: "call", many: "calls" } } },
    ]);
    expect(role(f, "lead_owners").scopeColumns?.calls).toEqual({ via: "lead", column: "owner" });
    valid(f);
    expect(accessLines(salesLeadsFile(), f)).toEqual(["Lead owners see their own calls, by Lead's Owner."]);
  });

  it("is left to admins when nothing says whose a row is", () => {
    const f = applyChanges(salesLeadsFile(), [addCompanies()]);
    expect(role(f, "lead_owners").sheets).toEqual(["leads"]);
    expect(role(f, "lead_owners").scopeColumns).toEqual({ leads: { column: "owner" } });
    valid(f);
    expect(accessLines(salesLeadsFile(), f)).toEqual(["Lead owners won't see Companies yet."]);
  });

  it("leaves roles that see every row, and roles with their own list of sheets, as they are", () => {
    const before = salesLeadsFile();
    role(before, "lead_owners").sheets = ["leads"];
    const f = applyChanges(before, [addCompanies()]);
    expect(role(f, "sales_managers")).toEqual(role(before, "sales_managers"));
    expect(role(f, "lead_owners")).toEqual(role(before, "lead_owners"));
    valid(f);
  });

  it("skips lines, which go with their document", () => {
    const f = salesLeadsFile();
    const was = structuredClone(f);
    defaultAccess(f, { ...companies(), kind: "lines", parentSheet: "leads" });
    expect(f).toEqual(was);
  });

  it("gives the same file for the same change", () => {
    expect(applyChanges(salesLeadsFile(), [addCompanies([owner])])).toEqual(applyChanges(salesLeadsFile(), [addCompanies([owner])]));
  });
});

describe("set_sheet_access", () => {
  const withCompanies = (extra: Column[] = []) => applyChanges(salesLeadsFile(), [addCompanies(extra)]);

  it("all: a role that sees its own rows gets one beside it that sees every company", () => {
    const before = withCompanies();
    const f = applyChanges(before, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "all" }]);
    expect(role(f, "lead_owners").sheets).toEqual(["leads"]);
    expect(role(f, "lead_owners_companies")).toEqual({
      id: "lead_owners_companies",
      name: "Lead owners on Companies",
      members: { kind: "column", sheet: "leads", column: "owner" },
      can: ["see", "add", "edit", "move_steps"],
      sheets: ["companies"],
      scope: "all",
      beside: { role: "lead_owners", sheet: "companies" },
    });
    valid(f);
    expect(accessLines(before, f)).toEqual(["Lead owners see every company."]);
  });

  it("all, asked again, changes the role beside it rather than adding a second", () => {
    const once = applyChanges(withCompanies(), [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "all" }]);
    const twice = applyChanges(once, [{ kind: "set_sheet_access", role: "lead_owners_companies", sheet: "companies", sees: "all" }]);
    expect(twice.roles.length).toBe(once.roles.length);
  });

  it("none: Sales managers stop seeing Companies; the change is refused when it would leave them nothing", () => {
    const before = withCompanies();
    const f = applyChanges(before, [{ kind: "set_sheet_access", role: "sales_managers", sheet: "companies", sees: "none" }]);
    expect(role(f, "sales_managers").sheets).toEqual(["leads"]);
    valid(f);
    expect(accessLines(before, f)).toEqual(["Sales managers won't see Companies any more."]);
    expect(() => applyChanges(salesLeadsFile(), [{ kind: "set_sheet_access", role: "lead_owners", sheet: "leads", sees: "none" }])).toThrow(ChangeError);
  });

  it("by_column: on a role that sees its own rows; on a role that sees every row, one beside it", () => {
    const before = withCompanies([owner]);
    const own = applyChanges(withCompanies([{ ...owner, id: "rep", name: "Rep" }]), [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "by_column", column: "rep" }]);
    expect(role(own, "lead_owners").scopeColumns?.companies).toEqual({ column: "rep" });
    valid(own);

    const managers = applyChanges(before, [{ kind: "set_sheet_access", role: "sales_managers", sheet: "companies", sees: "by_column", column: "owner" }]);
    expect(role(managers, "sales_managers").sheets).toEqual(["leads"]);
    expect(role(managers, "sales_managers_companies")).toMatchObject({ scope: "own", sheets: ["companies"], scopeColumns: { companies: { column: "owner" } }, can: ["see", "add", "edit", "delete", "move_steps"] });
    valid(managers);
    expect(accessLines(before, managers)).toEqual(["Sales managers see their own companies, by Owner."]);
  });

  it("through_link: whose a row is, one link away", () => {
    const before = withCompanies([{ id: "lead", name: "Lead", type: "link", link: { sheet: "leads" } }]);
    // The default already found the link; set again, it stays one rule, checked as before.
    const f = applyChanges(before, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "through_link", via: "lead", column: "owner" }]);
    expect(role(f, "lead_owners").scopeColumns?.companies).toEqual({ via: "lead", column: "owner" });
    valid(f);
  });

  it("a role on that one sheet alone changes how it sees it in place", () => {
    const before = salesLeadsFile();
    const f = applyChanges(before, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "leads", sees: "all" }]);
    expect(role(f, "lead_owners")).toMatchObject({ scope: "all" });
    expect(role(f, "lead_owners").scopeColumns).toBeUndefined();
    expect(f.roles.length).toBe(2);
    valid(f);
  });

  it("never takes the id of a role that's already there, and never folds a role that only looks like one beside another", () => {
    const before = withCompanies();
    // A role of its own whose id happens to read like one added beside Lead owners.
    before.roles.push({ id: "lead_owners_companies", name: "Company keepers", members: { kind: "everyone" }, can: ["see"], sheets: ["companies"], scope: "all" });
    const f = applyChanges(before, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "all" }]);
    expect(role(f, "lead_owners_companies").name).toBe("Company keepers");
    expect(role(f, "lead_owners_companies_2")).toMatchObject({ name: "Lead owners on Companies", beside: { role: "lead_owners", sheet: "companies" } });
    valid(f);
  });

  it("is changed through its role: back to their own by Owner switches the role beside it off; none switches it off too", () => {
    const before = withCompanies([owner]);
    const all = applyChanges(before, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "all" }]);
    const own = applyChanges(all, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "by_column", column: "owner" }]);
    expect(role(own, "lead_owners").sheets).toEqual(["leads", "companies"]);
    expect(role(own, "lead_owners").scopeColumns?.companies).toEqual({ column: "owner" });
    expect(role(own, "lead_owners_companies").sheets).toEqual([]);
    valid(own);
    expect(accessLines(all, own)).toEqual(["Lead owners see their own companies, by Owner."]);
    // Asked again for every company, the same role beside it comes back on.
    const again = applyChanges(own, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "all" }]);
    expect(again.roles.length).toBe(all.roles.length);
    expect(role(again, "lead_owners_companies").sheets).toEqual(["companies"]);
    const none = applyChanges(all, [{ kind: "set_sheet_access", role: "lead_owners_companies", sheet: "companies", sees: "none" }]);
    expect(role(none, "lead_owners_companies").sheets).toEqual([]);
    expect(role(none, "lead_owners").sheets).toEqual(["leads"]);
    valid(none);
    expect(accessLines(all, none)).toEqual(["Lead owners won't see Companies any more."]);
  });

  it("names a role or sheet that doesn't exist in plain words", () => {
    expect(() => applyChanges(salesLeadsFile(), [{ kind: "set_sheet_access", role: "nobody", sheet: "leads", sees: "all" }])).toThrow("Sales leads has no role “nobody”.");
  });
});

// Found on Nov 3 (live: "Budgets already has a column “spent”"; C3: "Contacts already has a column
// “total_of_entries”"): applying changes put a new sheet into the file as the change's own object, so a later change
// to that sheet changed the change itself, and the same changes applied again failed. Applying must leave them as
// they were.
describe("applying changes never changes the changes", () => {
  it("a new sheet with a column added to it applies twice, the same both times", () => {
    const changes: Change[] = [
      { kind: "add_sheet", sheet: companies() },
      { kind: "add_column", sheet: "companies", column: { id: "total", name: "Total", type: "money" } },
    ];
    const was = structuredClone(changes);
    const once = applyChanges(salesLeadsFile(), changes);
    expect(changes).toEqual(was);
    expect(applyChanges(salesLeadsFile(), changes)).toEqual(once);
  });
});

