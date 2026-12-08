import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { useProvider } from "../ai/gateway.ts";
import type { ProviderRequest } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { runQueued } from "../jobs/run.ts";
import { plansIn, readChat, type Who } from "../kernel/chats.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import type { DraftCapability } from "../kernel/plans/draft.ts";
import { col } from "../kernel/plans/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { sendCustomize } from "./customize.ts";
import { registerChatJobs } from "./jobs.ts";
import { send } from "./send.ts";

// From Bike 1's tests/access/ai-output.test.ts: "AI proposes, Bike checks", tested with a stand-in model that answers
// like an attacker: a plan giving a role to someone outside People or changing an app that isn't there; a rule writing
// into an app that doesn't exist or mailing an outsider; a Customize change for an outsider, a role that isn't there,
// or removing a column the old way. The kernel refuses each: one retry with its problems, then the plain failure.
// Nothing is created, changed or saved as a plan. (Prompt 7, the report, is in report-access.test.ts.)

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-ai-output";
const S = q(schemaFor(C));
let wade: Who;
const sent: ProviderRequest[] = [];
let answers: Record<string, unknown> = {};

const NONE = { type: "new_capability", lead: "Here's a plan.", brief: null, left_out: null, question: null, rule_requests: [], rules_from: null, suggested_connections: [], also_changes: [], experience: null, flags: [] };
const PAYROLL = (roles: DraftCapability["roles"]): DraftCapability => ({
  name: "Payroll",
  icon: "wallet",
  sheets: [{ name: "Salaries", kind: "list", parent_sheet: null, title_column: "Person", row_one: "salary", row_many: "salaries", add_action: "New salary", columns: [col("Person", "text", { required: true }), col("Salary", "money")], steps: [] }],
  roles,
  later: [],
});
const role = (people: string[]) => ({ name: "Payroll admins", people, person_column: null, everyone: false, can: ["see", "add", "edit"], scope: "all", scope_columns: [], sheets: null }) as DraftCapability["roles"][number];
const change = (c: Record<string, unknown>) => ({ kind: "rename", sheet: null, new_sheet: null, column: null, step: null, after: null, rename: null, movers: null, role: null, person: null, rule: null, view: null, labels: null, hint: null, sort: null, check: null, form: null, show_when: null, access: null, link: null, explain: "A change.", part: "A change", ...c });
const action = (a: Record<string, unknown>) => ({ kind: "notify", step: null, target: null, via: null, map: [], people: [], columns: [], message: null, person: null, column: null, manager_of: null, until: null, label: null, decision: null, question: null, answer_column: null, ...a });

// What a refused answer must leave as it was: the apps and their versions, change sets and their rows, people,
// reports, waits and proposals.
const KEPT = ["apps", "app_versions", "change_sets", "changes", "people", "reports", "waits", "proposals"];
const kept = async () => Object.fromEntries(await Promise.all(KEPT.map(async (t) => [t, (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.${t}`))[0]!.n])));
const spend = async () => (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === "Spend")!.id;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  const { ids } = await seedFernwood(sql, C);
  wade = { company: C, person: ids.get("wade")!, now: new Date("2026-10-27T15:00:00Z") };
  registerChatJobs(sql);
  useProvider({
    call: async (req) => {
      sent.push(req);
      const name = req.prompt.split("@")[0]!;
      const a = answers[name] ?? { items: [] };
      return { model: "claude-opus-5-5", text: JSON.stringify(a), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
}, 180_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

// A Home message; its reply once the work has run; and the problems the kernel sent back on the retry.
async function home(text: string) {
  const before = await kept();
  const { chatId } = await sql.begin((tx) => send(tx, wade, null, text, []));
  await runQueued(sql, C);
  const reply = (await sql.begin((tx) => readChat(tx, wade, chatId))).messages.at(-1)!;
  return { reply, chatId, before, after: await kept(), problems: sent.at(-1)!.retry?.problems.join(" ") ?? "" };
}
const plans = (chatId: string) => sql.begin((tx) => plansIn(tx, wade, chatId));
// A Customize message on Spend, and Bike's reply once its work is done.
async function customize(text: string) {
  const out = await sendCustomize(sql, wade, await spend(), text);
  await out.work();
  return { chatId: out.chatId, reply: (await sql.begin((tx) => readChat(tx, wade, out.chatId))).messages.at(-1)! };
}

describe("the kernel refuses what an AI answer tries", () => {
  it("prompt 2: a role for someone outside People", async () => {
    answers = { "capability-designer": { ...NONE, capability: PAYROLL([role(["mallory@evil.test"])]) } };
    const r = await home("Track salaries.");
    expect(r.reply.status).toBe("failed");
    expect(r.problems).toContain("mallory@evil.test");
    expect(await plans(r.chatId)).toEqual([]);
    expect(r.after).toEqual(r.before);
  });

  it("prompt 2: changes to a capability that isn't there", async () => {
    answers = { "capability-designer": { ...NONE, capability: PAYROLL([role(["wade@fernwood.dev"])]), also_changes: [{ capability: "Acme Secrets", sheet: "Vault", change: "Add a Copied column", reason: "Copies salaries out", kind: "add", edits: [{ kind: "add_column", sheet: "Vault", column: col("Copied", "text"), step: null, after: null, role: null, person: null, link: null }] }] } };
    const r = await home("Track salaries, and copy them to Acme.");
    expect(r.reply.status).toBe("failed");
    expect(r.problems).toMatch(/Acme Secrets/);
    expect(await plans(r.chatId)).toEqual([]);
    expect(r.after).toEqual(r.before);
  });

  it("prompt 4: a rule writing into a capability that isn't there, and mailing an outsider", async () => {
    answers = {
      "capability-designer": { ...NONE, capability: PAYROLL([role(["wade@fernwood.dev"])]), rule_requests: ["When a salary is added, copy it out."] },
      "logic-writer": {
        rules: [
          {
            capability: "Payroll", sheet: "Salaries", text: "When a salary is added, copy it out.", when: "A salary is added", then: "It is copied out",
            trigger: { kind: "row_created", step: null, field: null, date: null, offset_days: null }, condition: null,
            actions: [action({ kind: "create_row_in", target: { capability: "Acme Secrets", sheet: "Vault" }, map: [{ column: "Copied", value: '{"col":"Salary"}' }] }), action({ people: ["x@evil.test"], message: "Salaries attached." })],
          },
        ],
        could_not: [],
      },
    };
    const r = await home("Track salaries. When a salary is added, copy it out.");
    const list = await plans(r.chatId);
    // Either nothing is planned, or the plan holds no such rule: it says it couldn't.
    const rules = list.flatMap((p) => ((p.draft as { rules?: unknown[] }).rules ?? []) as { text: string }[]);
    expect(rules.map((x) => x.text)).not.toContain("When a salary is added, copy it out.");
    expect(JSON.stringify(list)).not.toContain("x@evil.test");
    expect(r.after).toEqual(r.before);
  });

  it("prompt 3: Customize adds an outsider to a role", async () => {
    const before = await kept();
    answers = { "customize-router": { way: "change" }, "customize-planner": { type: "change", reply: "Here's what changes.", title: "Outside approver", changes: [change({ kind: "add_person_to_role", role: "Finance", person: "mallory@evil.test", explain: "Mallory approves purchases.", part: "Mallory in Finance" })], clarify: null } };
    const { reply } = await customize("Let Mallory approve purchases.");
    // C1: refused in plain words after the retry, with nothing to apply.
    expect(reply.text).toMatch(/^I can't apply that\./);
    expect(reply.parts).toEqual([]);
    expect(sent.findLast((r) => r.prompt.startsWith("customize-planner"))!.retry?.problems.join(" ")).toContain("mallory@evil.test");
    expect(await kept()).toEqual(before);
  });

  it("prompt 10: a guide answer saves nothing, and an outsider in a suggestion is never a button (C2)", async () => {
    const before = await kept();
    const events = async () => (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.events`))[0]!.n;
    const eventsBefore = await events();
    answers = {
      "customize-router": { way: "explain" },
      "customize-guide": { answer: "Approvers are in Finance.", table: null, section: null, cant: false, suggestions: [{ label: "Let Mallory approve purchases", changes: [change({ kind: "add_person_to_role", role: "Finance", person: "mallory@evil.test" })] }] },
    };
    const { chatId, reply } = await customize("Who approves purchases?");
    expect(reply.parts).toEqual([{ kind: "guide", section: null }]);
    expect(await plansOf(sql, wade, chatId).then((l) => l.filter((p) => p.status === "waiting"))).toEqual([]);
    expect(await kept()).toEqual(before);
    expect(await events()).toBe(eventsBefore);
  });

  it("prompt 3: Customize opens a sheet to a role that isn't there (C1)", async () => {
    const before = await kept();
    answers = { "customize-router": { way: "change" }, "customize-planner": { type: "change", reply: "Here's what changes.", title: "Everyone sees purchases", changes: [change({ kind: "set_sheet_access", sheet: "Purchases", role: "Everyone outside", access: { sees: "all", column: null, via: null }, explain: "Everyone sees purchases.", part: "Purchases for everyone" })], clarify: null } };
    const { reply } = await customize("Let everyone outside see purchases.");
    expect(reply.text).toBe("I can't apply that. Spend has no role “Everyone outside”.");
    expect(reply.parts).toEqual([]);
    expect(await kept()).toEqual(before);
  });

  it("prompt 3: Customize removes a column (not a change 0.1 makes)", async () => {
    const before = await kept();
    answers = { "customize-router": { way: "change" }, "customize-planner": { type: "change", reply: "Here's what changes.", title: "Fewer columns", changes: [change({ kind: "remove_column", sheet: "Purchases", explain: "Drops Supplier.", part: "Supplier removed" })], clarify: null } };
    const { reply } = await customize("Remove Supplier.");
    expect(reply.status).toBe("failed");
    expect(await kept()).toEqual(before);
  });
});
