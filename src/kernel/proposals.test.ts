import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { eventsOf } from "./events.ts";
import { aiStepWork, changeProposal, checkAnswer, confirmProposal, confirmSure, endStep, proposalsFor, rowsWithProposals, saveProposal, type StepWork } from "./proposals.ts";
import { write, type Ctx } from "./write.ts";

// The kernel side of an AI step (Bike 1's server/ai-step/run.test.ts and the refusals of server/kernel/proposals.ts),
// with the model's answer passed in by hand: a rule queues the step and its job; the suggestion waits on the person
// the rule names, never touching the row; only Confirm or Change writes it, and the row doesn't move on before.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-proposals";
const S = schemaFor(COMPANY);
const ID = { ada: "00000000-0000-4000-8000-0000000000a1", rita: "00000000-0000-4000-8000-0000000000a2", maya: "00000000-0000-4000-8000-0000000000a3" };
const TODAY = "2026-10-27";
const as = (who: keyof typeof ID): Ctx => ({ company: COMPANY, person: ID[who], way: "screen", today: TODAY });

const file: CapabilityFile = {
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      row: { one: "expense", many: "expenses" },
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "category", name: "Category", type: "choice", options: [{ id: "travel", name: "Travel" }, { id: "software", name: "Software" }, { id: "other", name: "Other" }] },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "submitted", name: "Submitted", start: true },
        { id: "approved", name: "Approved", end: "final" },
      ],
    },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "move_steps"], scope: "all" }],
  rules: [
    {
      id: "suggest_category",
      text: "An expense without a category: an AI step suggests one, Rita confirms.",
      reading: { when: "An expense without a category is added", then: "An AI step suggests one; Rita confirms" },
      trigger: { kind: "row_created", sheet: "expenses" },
      condition: { op: "empty", args: [{ col: "category" }] },
      actions: [{ kind: "ai_step", question: "Which category is this expense?", column: "category", person: ID.rita }],
      enabled: true,
    },
  ],
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ID.ada, name: "Ada Admin", email: "ada@p.dev", admin: true },
    { id: ID.rita, name: "Rita Gomez", email: "rita@p.dev" },
    { id: ID.maya, name: "Maya Chen", email: "maya@p.dev" },
  ]);
  await installApp(sql, COMPANY, { key: "spend", id: "spend", file });
});

const add = async (what: string) => (await write(sql, as("maya"), [{ kind: "add", app: "spend", sheet: "expenses", values: { what } }])).rows[0]!;
const category = async (row: string) => (await sql.unsafe<{ category: string | null }[]>(`select category from ${S}.spend__expenses where __id = $1`, [row]))[0]!.category;
const stepOf = async (row: string) => (await sql.unsafe<{ id: string; status: string }[]>(`select id, status from ${S}.ai_steps where row_id = $1`, [row]))[0]!;
const work = async (row: string) => { const id = (await stepOf(row)).id; return sql.begin((tx) => aiStepWork(tx, COMPANY, id, TODAY)); };
// The model's answer, as the AI path would pass it in.
const answer = async (row: string, value: string, reason: string, confidence: number) => {
  const w = (await work(row)) as StepWork;
  expect(checkAnswer(value, w.column)).toEqual([]);
  return sql.begin((tx) => saveProposal(tx, COMPANY, w, { value, reason, confidence }));
};
const move = (who: keyof typeof ID, row: string) => write(sql, as(who), [{ kind: "move", app: "spend", sheet: "expenses", row, step: "approved" }]);

describe("an AI step suggests, a person confirms", () => {
  let taxi: string;

  it("queues on the rule with its job, reads the row in plain words, and waits on Rita without touching the row", async () => {
    taxi = await add("Taxi to the airport");
    const step = await stepOf(taxi);
    expect(step.status).toBe("queued");
    const [job] = await sql.unsafe(`select kind, payload from ${S}.jobs where payload ->> 'aiStep' = $1`, [step.id]);
    expect(job).toMatchObject({ kind: "ai-step", payload: { aiStep: step.id } });
    const w = (await work(taxi)) as StepWork;
    expect(w).toMatchObject({ skip: false, app: "Spend", rowName: "expense", title: "Taxi to the airport", personId: ID.rita, values: { "What for": "Taxi to the airport", Status: "Submitted" } });
    expect(w.column.id).toBe("category");
    await answer(taxi, "Travel", "A taxi fare", 0.92);
    expect((await stepOf(taxi)).status).toBe("done");
    expect(await sql.begin((tx) => aiStepWork(tx, COMPANY, step.id, TODAY))).toBeNull();
    expect(await category(taxi)).toBeNull();
    const forRita = await proposalsFor(sql, as("rita"), "spend");
    expect(forRita.map((p) => [p.column, p.value, p.reason, p.sure])).toEqual([["Category", "Travel", "A taxi fare", true]]);
    expect(await proposalsFor(sql, as("ada"), "spend")).toEqual([]);
    expect(await rowsWithProposals(sql, COMPANY, [taxi])).toEqual(new Set([taxi]));
  });

  it("holds the row until it is settled, and only Rita settles it", async () => {
    await expect(move("rita", taxi)).rejects.toThrow("Taxi to the airport has a suggested Category to confirm or change before it moves on.");
    const [p] = await proposalsFor(sql, as("rita"), "spend");
    await expect(confirmProposal(sql, as("ada"), p!.id)).rejects.toThrow("That suggestion waits on someone else.");
    await confirmProposal(sql, as("rita"), p!.id);
    expect(await category(taxi)).toBe("travel");
    await move("rita", taxi);
    const events = (await eventsOf(sql, COMPANY, { event: ["proposal.created", "proposal.confirmed"] })).map((e) => [e.event, e.details]);
    expect(events).toEqual([
      ["proposal.created", { sheet: "Expenses", row: "Taxi to the airport", column: "Category", value: "Travel", confidence: 0.92 }],
      ["proposal.confirmed", { sheet: "Expenses", row: "Taxi to the airport", column: "Category", suggested: "Travel", value: "Travel" }],
    ]);
    await expect(confirmProposal(sql, as("rita"), p!.id)).rejects.toThrow("That suggestion has already been confirmed or changed.");
    await expect(confirmProposal(sql, as("rita"), "00000000-0000-4000-8000-000000000999")).rejects.toThrow("That suggestion doesn't exist.");
  });

  it("Change writes the person's own value; Confirm the sure ones leaves the unsure", async () => {
    const cables = await add("HDMI cables");
    const figma = await add("Figma seat");
    await answer(cables, "Software", "Sounds like a licence", 0.55);
    await answer(figma, "Software", "Figma seat", 0.95);
    expect(await confirmSure(sql, as("rita"), "spend")).toBe(1);
    expect(await category(figma)).toBe("software");
    const [unsure] = await proposalsFor(sql, as("rita"), "spend");
    expect(unsure!.sure).toBe(false);
    await changeProposal(sql, as("rita"), unsure!.id, "other");
    expect(await category(cables)).toBe("other");
    const [changed] = await sql.unsafe(`select status from ${S}.proposals where id = $1`, [unsure!.id]);
    expect(changed!.status).toBe("changed");
  });

  it("refuses an answer the column doesn't take; a step that ends without one leaves nothing waiting", async () => {
    const cookies = await add("Cookies");
    const w = (await work(cookies)) as StepWork;
    expect(checkAnswer("Snacks", w.column)).toEqual(["“Snacks” isn't one of Category's choices: Travel, Software, Other."]);
    await expect(sql.begin((tx) => saveProposal(tx, COMPANY, w, { value: "Snacks", reason: "Food", confidence: 0.9 }))).rejects.toThrow("isn't one of Category's choices");
    await endStep(sql, COMPANY, w.step.id, "failed");
    expect((await stepOf(cookies)).status).toBe("failed");
    expect(await proposalsFor(sql, as("rita"), "spend")).toEqual([]);
  });
});
