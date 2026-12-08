import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedFernwood } from "../../../test/fernwood-seeded.ts";
import { salesLeadsFile } from "../../../test/fixtures.ts";
import type { CapabilityFile, Rule } from "../../appfile/file.ts";
import { connect } from "../../db.ts";
import { schemaFor } from "../../tables/apply.ts";
import { tableName } from "../../tables/compile.ts";
import { q } from "../../tables/ddl.ts";
import type { Ctx } from "../call.ts";
import { installApp } from "../company.ts";
import { previewRule } from "../preview.ts";
import { asPerson, listRows } from "../reads.ts";
import { write } from "../write.ts";
import { applyCustomize, previewCustomize } from "./apply.ts";
import { applyChanges, type Change } from "./changes.ts";
import { compileCustomize } from "./compile.ts";
import { usesOf } from "./deps.ts";
import { impactText } from "./impact.ts";
import { renderCapabilityText } from "./text.ts";

// From Bike 1's server/kernel/customize/apply.test.ts: Customize on the seeded Fernwood (test/fernwood-seeded.ts),
// today Oct 27: 6c → 6e (Customer contracts), 6f, 6h → 6j (Hiring), prompt 3's answer compiled by name, and C1. The
// kernel previews and applies; prompt 3's part is in src/chat/customize.test.ts. Freewheel numbers an app's versions
// by its own saves, so a version is checked as one more than the one before (Bike 1's 4 → 5 → 6, Hiring's 3 → 4).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-customize-fernwood";
const S = q(schemaFor(C));
const NOW = new Date("2026-10-27T15:00:00Z");
let ids: Map<string, string>;
const as = (n: string): Ctx => ({ company: C, person: ids.get(n)!, way: "screen", today: "2026-10-27", now: NOW });

type App = { id: string; key: string; version: number; file: CapabilityFile };
const apps = () => sql.unsafe<App[]>(`select a.id, a.key, a.version, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version order by a.position`);
const appNamed = async (name: string) => (await apps()).find((a) => a.file.name === name)!;
const appById = async (id: string) => (await apps()).find((a) => a.id === id)!;
const textOf = async (app: string, file: CapabilityFile) => {
  const files = new Map((await apps()).map((a) => [a.id, a.file] as const));
  files.set(app, file);
  const names = new Map((await sql.unsafe<{ id: string; name: string }[]>(`select id, name from ${S}.people`)).map((p) => [p.id, p.name]));
  return renderCapabilityText(file, { capId: app, files, personName: (id) => names.get(id), viewerId: null });
};

beforeAll(async () => {
  ({ ids } = await seedFernwood(sql, C));
}, 120_000);

describe("6c → 6e: Legal review, Lena, and the reminder at 90 days", () => {
  const chat = crypto.randomUUID();
  let contracts: App;
  let six: Change[];
  const words = ["A Legal review step between Signed and Active, for contracts over $50,000", "Lena Ortiz sees every contract and moves them through Legal review", "The renewal reminder moves from 60 to 90 days before the notice date"];

  beforeAll(async () => {
    contracts = await appNamed("Customer contracts");
    const remind = contracts.file.rules.find((r) => r.id === "remind_owner")!;
    six = [
      { kind: "add_step", sheet: "contracts", after: "signed", step: { id: "legal_review", name: "Legal review", onlyWhen: { op: "gt", args: [{ col: "value" }, 5_000_000] } } },
      { kind: "add_person_to_role", role: "managers", person: ids.get("lena")! },
      { kind: "set_rule", rule: { ...remind, text: "90 days before a contract’s notice date, move it to Renewal due and remind its owner.", trigger: { ...remind.trigger, offsetDays: -90 } } },
    ];
  });

  it("previews the text as it will read (6c), with what it does to today's rows from the kernel", async () => {
    const p = await previewCustomize(sql, as("wade"), contracts.id, six, words);
    expect(p.problems).toEqual([]);
    expect(p.version).toBe(contracts.version + 1);
    const lines = Object.fromEntries((await textOf(contracts.id, p.after)).map((s) => [s.heading, s.lines]));
    expect(lines["Steps"]).toEqual(["Draft → Signed → Legal review, for contracts over $50,000 → Active → Renewal due → Renewed or Ended"]);
    expect(lines["What happens by itself"]![0]).toBe("90 days before a contract’s notice date, move it to Renewal due and remind its owner.");
    expect(lines["Who can see and do what"]![0]).toBe("Wade Wilson, Krishna and Lena Ortiz see every contract, add, edit and move them, and change how it works.");
    // The seed has no Signed contract over $50,000 (Brightline is at Renewal due), and every contract whose
    // 90-day date has passed since Aug 12 was already reminded for that notice date (Orbit Health).
    expect(p.impact).toEqual({ waits: [], fires: [], renamed: [], access: [] });
    expect(impactText(p.impact!)).toBe("");
    expect(await appById(contracts.id)).toMatchObject({ version: contracts.version });
  });

  it("applies as one change set at version 5 (6e), with customize.saved and rule.saved pointing to the chat", async () => {
    const out = await applyCustomize(sql, as("wade"), contracts.id, six, { basedOn: contracts.version, words, chat });
    expect(out.version).toBe(contracts.version + 1);
    const v5 = await appById(contracts.id);
    expect(v5.version).toBe(contracts.version + 1);
    expect(v5.file.sheets[0]!.steps!.map((s) => s.id)).toEqual(["draft", "signed", "legal_review", "active", "renewal_due", "renewed", "ended"]);
    const [set] = await sql.unsafe(`select app, from_version, to_version from ${S}.app_changes where change_set = $1`, [out.changeSet]);
    expect(set).toMatchObject({ app: contracts.id, from_version: contracts.version, to_version: contracts.version + 1 });
    const entries = await sql.unsafe<{ event: string; chat: string; details: Record<string, unknown> }[]>(`select event, chat, details from ${S}.events where chat = $1 and event in ('customize.saved', 'rule.saved') order by seq`, [chat]);
    expect(entries.map((e) => [e.event, e.chat])).toEqual([
      ["customize.saved", chat],
      ["rule.saved", chat],
    ]);
    expect(entries[0]!.details).toMatchObject({ version: contracts.version + 1, changeSet: out.changeSet });
    expect(entries[1]!.details).toEqual({ version: contracts.version + 1, rule: "90 days before a contract’s notice date, move it to Renewal due and remind its owner.", change: "changed" });
  });

  it("6f: a rule from the day a contract was added, previewed on the last 90 days, then added at version 6", async () => {
    const stale: Rule = {
      id: "draft_reminder",
      text: "If a contract is still in Draft 14 days after it was added, remind its owner.",
      reading: { when: "A contract has been in Draft for 14 days", then: "Its owner gets an email reminder" },
      trigger: { kind: "date_reached", sheet: "contracts", from: "added", offsetDays: 14 },
      condition: { op: "eq", args: [{ col: "status" }, "draft"] },
      actions: [{ kind: "notify", columns: ["owner"], message: "This contract is still in Draft." }],
      enabled: true,
    };
    // Quill Media was added on Oct 21, so its 14 days end on Nov 4: nothing in the window.
    expect((await previewRule(sql, as("wade"), contracts.id, stale)).summary).toBe("On your last 90 days, this rule wouldn't have run.");
    const out = await applyCustomize(sql, as("wade"), contracts.id, [{ kind: "set_rule", rule: stale }], { basedOn: contracts.version + 1, words: [stale.text] });
    expect(out.version).toBe(contracts.version + 2);
  });
});

describe("6h → 6j: Hired becomes Offer accepted", () => {
  it("renames the step with its 5 candidates; the connection and the Filled rule keep working", async () => {
    const hiring = await appNamed("Hiring");
    const world = new Map((await apps()).map((a) => [a.id, a.file] as const));
    expect(usesOf(world, { capabilityId: hiring.id, sheetId: "candidates", step: "hired" }).map((u) => [u.kind, u.ruleId])).toEqual([
      ["connection", "start_onboarding"],
      ["rule", "fill_opening"],
    ]);
    const six: Change[] = [{ kind: "rename", sheet: "candidates", step: "hired", name: "Offer accepted" }];
    const p = await previewCustomize(sql, as("wade"), hiring.id, six, ["Candidates: the Hired step becomes Offer accepted"]);
    expect(p.problems).toEqual([]);
    expect(impactText(p.impact!)).toBe("The 5 candidates already Hired stay as they are and become Offer accepted.");
    expect((await textOf(hiring.id, p.after)).find((s) => s.heading === "Candidates sheet")!.lines[2]).toBe("Steps: Applied → Screen → Interview → Offer → Offer accepted or Rejected.");
    await applyCustomize(sql, as("wade"), hiring.id, six, { basedOn: hiring.version });
    expect((await appById(hiring.id)).version).toBe(hiring.version + 1);

    // Sam Okafor reaches Offer accepted: his plan starts in Onboarding and the opening is Filled, as before.
    const candidates = `${S}.${q(tableName(hiring.key, "candidates"))}`;
    const [sam] = await sql.unsafe<{ __id: string; opening: string }[]>(`select __id, opening from ${candidates} where name = 'Sam Okafor'`);
    await write(sql, as("priya"), [{ kind: "move", app: hiring.id, sheet: "candidates", row: sam!.__id, step: "hired" }]);
    const onboarding = await appNamed("Onboarding");
    const plans = await sql.unsafe<{ name: string }[]>(`select name from ${S}.${q(tableName(onboarding.key, "plans"))}`);
    expect(plans.map((r) => r.name)).toContain("Sam Okafor");
    const [opening] = await sql.unsafe<{ status: string }[]>(`select status from ${S}.${q(tableName(hiring.key, "openings"))} where __id = $1`, [sam!.opening]);
    expect(opening!.status).toBe("filled");
  });
});

describe("prompt 3's answer, by name, compiled against the workspace", () => {
  const base = { sheet: null, new_sheet: null, column: null, step: null, after: null, rename: null, movers: null, role: null, person: null, rule: null, view: null, labels: null, hint: null, sort: null, check: null, form: null, show_when: null, access: null, link: null };
  const worldNow = async () => new Map((await apps()).map((a) => [a.id, a.file] as const));
  const emails = () => new Map([...ids].map(([n, id]) => [`${n}@fernwood.dev`, id]));

  it("6h: removing Hired with its candidates becomes a rename, and the rules that name Hired are reworded", async () => {
    const hiring = await appNamed("Hiring");
    const w = { capId: hiring.id, files: await worldNow(), people: emails() };
    const compiled = compileCustomize(
      [{ ...base, kind: "rename", sheet: "Candidates", rename: { what: "step", from: "Offer accepted", to: "Offer accepted", instead_of_removal: true }, explain: "x", part: "x" }],
      w,
    );
    // Hiring is renamed already (the test above), where the step is called Offer accepted.
    expect(compiled.problems).toEqual([]);
    expect(compiled.renames[0]!.uses.map((u) => u.ruleId)).toEqual(["start_onboarding", "fill_opening"]);
  });

  it("6c: a step after Signed with its condition in dollars, Lena by email, and the reminder as a sentence that replaces the 60-day rule", async () => {
    const contracts = await appNamed("Customer contracts");
    const w = { capId: contracts.id, files: await worldNow(), people: emails() };
    const compiled = compileCustomize(
      [
        {
          ...base,
          kind: "add_step",
          sheet: "Contracts",
          after: "Active",
          step: { name: "Review", start: false, end: null, button: null, only_when: '{"op":"gt","args":[{"col":"Value a year"},50000]}', move_out: "anyone", move_in: "anyone" },
          explain: "A Review step after Active, for contracts over $50,000",
          part: "Steps: Review after Active",
        },
        { ...base, kind: "add_person_to_role", role: "Contract managers", person: "nina@fernwood.dev", explain: "Nina sees every contract", part: "Nina can see every contract" },
        { ...base, kind: "rule", rule: { sentence: "100 days before a contract’s notice date, move it to Renewal due and remind its owner.", replaces: "90 days before a contract’s notice date, move it to Renewal due and remind its owner." }, explain: "x", part: "x" },
      ],
      w,
    );
    expect(compiled.problems).toEqual([]);
    expect(compiled.changes[0]).toMatchObject({ kind: "add_step", sheet: "contracts", after: "active", step: { id: "review", onlyWhen: { op: "gt", args: [{ col: "value" }, 5_000_000] } } });
    expect(compiled.changes[1]).toEqual({ kind: "add_person_to_role", role: "managers", person: ids.get("nina") });
    expect(compiled.rules).toEqual([{ sentence: "100 days before a contract’s notice date, move it to Renewal due and remind its owner.", replaces: "remind_owner" }]);
    expect(compiled.words.map((x) => x.where)).toEqual(["Steps", "Who can see and do what", "What happens by itself"]);
  });

  it("names that don't exist come back as problems in plain words, for the one retry", async () => {
    const contracts = await appNamed("Customer contracts");
    const w = { capId: contracts.id, files: await worldNow(), people: emails() };
    const compiled = compileCustomize(
      [
        { ...base, kind: "add_step", sheet: "Contracts", after: "Approved", step: { name: "Review", start: false, end: null, button: null, only_when: null, move_out: "anyone", move_in: "anyone" }, explain: "x", part: "x" },
        { ...base, kind: "add_person_to_role", role: "Contract managers", person: "zed@fernwood.dev", explain: "x", part: "x" },
      ],
      w,
    );
    expect(compiled.problems).toEqual(["Customer contracts › Contracts: there is no step “Approved” to add it after.", "zed@fernwood.dev isn't in People."]);
  });
});

// C1: a Companies sheet added to Sales leads, where Lead owners see only their own leads. Seen through the kernel's
// reads, as the Data tab reads it: each lead owner their own companies, the sales managers every one.
describe("C1: a sheet added under a role that sees its own rows", () => {
  const chat = crypto.randomUUID();
  const cap = "sales-leads-c1";
  const names = async (who: string) => (await asPerson(sql, C, ids.get(who)!, NOW, (call) => listRows(call, cap, "companies"))).map((r) => String(r.data.name)).sort();
  const leadsOf = async (who: string) => (await asPerson(sql, C, ids.get(who)!, NOW, (call) => listRows(call, cap, "leads"))).map((r) => r.data.company);
  const version = async () => (await appById(cap)).version;

  beforeAll(async () => {
    await installApp(sql, C, { key: "sales-leads-c1", id: cap, file: salesLeadsFile([ids.get("wade")!, ids.get("dev")!]) });
    for (const [who, company] of [["rita", "Northwind"], ["leo", "Kova"]] as const) await write(sql, as("wade"), [{ kind: "add", app: cap, sheet: "leads", values: { company, owner: ids.get(who) } }]);
  });

  it("applies with Companies seen by its Owner, and says so in the preview", async () => {
    const owner = { id: "owner", name: "Owner", type: "person" as const, default: { kind: "creator" as const } };
    const add: Change = { kind: "add_sheet", sheet: { id: "companies", name: "Companies", kind: "list", row: { one: "company", many: "companies" }, titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }, owner] } };
    const p = await previewCustomize(sql, as("wade"), cap, [add], ["A Companies sheet"]);
    expect(p.problems).toEqual([]);
    expect(impactText(p.impact!)).toBe("Lead owners see their own companies, by Owner.");
    await applyCustomize(sql, as("wade"), cap, [add], { basedOn: await version(), words: ["A Companies sheet"], chat });

    await write(sql, as("rita"), [{ kind: "add", app: cap, sheet: "companies", values: { name: "Northwind Ltd" } }]);
    await write(sql, as("leo"), [{ kind: "add", app: cap, sheet: "companies", values: { name: "Kova AB" } }]);
    expect(await names("rita")).toEqual(["Northwind Ltd"]);
    expect(await names("leo")).toEqual(["Kova AB"]);
    expect(await names("dev")).toEqual(["Kova AB", "Northwind Ltd"]);
    expect(await names("maya").catch(() => [])).toEqual([]);
  });

  it("then every lead owner sees every company, through a role beside theirs; then none", async () => {
    await applyCustomize(sql, as("wade"), cap, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "all" }], { basedOn: await version(), words: ["Lead owners see every company"], chat });
    expect(await names("rita")).toEqual(["Kova AB", "Northwind Ltd"]);
    // Their own leads stay their own.
    expect(await leadsOf("rita")).toEqual(["Northwind"]);

    // Then none: the role beside theirs is switched off, and lead owners see no companies, still their own leads.
    await applyCustomize(sql, as("wade"), cap, [{ kind: "set_sheet_access", role: "lead_owners", sheet: "companies", sees: "none" }], { basedOn: await version(), words: ["Lead owners don't see companies"], chat });
    expect(await names("rita").catch(() => [])).toEqual([]);
    expect(await names("dev")).toEqual(["Kova AB", "Northwind Ltd"]);
    expect(await leadsOf("rita")).toEqual(["Northwind"]);
  });
});
