import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Rule } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { importRows, write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/rules.test.ts: rules run in the write that sets them off, in file order, as
// the rule (past the person's own role), at most 3 levels deep. Their runs are kept with the change set (Bike 1's
// rule.ran entries); a row started in another app is in the same change set.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-rules";
const S = schemaFor(COMPANY);
const ID = { ada: "00000000-0000-4000-8000-0000000000b1", priya: "00000000-0000-4000-8000-0000000000b2", maya: "00000000-0000-4000-8000-0000000000b3" };
const as = (who: keyof typeof ID): Ctx => ({ company: COMPANY, person: ID[who], way: "screen", today: "2026-10-27" });

const rule = (id: string, r: Omit<Rule, "id" | "text" | "reading" | "enabled">): Rule => ({ id, text: id, reading: { when: "w", then: "t" }, enabled: true, ...r });

const onboardingFile: CapabilityFile = {
  name: "Onboarding",
  icon: "user-check",
  sheets: [{ id: "plans", name: "Plans", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text", required: true }, { id: "manager", name: "Manager", type: "person" }] }],
  roles: [],
  rules: [],
  later: [],
};

const RULES: Rule[] = [
  rule("screen_new", { trigger: { kind: "row_created", sheet: "candidates" }, actions: [{ kind: "move_to_step", step: "screen" }] }),
  rule("ask_manager", { trigger: { kind: "enters_step", sheet: "candidates", step: "screen" }, actions: [{ kind: "ask_person", managerOf: "referrer", step: "screen", label: "Screen them" }] }),
  rule("onboard", { trigger: { kind: "enters_step", sheet: "candidates", step: "hired" }, actions: [{ kind: "create_row_in", target: { capability: "onboarding", sheet: "plans" }, map: { name: { col: "name" }, manager: { col: "referrer" } } }] }),
  rule("scored", { trigger: { kind: "field_changed", sheet: "candidates", field: "score" }, condition: { op: "gte", args: [{ col: "score" }, 3] }, actions: [{ kind: "notify", columns: ["referrer"], message: "Good score." }] }),
  rule("big_offer", {
    trigger: { kind: "enters_step", sheet: "candidates", step: "offer" },
    condition: { op: "gt", args: [{ col: "offer" }, 15_000_000] },
    actions: [{ kind: "ask_person", person: ID.ada, label: "Approve the offer", decision: { column: "approval", approve: "approved", decline: "declined" } }, { kind: "ai_step", question: "Is the offer fair?" }],
  }),
];

const hiringFile: CapabilityFile = {
  name: "Hiring",
  icon: "briefcase",
  sheets: [
    {
      id: "candidates",
      name: "Candidates",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "referrer", name: "Referred by", type: "person", default: { kind: "creator" } },
        { id: "score", name: "Score", type: "number" },
        { id: "offer", name: "Offer", type: "money" },
        { id: "approval", name: "Offer approval", type: "choice", options: [{ id: "approved", name: "Approved" }, { id: "declined", name: "Declined" }] },
        { id: "stage", name: "Stage", type: "step" },
      ],
      steps: [
        { id: "applied", name: "Applied", start: true },
        { id: "screen", name: "Screen" },
        { id: "offer", name: "Offer" },
        { id: "hired", name: "Hired", end: "final" },
        { id: "rejected", name: "Rejected", end: "exit" },
      ],
    },
  ],
  roles: [
    { id: "recruiting", name: "Recruiting", members: { kind: "people", people: [ID.ada, ID.priya] }, can: ["see", "add", "edit", "move_steps"], scope: "all" },
    { id: "referrers", name: "Referrers", members: { kind: "people", people: [ID.maya] }, can: ["see", "add", "move_steps"], moveFrom: ["applied"], scope: "own", scopeColumns: { candidates: { column: "referrer" } } },
  ],
  rules: RULES,
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ID.ada, name: "Ada Admin", email: "ada@rules.example", admin: true },
    { id: ID.priya, name: "Priya Nair", email: "priya@rules.example", manager: ID.ada },
    { id: ID.maya, name: "Maya Chen", email: "maya@rules.example", manager: ID.priya },
  ]);
  await installApp(sql, COMPANY, { key: "onboarding", id: "onboarding", file: onboardingFile });
  await installApp(sql, COMPANY, { key: "hiring", id: "hiring", file: hiringFile });
});

const add = async (who: keyof typeof ID, values: Record<string, unknown>) => write(sql, as(who), [{ kind: "add", app: "hiring", sheet: "candidates", values }]);
const op = (who: keyof typeof ID, o: { kind: "move"; row: string; step: string } | { kind: "change"; row: string; values: Record<string, unknown> }) => write(sql, as(who), [{ ...o, app: "hiring", sheet: "candidates" }]);
const candidate = async (id: string) => (await sql.unsafe(`select * from ${S}.hiring__candidates where __id = $1`, [id]))[0]!;
const openWaits = (id: string) => sql.unsafe(`select person, rule, step, label, why from ${S}.waits where row_id = $1 and cleared_at is null order by created_at`, [id]);
const runs = (changeSet: string) => sql.unsafe(`select rule, did, stopped from ${S}.rule_runs where change_set = $1 order by n`, [changeSet]);

describe("rules in the write", () => {
  it("row_created and enters_step run in file order, as the rule, even past the person's own role", async () => {
    // Maya may only move her referrals out of Applied, yet the rule moves hers to Screen and asks her manager.
    const w = await add("maya", { name: "Hannah Cole" });
    expect((await candidate(w.rows[0]!)).stage).toBe("screen");
    expect([...(await openWaits(w.rows[0]!))]).toEqual([{ person: ID.priya, rule: "ask_manager", step: "screen", label: "Screen them", why: "you are Maya’s manager" }]);
  });

  it("keeps one run per rule with the change set, in the order they ran", async () => {
    const w = await add("maya", { name: "Eli Brooks" });
    expect([...(await runs(w.changeSet))]).toEqual([
      { rule: "screen_new", did: "moved Applied → Screen", stopped: null },
      { rule: "ask_manager", did: "asked Priya Nair", stopped: null },
    ]);
  });

  it("field_changed runs on an edit, with its condition, and notify goes to the outbox", async () => {
    const w = await add("priya", { name: "Ravi Menon", referrer: ID.maya });
    await op("priya", { kind: "change", row: w.rows[0]!, values: { score: 2 } });
    await op("priya", { kind: "change", row: w.rows[0]!, values: { score: 4 } });
    const mail = await sql.unsafe(`select payload from ${S}.outbox where person = $1`, [ID.maya]);
    expect(mail.map((m) => (m.payload as { title: string }).title)).toEqual(["Ravi Menon"]);
  });

  it("leaving a step ends the waits at it", async () => {
    const w = await add("maya", { name: "Lucy Ward" });
    await op("priya", { kind: "move", row: w.rows[0]!, step: "offer" });
    expect([...(await openWaits(w.rows[0]!))]).toEqual([]);
  });

  it("starts a row in another app, in the same change set", async () => {
    const w = await add("priya", { name: "Leo Grant", referrer: ID.priya });
    await op("priya", { kind: "move", row: w.rows[0]!, step: "offer" });
    const hired = await op("priya", { kind: "move", row: w.rows[0]!, step: "hired" });
    expect([...(await runs(hired.changeSet))]).toEqual([{ rule: "onboard", did: "started Plans/Leo Grant in Onboarding", stopped: null }]);
    expect(hired.changes.map((c) => [c.app, c.op])).toEqual([["hiring", "move"], ["onboarding", "add"]]);
    const plans = await sql.unsafe(`select name, manager from ${S}.onboarding__plans`);
    expect([...plans]).toEqual([{ name: "Leo Grant", manager: ID.priya }]);
  });

  it("asks for a decision and queues an AI step; nobody else moves the row on until the person decides", async () => {
    const w = await add("priya", { name: "Sam Okafor", offer: 16_800_000 });
    const id = w.rows[0]!;
    await op("priya", { kind: "move", row: id, step: "offer" });
    expect((await openWaits(id)).map((x) => [x.person, x.rule, x.step])).toEqual([[ID.ada, "big_offer", "offer"]]);
    expect(await sql.unsafe(`select 1 from ${S}.ai_steps where row_id = $1`, [id])).toHaveLength(1);
    await expect(op("priya", { kind: "move", row: id, step: "hired" })).rejects.toThrow("Sam Okafor is waiting on Ada Admin to decide.");
  });

  it("an import runs rules but notify sends no email", async () => {
    const count = async () => Number((await sql.unsafe(`select count(*) as n from ${S}.outbox`))[0]!.n);
    const before = await count();
    const w = await importRows(sql, as("ada"), "hiring", "candidates", [{ values: { name: "Nina Park", referrer: ID.maya, score: 4, stage: "applied" } }]);
    await op("ada", { kind: "change", row: w.rows[0]!, values: { score: 3 } });
    // The edit after the import does email (score ≥ 3); the import itself sent nothing.
    expect(await count()).toBe(before + 1);
    expect((await candidate(w.rows[0]!)).stage).toBe("screen");
  });
});

describe("levels", () => {
  it("stops after 3 rules in a row and says so", async () => {
    // a → b → c → d: each move sets off the next; e would be level 4.
    const chain: CapabilityFile = {
      name: "Chain",
      icon: "link",
      sheets: [
        {
          id: "s",
          name: "S",
          kind: "list",
          titleColumn: "t",
          columns: [{ id: "t", name: "T", type: "text" }, { id: "st", name: "St", type: "step" }],
          steps: ["a", "b", "c", "d", "e"].map((id, i) => ({ id, name: id.toUpperCase(), ...(i === 0 ? { start: true as const } : {}), ...(i === 4 ? { end: "final" as const } : {}) })),
        },
      ],
      roles: [{ id: "all", name: "All", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
      rules: [
        rule("to_b", { trigger: { kind: "row_created", sheet: "s" }, actions: [{ kind: "move_to_step", step: "b" }] }),
        rule("to_c", { trigger: { kind: "enters_step", sheet: "s", step: "b" }, actions: [{ kind: "move_to_step", step: "c" }] }),
        rule("to_d", { trigger: { kind: "enters_step", sheet: "s", step: "c" }, actions: [{ kind: "move_to_step", step: "d" }] }),
        rule("to_e", { trigger: { kind: "enters_step", sheet: "s", step: "d" }, actions: [{ kind: "move_to_step", step: "e" }] }),
      ],
      later: [],
    };
    await installApp(sql, COMPANY, { key: "chain", id: "chain", file: chain });
    const w = await write(sql, as("maya"), [{ kind: "add", app: "chain", sheet: "s", values: { t: "x" } }]);
    expect((await sql.unsafe(`select st from ${S}.chain__s`))[0]!.st).toBe("d");
    expect((await runs(w.changeSet)).find((r) => r.rule === "to_e")).toMatchObject({ stopped: "not run: more than 3 rules in a row" });
  });
});

describe("determinism", () => {
  it("the same writes give the same rows, waits and runs", async () => {
    const run = async (company: string) => {
      await sql.unsafe(`drop schema if exists ${schemaFor(company)} cascade`);
      await setupCompany(sql, company, [
        { id: ID.ada, name: "Ada Admin", email: "ada@rules.example", admin: true },
        { id: ID.priya, name: "Priya Nair", email: "priya@rules.example", manager: ID.ada },
        { id: ID.maya, name: "Maya Chen", email: "maya@rules.example", manager: ID.priya },
      ]);
      await installApp(sql, company, { key: "onboarding", id: "onboarding", file: onboardingFile });
      await installApp(sql, company, { key: "hiring", id: "hiring", file: hiringFile });
      const ctx = (who: keyof typeof ID): Ctx => ({ ...as(who), company });
      const w = await write(sql, ctx("maya"), [{ kind: "add", app: "hiring", sheet: "candidates", values: { name: "A" } }]);
      const id = w.rows[0]!;
      await write(sql, ctx("priya"), [{ kind: "move", app: "hiring", sheet: "candidates", row: id, step: "offer" }]);
      await write(sql, ctx("priya"), [{ kind: "move", app: "hiring", sheet: "candidates", row: id, step: "hired" }]);
      const s = schemaFor(company);
      return {
        runs: [...(await sql.unsafe(`select r.rule, r.did, r.stopped from ${s}.rule_runs r join ${s}.change_sets c on c.id = r.change_set order by c.seq, r.n`))],
        waits: [...(await sql.unsafe(`select person, rule, step, cleared_at is not null as cleared from ${s}.waits order by created_at`))],
        plans: [...(await sql.unsafe(`select name, manager from ${s}.onboarding__plans`))],
      };
    };
    expect(await run("t-rules-a")).toEqual(await run("t-rules-b"));
  });
});

describe("saving a rule change", () => {
  it("keeps running the current file's rules", async () => {
    await installApp(sql, COMPANY, { key: "hiring", id: "hiring", file: { ...hiringFile, rules: [] } });
    const w = await add("maya", { name: "No rules now" });
    expect((await candidate(w.rows[0]!)).stage).toBe("applied");
  });
});

describe("a field map that names the row itself", () => {
  it("adds three interviews linked to the candidate who moved to Interview (6g)", async () => {
    const C = "t-rules-6g";
    await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
    await setupCompany(sql, C, [{ id: ID.ada, name: "Ada Admin", email: "ada@rules-6g.example", admin: true }]);
    const file: CapabilityFile = {
      name: "Interviewing",
      icon: "briefcase",
      sheets: [
        {
          id: "candidates",
          name: "Candidates",
          kind: "list",
          titleColumn: "name",
          columns: [
            { id: "name", name: "Name", type: "text", required: true },
            { id: "stage", name: "Stage", type: "step" },
          ],
          steps: [{ id: "applied", name: "Applied", start: true }, { id: "interview", name: "Interview" }, { id: "hired", name: "Hired", end: "final" }],
        },
        {
          id: "interviews",
          name: "Interviews",
          kind: "list",
          titleColumn: "candidate",
          columns: [
            { id: "candidate", name: "Candidate", type: "link", link: { sheet: "candidates" }, required: true },
            { id: "score", name: "Score", type: "number" },
          ],
        },
      ],
      roles: [{ id: "all", name: "All", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
      rules: [
        rule("add_interviews", {
          trigger: { kind: "enters_step", sheet: "candidates", step: "interview" },
          actions: [1, 2, 3].map(() => ({ kind: "create_row_in" as const, target: { sheet: "interviews" }, map: { candidate: { ref: "row" as const } } })),
        }),
      ],
      later: [],
    };
    await installApp(sql, C, { key: "interviewing", id: "interviewing", file }, ID.ada);
    const ctx: Ctx = { company: C, person: ID.ada, way: "screen", today: "2026-10-27" };
    const tom = (await write(sql, ctx, [{ kind: "add", app: "interviewing", sheet: "candidates", values: { name: "Tom Weiss" } }])).rows[0]!;
    await write(sql, ctx, [{ kind: "move", app: "interviewing", sheet: "candidates", row: tom, step: "interview" }]);
    const added = await sql.unsafe(`select candidate from ${schemaFor(C)}.interviewing__interviews order by __seq`);
    expect(added.map((r) => r.candidate)).toEqual([tom, tom, tom]);
  });
});

describe("a rule on the step column's change, and one that changes its own row", () => {
  it("runs when the row moves, and sets the row's own Stage date", async () => {
    const C = "t-rules-stage";
    await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
    await setupCompany(sql, C, [{ id: ID.ada, name: "Ada Admin", email: "ada@rules-stage.example", admin: true }]);
    const file: CapabilityFile = {
      name: "Deals",
      icon: "briefcase",
      sheets: [
        {
          id: "deals",
          name: "Deals",
          kind: "list",
          titleColumn: "name",
          columns: [
            { id: "name", name: "Name", type: "text", required: true },
            { id: "owner", name: "Owner", type: "person", default: { kind: "creator" } },
            { id: "stage", name: "Stage", type: "step" },
            { id: "stage_date", name: "Stage date", type: "date" },
          ],
          steps: [{ id: "contacted", name: "Contacted", start: true }, { id: "conversation", name: "Conversation" }, { id: "won", name: "Won", end: "final" }],
        },
      ],
      roles: [{ id: "all", name: "All", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
      rules: [
        rule("stage_changed", {
          trigger: { kind: "field_changed", sheet: "deals", field: "stage" },
          actions: [{ kind: "update_row_in", target: { sheet: "deals" }, map: { stage_date: { ref: "today" } } }, { kind: "notify", columns: ["owner"], message: "The stage changed." }],
        }),
      ],
      later: [],
    };
    await installApp(sql, C, { key: "deals", id: "deals", file }, ID.ada);
    const ctx: Ctx = { company: C, person: ID.ada, way: "screen", today: "2026-10-27" };
    const deal = (await write(sql, ctx, [{ kind: "add", app: "deals", sheet: "deals", values: { name: "Hical", stage_date: "2026-10-01" } }])).rows[0]!;
    const moved = await write(sql, { ...ctx, today: "2026-10-29" }, [{ kind: "move", app: "deals", sheet: "deals", row: deal, step: "conversation" }]);
    const ran = await sql.unsafe(`select rule, did from ${schemaFor(C)}.rule_runs where change_set = $1 order by n`, [moved.changeSet]);
    // It ran once: setting Stage date changes no step, so it doesn't set itself off again.
    expect(ran.map((r) => [r.rule, r.did])).toEqual([["stage_changed", "set Stage date; told Ada Admin"]]);
    const [row] = await sql.unsafe(`select stage, stage_date from ${schemaFor(C)}.deals__deals where __id = $1`, [deal]);
    expect([row!.stage, String(row!.stage_date).slice(0, 10)]).toEqual(["conversation", "2026-10-29"]);
  });
});
