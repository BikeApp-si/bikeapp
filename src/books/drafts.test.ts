import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Action, CapabilityFile } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";
import { connect } from "../db.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { customizeProblems, type Edits } from "../kernel/customize/apply.ts";
import { eventsOf } from "../kernel/events.ts";
import { write, type Ctx } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, setBooksRole, type Tx, type Who } from "./access.ts";
import { startBooks } from "./accounts.ts";
import { getDocument, listDocuments, postDocument } from "./documents.ts";
import { booksAction, booksForAi, booksProblems, draftsToPost } from "./drafts.ts";
import { listParties } from "./parties.ts";
import { changeBookSettings } from "./setup.ts";

// Apps post to the books (Bike 1's server/kernel/books/drafts.test.ts, 0.7 A6): a rule raises a draft invoice from an
// app's row, once per row; it waits on those who may post, and a person posts it. The rule is checked against the
// chart of accounts when it's saved. Bike 1's "rule.ran" entries are the change sets' rule runs here.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-drafts";
const S = q(schemaFor(C));
const ID = {
  ada: "00000000-0000-4000-8000-000000000e01",
  priya: "00000000-0000-4000-8000-000000000e02",
  maya: "00000000-0000-4000-8000-000000000e03",
  rita: "00000000-0000-4000-8000-000000000e05",
};
const now = new Date("2026-06-10T06:00:00Z");
const who = (n: keyof typeof ID): Who => ({ company: C, person: ID[n], now });
const as = <T,>(n: keyof typeof ID, fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, who(n), fn);
const ctx = (n: keyof typeof ID): Ctx => ({ company: C, person: ID[n], way: "screen", today: "2026-06-10", now });
const APP = "projects";

const draft = (over: Partial<Extract<Action, { kind: "draft_in_books" }>> = {}): Action => ({
  kind: "draft_in_books",
  document: "invoice",
  party: { col: "customer" },
  lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "4100", hsn: "998311", gstRate: 1800 }],
  ...over,
});

const file = (action: Action = draft()): CapabilityFile => ({
  name: "Projects",
  icon: "briefcase",
  sheets: [
    {
      id: "milestones",
      name: "Milestones",
      kind: "list",
      titleColumn: "what",
      row: { one: "milestone", many: "milestones" },
      columns: [
        { id: "what", name: "Milestone", type: "text", required: true },
        { id: "customer", name: "Customer", type: "text", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "planned", name: "Planned", start: true },
        { id: "done", name: "Done", end: "final" },
      ],
    },
  ],
  roles: [{ id: "team", name: "Team", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
  rules: [{ id: "bill_it", text: "When a milestone is done, raise a draft invoice for it.", reading: { when: "A milestone reaches Done", then: "A draft invoice is raised for Accounts to check and post" }, trigger: { kind: "enters_step", sheet: "milestones", step: "done" }, actions: [action], enabled: true }],
  later: [],
});

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@drafts.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@drafts.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@drafts.example" },
    { id: ID.rita, name: "Rita Gomez", email: "rita@drafts.example" },
  ]);
  await sql.unsafe(`update ${S}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian', country = 'IN'`);
  await as("ada", (tx, w) => startBooks(tx, w, "india"));
  await as("ada", (tx, w) => changeBookSettings(tx, w, { region: "29" }));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.priya, "accountant"));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.rita, "viewer"));
  await installApp(sql, C, { key: APP, id: APP, file: file() });
});

const milestone = async (what: string, customer: string, amount: number) => ({ id: (await write(sql, ctx("maya"), [{ kind: "add", app: APP, sheet: "milestones", values: { what, customer, amount } }])).rows[0]! });
const moveStep = (n: keyof typeof ID, row: string, step: string) => write(sql, ctx(n), [{ kind: "move", app: APP, sheet: "milestones", row, step }]);
// The rules' runs, newest first, as Bike 1's Audit log lists its rule.ran entries.
const ran = async () => (await sql.unsafe<{ did: string }[]>(`select r.did from ${S}.rule_runs r join ${S}.change_sets c on c.id = r.change_set order by c.seq desc, r.n desc`)).map((r) => r.did);

describe("a rule that drafts in the books", () => {
  it("raises a draft invoice when the row reaches its step, once, with a new customer added", async () => {
    const row = await milestone("Phase 1 design", "Kaveri Foods", 40000_00);
    await moveStep("maya", row.id, "done");
    const [d] = await as("ada", (tx, w) => listDocuments(tx, w, ["invoice"]));
    expect(d).toMatchObject({ status: "draft", partyName: "Kaveri Foods", number: null, taxable: 40000_00, parts: { CGST: 3600_00, SGST: 3600_00 }, total: 47200_00 });
    const doc = await as("ada", (tx, w) => getDocument(tx, w, d!.id));
    expect(doc.document.memo).toBe("Projects · Phase 1 design");
    expect(doc.lines).toMatchObject([{ description: "Phase 1 design", itemCode: "998311", price: 40000_00, taxRate: 1800 }]);
    expect((await as("ada", (tx, w) => listParties(tx, w, "customer"))).map((p) => p.name)).toEqual(["Kaveri Foods"]);
    // Moving it back and on again raises nothing more.
    await moveStep("ada", row.id, "planned");
    await moveStep("ada", row.id, "done");
    expect(await as("ada", (tx, w) => listDocuments(tx, w, ["invoice"]))).toHaveLength(1);
    expect((await eventsOf(sql, C, { event: ["document.drafted"] })).length).toBe(1);
    expect(await ran()).toEqual(["an invoice for it is already in Accounts", "drafted an invoice to Kaveri Foods in Accounts"]);
  });

  it("waits on admins and accountants, never on a viewer or anyone else; a person posts it", async () => {
    const waiting = await as("priya", (tx, w) => draftsToPost(tx, w));
    expect(waiting).toMatchObject([{ kind: "invoice", party: "Kaveri Foods", total: 47200_00, appName: "Projects" }]);
    expect(await as("ada", (tx, w) => draftsToPost(tx, w))).toHaveLength(1);
    expect(await as("rita", (tx, w) => draftsToPost(tx, w))).toEqual([]);
    expect(await as("maya", (tx, w) => draftsToPost(tx, w))).toEqual([]);
    const posted = await as("priya", (tx, w) => postDocument(tx, w, waiting[0]!.id));
    expect(posted.number).toBe("INV/26-27/0001");
    expect(await as("priya", (tx, w) => draftsToPost(tx, w))).toEqual([]);
  });

  it("uses a customer already in the books, and skips with a reason when there's nothing to draft", async () => {
    const again = await milestone("Phase 2 build", "kaveri foods", 10000_00);
    await moveStep("maya", again.id, "done");
    expect((await as("ada", (tx, w) => listParties(tx, w, "customer"))).map((p) => p.name)).toEqual(["Kaveri Foods"]);
    expect(await as("ada", (tx, w) => draftsToPost(tx, w))).toMatchObject([{ party: "Kaveri Foods", total: 11800_00 }]);
    const nothing = await milestone("Free review", "Kaveri Foods", 0);
    await moveStep("maya", nothing.id, "done");
    expect(await ran()).toContain("skipped an invoice: its amount is empty or not above zero");
  });
});

describe("the kernel's check of the rule", () => {
  it("is against the chart of accounts and today's GST rates", async () => {
    const check = (a: Action) => sql.begin((tx) => booksProblems(tx, C, [file(a)], "2026-06-10"));
    expect(await check(draft())).toEqual([]);
    expect(await check(draft({ lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "9999", gstRate: 1800 }] }))).toEqual(["“When a milestone is done, raise a draft invoice for it.”: the chart of accounts has no account 9999."]);
    expect((await check(draft({ document: "bill" })))[0]).toMatch(/isn't an expense or asset account, so a bill can't post to it/);
    expect((await check(draft({ lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "4100", gstRate: 1200 }] })))[0]).toMatch(/GST is one of .* today/);
  });

  it("refuses in Customize a rule new or changed there, and leaves one already saved alone", async () => {
    const saved = file();
    const bad = file(draft({ lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "9999", gstRate: 1800 }] }));
    const edits = (before: CapabilityFile, after: CapabilityFile): Edits => new Map([[APP, { before, after, changes: [] }]]);
    expect((await sql.begin((tx) => customizeProblems(tx, C, edits(saved, bad), "2026-06-10"))).some((p) => p.includes("no account 9999"))).toBe(true);
    expect((await sql.begin((tx) => customizeProblems(tx, C, edits(bad, bad), "2026-06-10"))).some((p) => p.includes("9999"))).toBe(false);
  });

  it("needs the expressions to read the row's own columns", () => {
    const r = validateFile(file(draft({ party: { col: "nope" } })));
    expect(r.ok).toBe(false);
  });

  it("gives the logic writer the accounts it may post to, in code order, and today's rates", async () => {
    const b = await sql.begin((tx) => booksForAi(tx, C, "2026-06-10"));
    expect(b!.taxRates).toEqual([0, 0.1, 0.25, 3, 5, 18, 40]);
    expect(b!.accounts.map((a) => a.code)).toEqual([...b!.accounts.map((a) => a.code)].sort());
    expect(b!.accounts.every((a) => ["income", "expense", "asset"].includes(a.kind))).toBe(true);
  });
});

describe("the logic writer's draft, by name", () => {
  it("becomes the kernel's action: columns by id, money in paise, GST in hundredths of a per cent", () => {
    const f = file();
    const p: string[] = [];
    const out = booksAction(
      { document: "invoice", party: '{"col":"Customer"}', date: null, reference: null, lines: [{ description: '{"col":"Milestone"}', amount: '{"col":"Amount"}', account: "4100", hsn: "998311", gst: 18 }, { description: "Travel", amount: "1500", account: "4100", hsn: null, gst: 5 }] },
      new Map([[APP, f]]),
      APP,
      f.sheets[0]!,
      "When a milestone is done",
      p,
    );
    expect(p).toEqual([]);
    expect(out).toEqual({
      kind: "draft_in_books",
      document: "invoice",
      party: { col: "customer" },
      lines: [
        { description: { col: "what" }, amount: { col: "amount" }, account: "4100", hsn: "998311", gstRate: 1800 },
        { description: "Travel", amount: 1500_00, account: "4100", gstRate: 500 },
      ],
    });
  });
});
