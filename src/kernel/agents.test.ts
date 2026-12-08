import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { agentForKey, agentImport, agentWrite, countCall, decideHeld, heldFor, listAgents, makeAgent, revokeAgent } from "./agents.ts";
import { installApp, setupCompany } from "./company.ts";
import { write, type Ctx } from "./write.ts";

// Agents as members (F6, plan §9j decisions 1–4): an agent works as its person and never past them, within its apps,
// a bigger call waits on its person, a retry with the same request id writes nothing, and calls an hour are limited.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-agents";
const S = schemaFor(C);
const ID = { ada: "00000000-0000-4000-8000-0000000001a1", maya: "00000000-0000-4000-8000-0000000001a2", omar: "00000000-0000-4000-8000-0000000001a3" };
const TODAY = "2026-12-07";
const NOW = new Date("2026-12-07T09:00:00Z");

const expenses: CapabilityFile = {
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
        { id: "who", name: "Who", type: "person", required: true, default: { kind: "creator" } },
        { id: "amount", name: "Amount", type: "money" },
      ],
    },
  ],
  roles: [
    { id: "finance", name: "Finance", members: { kind: "people", people: [ID.ada] }, can: ["see", "add", "edit", "delete"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit", "delete"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
  ],
  rules: [],
  later: [],
};
const notes: CapabilityFile = {
  name: "Notes",
  icon: "file-text",
  sheets: [{ id: "notes", name: "Notes", kind: "list", titleColumn: "text", columns: [{ id: "text", name: "Text", type: "text", required: true }] }],
  roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules: [],
  later: [],
};

let maya: { id: string; key: string };
const as = (agent: string, requestId?: string) => ({ company: C, agent, today: TODAY, now: NOW, ...(requestId ? { requestId } : {}) });
const add = (what: string, extra: Record<string, unknown> = {}) => ({ kind: "add" as const, app: "spend", sheet: "expenses", values: { what, ...extra } });
const count = async () => Number((await sql.unsafe(`select count(*) as n from ${S}.spend__expenses`))[0]!.n);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@agents.example", admin: true },
    { id: ID.maya, name: "Maya Chen", email: "maya@agents.example" },
    { id: ID.omar, name: "Omar Haddad", email: "omar@agents.example" },
  ]);
  await installApp(sql, C, { key: "spend", id: "spend", file: expenses }, ID.ada);
  await installApp(sql, C, { key: "notes", id: "notes", file: notes }, ID.ada);
  maya = await makeAgent(sql, C, ID.ada, { name: "Maya's assistant", person: ID.maya, apps: ["spend"], rowLimit: 3, callsPerHour: 2 }, NOW);
});

describe("an agent", () => {
  it("is made by an admin, its key shown once and kept as its hash", async () => {
    expect(maya.key).toMatch(/^bike_/);
    const [kept] = await sql.unsafe(`select key_hash, hint from ${S}.agents where id = $1`, [maya.id]);
    expect(kept!.key_hash).not.toContain(maya.key);
    expect(kept!.hint).toBe(maya.key.slice(-4));
    expect((await listAgents(sql, C, ID.ada)).map((a) => [a.name, a.person])).toEqual([["Maya's assistant", "Maya Chen"]]);
    await expect(makeAgent(sql, C, ID.maya)).rejects.toThrow("Only admins can do that.");
    expect((await agentForKey(sql, C, maya.key))?.person).toBe(ID.maya);
    expect(await agentForKey(sql, C, "bike_wrong")).toBeNull();
    expect(await agentForKey(sql, "t-rules", maya.key).catch(() => null)).toBeNull();
  });

  it("writes as its person, and the change set names it and the way in", async () => {
    const done = await agentWrite(sql, as(maya.id), [add("Taxi", { amount: 2500 })]);
    if (done.held) throw new Error("held");
    const [set] = await sql.unsafe(`select who, agent, way from ${S}.change_sets where id = $1`, [done.changeSet]);
    expect(set).toEqual({ who: ID.maya, agent: "Maya's assistant", way: "mcp" });
    const [row] = await sql.unsafe(`select who from ${S}.spend__expenses where __id = $1`, [done.rows[0]!]);
    expect(row!.who).toBe(ID.maya);
  });

  it("never goes past its person: Omar's expense is no more theirs to see than Maya's", async () => {
    const omars = (await write(sql, { company: C, person: ID.omar, way: "screen", today: TODAY }, [add("Hotel")])).rows[0]!;
    await expect(agentWrite(sql, as(maya.id), [{ kind: "change", app: "spend", sheet: "expenses", row: omars, values: { amount: 1 } }])).rejects.toThrow("That row doesn't exist, or you can't see it.");
  });

  it("stays in its apps, and one that only reads changes nothing", async () => {
    await expect(agentWrite(sql, as(maya.id), [{ kind: "add", app: "notes", sheet: "notes", values: { text: "Hi" } }])).rejects.toThrow("This agent can't work in Notes.");
    const reader = await makeAgent(sql, C, ID.ada, { name: "Reader", readOnly: true });
    await expect(agentWrite(sql, as(reader.id), [add("Lunch")])).rejects.toThrow("This agent only reads, so it can't change anything.");
  });
});

describe("a bigger change", () => {
  it("waits on its person when it deletes rows or touches more than its limit, and nothing is made yet", async () => {
    const before = await count();
    const big = await agentWrite(sql, as(maya.id), [add("A"), add("B"), add("C"), add("D")]);
    expect(big.held).toEqual({ id: expect.any(String), on: "Maya Chen", what: "add 4 expenses in Expenses" });
    const [mine] = await sql.unsafe(`select __id from ${S}.spend__expenses where what = 'Taxi'`);
    const del = await agentWrite(sql, as(maya.id), [{ kind: "delete", app: "spend", sheet: "expenses", row: mine!.__id as string }]);
    expect(del.held?.what).toBe("delete 1 expense in Expenses");
    const imp = await agentImport(sql, as(maya.id), "spend", "expenses", [1, 2, 3, 4, 5].map((n) => ({ values: { what: `Row ${n}` } })));
    expect(imp.held?.what).toBe("bring in 5 expenses in Expenses");
    expect(await count()).toBe(before);
    expect((await heldFor(sql, C, ID.maya)).map((h) => [h.agent, h.what])).toEqual([
      ["Maya's assistant", "add 4 expenses in Expenses"],
      ["Maya's assistant", "delete 1 expense in Expenses"],
      ["Maya's assistant", "bring in 5 expenses in Expenses"],
    ]);
  });

  it("is made when its person approves it, as the agent, and never twice; a declined one makes nothing", async () => {
    const [first, second, third] = await heldFor(sql, C, ID.maya);
    const ctx = (person: string): Ctx => ({ company: C, person, way: "screen", today: TODAY, now: NOW });
    await expect(decideHeld(sql, ctx(ID.ada), first!.id, "approve")).rejects.toThrow("That isn't waiting on you.");
    const before = await count();
    const done = await decideHeld(sql, ctx(ID.maya), first!.id, "approve");
    expect(await count()).toBe(before + 4);
    const [set] = await sql.unsafe(`select who, agent, way from ${S}.change_sets where id = $1`, [done!.changeSet]);
    expect(set).toEqual({ who: ID.maya, agent: "Maya's assistant", way: "mcp" });
    await expect(decideHeld(sql, ctx(ID.maya), first!.id, "approve")).rejects.toThrow("That change has already been approved or declined.");
    expect(await decideHeld(sql, ctx(ID.maya), second!.id, "decline")).toBeNull();
    expect(await sql.unsafe(`select 1 from ${S}.spend__expenses where what = 'Taxi'`)).toHaveLength(1);
    expect((await heldFor(sql, C, ID.maya)).map((h) => h.id)).toEqual([third!.id]);
  });
});

describe("a retry", () => {
  it("with the same request id gives the first answer again and adds nothing", async () => {
    const before = await count();
    const one = await agentWrite(sql, as(maya.id, "req-1"), [add("Parking")]);
    const two = await agentWrite(sql, as(maya.id, "req-1"), [add("Parking")]);
    expect(two).toEqual(one);
    expect(await count()).toBe(before + 1);
    const held = await agentWrite(sql, as(maya.id, "req-2"), [add("A"), add("B"), add("C"), add("D")]);
    expect((await agentWrite(sql, as(maya.id, "req-2"), [add("A"), add("B"), add("C"), add("D")])).held?.id).toBe(held.held?.id);
  });

  it("refused the first time isn't kept: sent again, it is tried again", async () => {
    await expect(agentWrite(sql, as(maya.id, "req-3"), [add("")])).rejects.toThrow("What for is required.");
    await expect(agentWrite(sql, as(maya.id, "req-3"), [add("Fixed")])).resolves.toMatchObject({ rows: [expect.any(String)] });
  });
});

describe("limits", () => {
  it("counts calls an hour and says when to try again", async () => {
    const at = new Date("2026-12-07T10:00:00Z");
    expect(await countCall(sql, C, maya.id, at)).toEqual({ ok: true });
    expect(await countCall(sql, C, maya.id, new Date("2026-12-07T10:10:00Z"))).toEqual({ ok: true });
    expect(await countCall(sql, C, maya.id, new Date("2026-12-07T10:20:00Z"))).toEqual({ ok: false, retryInMinutes: 40 });
    expect(await countCall(sql, C, maya.id, new Date("2026-12-07T11:00:00Z"))).toEqual({ ok: true });
  });

  it("stops at once when revoked", async () => {
    await revokeAgent(sql, C, ID.ada, maya.id);
    expect(await agentForKey(sql, C, maya.key)).toBeNull();
    await expect(agentWrite(sql, as(maya.id), [add("Late")])).rejects.toThrow("This agent's key no longer works. Ask an admin for a new one.");
    await expect(revokeAgent(sql, C, ID.ada, maya.id)).rejects.toThrow("That agent is already revoked.");
  });
});
