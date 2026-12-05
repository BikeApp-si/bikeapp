import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { workspaces } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { listAudit } from "../audit";
import { customizeProblems, type Edits } from "../customize/apply";
import { createRow, moveStep } from "../rows";
import type { Action, CapabilityFile } from "../schema/file";
import { validateFile } from "../schema/validate";
import { compileRule } from "../plans/compile";
import { setBooksRole } from "./access";
import { startBooks } from "./accounts";
import { getDocument, listDocuments, postDocument } from "./documents";
import { booksForAi, booksProblems, draftsToPost } from "./drafts";
import { listParties } from "./parties";
import { changeBookSettings } from "./setup";

// Apps post to the books (0.7, A6): a rule raises a draft invoice from an app's row, once per row; it waits on those who
// may post, and a person posts it. The rule is checked against the chart of accounts when it's saved.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let cap: string;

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
  k = await kernelWorkspace();
  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => changeBookSettings(tx, c, { state: "29" }));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.priya, "accountant"));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.rita, "viewer"));
  cap = await k.create(file());
});

const milestone = (what: string, customer: string, amount: number) => k.as("maya", (tx, c) => createRow(tx, c, cap, "milestones", { values: { what, customer, amount } }));
const now = new Date("2026-06-10T06:00:00Z");

describe("a rule that drafts in the books", () => {
  it("raises a draft invoice when the row reaches its step, once, with a new customer added", async () => {
    const row = await milestone("Phase 1 design", "Kaveri Foods", 40000_00);
    await k.as("maya", (tx, c) => moveStep(tx, c, row.id, "done"), now);
    const [d] = await k.as("ada", (tx, c) => listDocuments(tx, c, ["invoice"]));
    expect(d).toMatchObject({ status: "draft", partyName: "Kaveri Foods", number: null, taxable: 40000_00, cgst: 3600_00, sgst: 3600_00, total: 47200_00 });
    const doc = await k.as("ada", (tx, c) => getDocument(tx, c, d!.id));
    expect(doc.document.memo).toBe("Projects · Phase 1 design");
    expect(doc.lines).toMatchObject([{ description: "Phase 1 design", hsn: "998311", rate: 40000_00, gstRate: 1800 }]);
    expect((await k.as("ada", (tx, c) => listParties(tx, c, "customer"))).map((p) => p.name)).toEqual(["Kaveri Foods"]);
    // Moving it back and on again raises nothing more.
    await k.as("ada", (tx, c) => moveStep(tx, c, row.id, "planned"), now);
    await k.as("ada", (tx, c) => moveStep(tx, c, row.id, "done"), now);
    expect(await k.as("ada", (tx, c) => listDocuments(tx, c, ["invoice"]))).toHaveLength(1);
    const audit = (await k.as("ada", (tx, c) => listAudit(tx, c, {}))).entries;
    expect(audit.some((e) => e.event === "document.drafted")).toBe(true);
    expect(audit.filter((e) => e.event === "rule.ran").map((e) => e.details.did)).toEqual(["an invoice for it is already in Accounts", "drafted an invoice to Kaveri Foods in Accounts"]);
  });

  it("waits on admins and accountants, never on a viewer or anyone else; a person posts it", async () => {
    const waiting = await k.as("priya", (tx, c) => draftsToPost(tx, c));
    expect(waiting).toMatchObject([{ kind: "invoice", party: "Kaveri Foods", total: 47200_00, capability: "Projects" }]);
    expect(await k.as("ada", (tx, c) => draftsToPost(tx, c))).toHaveLength(1);
    expect(await k.as("rita", (tx, c) => draftsToPost(tx, c))).toEqual([]);
    expect(await k.as("maya", (tx, c) => draftsToPost(tx, c))).toEqual([]);
    const posted = await k.as("priya", (tx, c) => postDocument(tx, c, waiting[0]!.id));
    expect(posted.number).toBe("INV/26-27/0001");
    expect(await k.as("priya", (tx, c) => draftsToPost(tx, c))).toEqual([]);
  });

  it("uses a customer already in the books, and skips with a reason when there's nothing to draft", async () => {
    const again = await milestone("Phase 2 build", "kaveri foods", 10000_00);
    await k.as("maya", (tx, c) => moveStep(tx, c, again.id, "done"), now);
    expect((await k.as("ada", (tx, c) => listParties(tx, c, "customer"))).map((p) => p.name)).toEqual(["Kaveri Foods"]);
    expect(await k.as("ada", (tx, c) => draftsToPost(tx, c))).toMatchObject([{ party: "Kaveri Foods", total: 11800_00 }]);
    const nothing = await milestone("Free review", "Kaveri Foods", 0);
    await k.as("maya", (tx, c) => moveStep(tx, c, nothing.id, "done"), now);
    const ran = (await k.as("ada", (tx, c) => listAudit(tx, c, {}))).entries.filter((e) => e.event === "rule.ran").map((e) => e.details.did);
    expect(ran).toContain("skipped an invoice: its amount is empty or not above zero");
  });
});

describe("the kernel's check of the rule", () => {
  it("is against the chart of accounts and today's GST rates", async () => {
    const check = (a: Action) => k.as("ada", (tx) => booksProblems(tx, [file(a)], "2026-06-10"));
    expect(await check(draft())).toEqual([]);
    expect(await check(draft({ lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "9999", gstRate: 1800 }] }))).toEqual(["“When a milestone is done, raise a draft invoice for it.”: the chart of accounts has no account 9999."]);
    expect((await check(draft({ document: "bill" })))[0]).toMatch(/isn't an expense or asset account, so a bill can't post to it/);
    expect((await check(draft({ lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "4100", gstRate: 1200 }] })))[0]).toMatch(/GST is one of .* today/);
  });

  it("refuses in Customize a rule new or changed there, and leaves one already saved alone", async () => {
    const saved = file();
    const bad = file(draft({ lines: [{ description: { col: "what" }, amount: { col: "amount" }, account: "9999", gstRate: 1800 }] }));
    const edits = (before: CapabilityFile, after: CapabilityFile): Edits => new Map([[cap, { before, after, changes: [] }]]);
    expect((await k.as("ada", (tx) => customizeProblems(tx, edits(saved, bad)))).some((p) => p.includes("no account 9999"))).toBe(true);
    expect((await k.as("ada", (tx) => customizeProblems(tx, edits(bad, bad)))).some((p) => p.includes("9999"))).toBe(false);
  });

  it("needs the expressions to read the row's own columns", () => {
    const r = validateFile(file(draft({ party: { col: "nope" } })));
    expect(r.ok).toBe(false);
  });

  it("gives the logic writer the accounts it may post to, in code order, and today's rates", async () => {
    const b = await k.as("ada", (tx) => booksForAi(tx, "2026-06-10"));
    expect(b!.gstRates).toEqual([0, 0.1, 0.25, 3, 5, 18, 40]);
    expect(b!.accounts.map((a) => a.code)).toEqual([...b!.accounts.map((a) => a.code)].sort());
    expect(b!.accounts.every((a) => ["income", "expense", "asset"].includes(a.kind))).toBe(true);
  });
});

describe("the logic writer's draft, by name", () => {
  it("becomes the kernel's action: columns by id, money in paise, GST in hundredths of a per cent", () => {
    const world = { newId: "x", newName: "x", files: new Map([[cap, file()]]), people: new Map<string, string>() };
    const p: string[] = [];
    const none = { step: null, target: null, via: null, map: [], people: [], columns: [], message: null, person: null, column: null, manager_of: null, until: null, label: null, decision: null, question: null, answer_column: null };
    const out = compileRule(
      {
        capability: "Projects",
        text: "When a milestone is done, raise a draft invoice for it.",
        when: "A milestone reaches Done",
        then: "A draft invoice is raised",
        sheet: "Milestones",
        trigger: { kind: "enters_step", step: "Done", field: null, date: null, offset_days: null },
        condition: null,
        actions: [
          { ...none, kind: "draft_in_books", books: { document: "invoice", party: '{"col":"Customer"}', date: null, reference: null, lines: [{ description: '{"col":"Milestone"}', amount: '{"col":"Amount"}', account: "4100", hsn: "998311", gst: 18 }, { description: "Travel", amount: "1500", account: "4100", hsn: null, gst: 5 }] } },
        ],
      },
      world,
      new Set(),
      p,
    );
    expect(p).toEqual([]);
    expect(out!.rule.actions[0]).toEqual({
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
