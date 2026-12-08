import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { contractsFile } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { auditLog } from "./audit.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson, findRow, listRows, movesFor, sheetTotals } from "./reads.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/rows.test.ts: a row added, changed, moved along its steps and deleted through
// the one door. Bike 1's audit entry is Freewheel's change set, read through the Audit log.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-rows";
const S = schemaFor(COMPANY);
const NOW = new Date("2026-10-27T15:00:00Z");
const TODAY = "2026-10-27";
const id = (n: number) => `00000000-0000-4000-8000-0000000007${String(n).padStart(2, "0")}`;
const P = { ada: id(1), priya: id(2), rita: id(3), maya: id(4), omar: id(5) };
type Who = keyof typeof P;
const ctx = (who: Who): Ctx => ({ company: COMPANY, person: P[who], way: "screen", today: TODAY, now: NOW });

function timeOffFile(): CapabilityFile {
  return {
    name: "Time off",
    icon: "calendar-days",
    sheets: [
      {
        id: "requests",
        name: "Requests",
        kind: "list",
        titleColumn: "who",
        columns: [
          { id: "who", name: "Who", type: "person", default: { kind: "creator" }, required: true },
          { id: "from", name: "From", type: "date", required: true },
          { id: "to", name: "To", type: "date", required: true },
          { id: "days", name: "Days", type: "computed", result: "number", expr: { op: "workdays", args: [{ col: "from" }, { col: "to" }] } },
          { id: "status", name: "Status", type: "step" },
        ],
        steps: [
          { id: "submitted", name: "Submitted", start: true },
          { id: "approved", name: "Approved", moveIn: "not_submitter" },
          { id: "declined", name: "Declined", end: "exit", moveIn: "not_submitter" },
          { id: "taken", name: "Taken", end: "final" },
        ],
      },
    ],
    roles: [{ id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "move_steps"], scope: "team", scopeColumns: { requests: { column: "who" } } }],
    rules: [],
    later: [],
  };
}

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: P.ada, name: "Ada Admin", email: "ada@rows.example", admin: true },
    { id: P.priya, name: "Priya Patel", email: "priya@rows.example", manager: P.ada },
    { id: P.rita, name: "Rita Gomez", email: "rita@rows.example", manager: P.ada },
    { id: P.maya, name: "Maya Chen", email: "maya@rows.example", manager: P.priya },
    { id: P.omar, name: "Omar Ali", email: "omar@rows.example", manager: P.priya },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: contractsFile([P.ada]) });
  await installApp(sql, COMPANY, { key: "timeoff", id: "timeoff", file: timeOffFile() });
});

const add = async (who: Who, app: string, sheet: string, values: Record<string, unknown>) => (await write(sql, ctx(who), [{ kind: "add", app, sheet, values }])).rows[0]!;
const newContract = (values: Record<string, unknown>) => add("ada", "contracts", "contracts", values);
const moveStep = (who: Who, app: string, sheet: string, row: string, step: string) => write(sql, ctx(who), [{ kind: "move", app, sheet, row, step }]);
const stored = async (table: string, row: string) => (await sql.unsafe(`select * from ${S}.${table} where __id = $1`, [row]))[0];
const read = <T,>(who: Who, fn: (call: Parameters<Parameters<typeof asPerson>[4]>[0]) => Promise<T>) => asPerson(sql, COMPANY, P[who], NOW, fn);
const audit = () => read("ada", (call) => auditLog(call));
const lastAudit = async () => (await audit()).entries[0]!;
const auditCount = async () => (await audit()).total;
const movesOf = (who: Who, row: string) =>
  read(who, async (call) => {
    const f = await findRow(call, row, call.setup.apps);
    return (await movesFor(call, f.app, f.sheet, f.row)).map((s) => s.id);
  });

describe("createRow", () => {
  it("stores values by column id with defaults, the step, the file version, and one audit entry", async () => {
    const row = await newContract({ customer: "Kova", value: 1_080_000, start: "2026-03-10" });
    expect(await stored("contracts__contracts", row)).toMatchObject({
      __version: 1,
      __created_by: P.ada,
      customer: "Kova",
      value: 1_080_000,
      start: "2026-03-10",
      renews: "2027-03-10",
      notice: 30,
      owner: P.ada,
      status: "draft",
    });
    // Days left uses today, so it is worked out when read, never stored.
    expect((await stored("contracts__contracts", row))!.days_left).toBeUndefined();
    const listed = await read("ada", (call) => listRows(call, "contracts", "contracts"));
    expect(listed.find((r) => r.id === row)!.data.days_left).toBe(134);
    expect(await lastAudit()).toMatchObject({ who: "ada@rows.example", app: "Customer contracts", event: "row.created", details: { sheet: "Contracts", row: "Kova" } });
  });

  it("writes nothing when a check fails", async () => {
    const before = { rows: (await sql.unsafe(`select 1 from ${S}.contracts__contracts`)).length, audit: await auditCount() };
    await expect(newContract({ customer: "No value" })).rejects.toThrow("Value a year is required.");
    expect({ rows: (await sql.unsafe(`select 1 from ${S}.contracts__contracts`)).length, audit: await auditCount() }).toEqual(before);
  });

  it("refuses a person who isn't in People", async () => {
    await expect(newContract({ customer: "Ghost", value: 1, owner: "00000000-0000-4000-8000-0000000000aa" })).rejects.toThrow("Owner must be someone in People.");
  });
});

describe("updateRow", () => {
  it("writes the changes from and to, and the version it was written under", async () => {
    const row = await newContract({ customer: "Northwind", value: 3_840_000 });
    const file = contractsFile([P.ada]);
    file.sheets[0]!.columns.find((col) => col.id === "notice")!.name = "Notice period";
    await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file });
    const w = await write(sql, ctx("ada"), [{ kind: "change", app: "contracts", sheet: "contracts", row, values: { value: 4_100_000 } }]);
    expect(w.changes).toMatchObject([{ op: "change", before: { value: 3_840_000 }, after: { value: 4_100_000 } }]);
    expect((await stored("contracts__contracts", row))!.__version).toBe(2);
    // As the Audit log records it.
    expect(await lastAudit()).toMatchObject({ event: "row.updated", details: { sheet: "Contracts", row: "Northwind", changes: [{ name: "Value a year", from: 38_400, to: 41_000 }] } });
  });

  it("writes nothing when nothing changes", async () => {
    const row = await newContract({ customer: "Same", value: 100 });
    const before = await auditCount();
    const w = await write(sql, ctx("ada"), [{ kind: "change", app: "contracts", sheet: "contracts", row, values: { value: 100 } }]);
    expect(w.changes).toEqual([]);
    expect(await auditCount()).toBe(before);
  });
});

describe("moveStep: along the flow", () => {
  async function at(values: Record<string, unknown>, steps: string[]) {
    const row = await newContract(values);
    for (const s of steps) await move(row, s);
    return row;
  }
  const move = (row: string, to: string) => moveStep("ada", "contracts", "contracts", row, to);
  const moves = (row: string) => movesOf("ada", row);

  it("moves forward one step and writes row.step", async () => {
    const row = await at({ customer: "Pinecone Labs", value: 1_920_000 }, []);
    await move(row, "signed");
    expect(await lastAudit()).toMatchObject({ event: "row.step", details: { sheet: "Contracts", row: "Pinecone Labs", from: "Draft", to: "Signed" } });
    expect((await stored("contracts__contracts", row))!.status).toBe("signed");
  });

  it("refuses a skip", async () => {
    const row = await at({ customer: "Skipper", value: 100 }, []);
    await expect(move(row, "active")).rejects.toThrow("Skipper can't move from Draft to Active.");
  });

  it("can't skip Legal review over $50,000, and skips it under", async () => {
    const big = await at({ customer: "Brightline", value: 5_760_000 }, ["signed"]);
    expect(await moves(big)).toEqual(["draft", "legal", "ended"]);
    await expect(move(big, "active")).rejects.toThrow("Brightline can't move from Signed to Active.");
    await move(big, "legal");

    const small = await at({ customer: "Kova", value: 1_080_000 }, ["signed"]);
    expect(await moves(small)).toEqual(["draft", "active", "ended"]);
    await move(small, "active");
    // Back one step skips Legal review too.
    expect(await moves(small)).toEqual(["signed", "ended", "renewed"]);
  });

  it("reaches a final step only by moving forward; an exit from anywhere", async () => {
    const row = await at({ customer: "Orbit Health", value: 1_440_000 }, []);
    await expect(move(row, "renewed")).rejects.toThrow("can't move from Draft to Renewed");
    await move(row, "ended");
  });

  it("Time off: Submitted → Declined, but never Submitted → Taken", async () => {
    const req = (from: string) => add("maya", "timeoff", "requests", { from, to: "2026-12-31" });
    const a = await req("2026-12-28");
    const b = await req("2026-12-29");
    const r = (await stored("timeoff__requests", a))!;
    expect({ ...r, days: Number(r.days) }).toMatchObject({ who: P.maya, status: "submitted", days: 4 });
    await expect(moveStep("priya", "timeoff", "requests", a, "taken")).rejects.toThrow("Maya Chen can't move from Submitted to Taken.");
    await moveStep("priya", "timeoff", "requests", a, "declined");
    await moveStep("priya", "timeoff", "requests", b, "approved");
    await moveStep("priya", "timeoff", "requests", b, "taken");
  });
});

describe("nobody approves their own request", () => {
  const request = (from: string, to: string) => add("maya", "timeoff", "requests", { from, to });

  it("Maya can't approve or decline her own request, whatever her role; Priya can approve it", async () => {
    const row = await request("2026-11-23", "2026-11-25");
    // Maya's team scope covers her own rows, so only this rule stops her.
    expect(await movesOf("maya", row)).toEqual([]);
    await expect(moveStep("maya", "timeoff", "requests", row, "approved")).rejects.toThrow("Maya Chen is yours, so someone else moves it to Approved.");
    await expect(moveStep("maya", "timeoff", "requests", row, "declined")).rejects.toThrow("someone else moves it to Declined");
    expect(await movesOf("priya", row)).toEqual(["approved", "declined"]);
    await moveStep("priya", "timeoff", "requests", row, "approved");
  });

  it("holds after the approval step is renamed: it comes from the step's setting, not its name", async () => {
    const renamed = timeOffFile();
    renamed.sheets[0]!.steps!.find((s) => s.id === "approved")!.name = "Signed off";
    await installApp(sql, COMPANY, { key: "timeoff", id: "timeoff", file: renamed });
    const row = await request("2026-12-07", "2026-12-08");
    await expect(moveStep("maya", "timeoff", "requests", row, "approved")).rejects.toThrow("Maya Chen is yours, so someone else moves it to Signed off.");
    await moveStep("priya", "timeoff", "requests", row, "approved");
  });

  it("a step only the submitter can move a row out of", async () => {
    const file = timeOffFile();
    file.sheets[0]!.steps![0]!.moveOut = "submitter";
    file.sheets[0]!.steps![1]!.moveIn = "anyone";
    file.sheets[0]!.steps![2]!.moveIn = "anyone";
    await installApp(sql, COMPANY, { key: "timeoff", id: "timeoff", file });
    const row = await request("2026-12-14", "2026-12-14");
    await expect(moveStep("priya", "timeoff", "requests", row, "approved")).rejects.toThrow("Only the person who asked can move Maya Chen on from Submitted.");
    expect(await movesOf("priya", row)).toEqual([]);
    await moveStep("maya", "timeoff", "requests", row, "approved");
    await installApp(sql, COMPANY, { key: "timeoff", id: "timeoff", file: timeOffFile() });
  });
});

describe("deleteRows: soft, and gone for every read", () => {
  it("can't be read, listed, counted or linked to", async () => {
    const row = await newContract({ customer: "Quill Media", value: 1_200_000 });
    const count = () => read("ada", (call) => sheetTotals(call, "contracts", "contracts")).then((t) => t.count);
    const before = await count();
    const w = await write(sql, ctx("ada"), [{ kind: "delete", app: "contracts", sheet: "contracts", row }]);

    await expect(read("ada", (call) => findRow(call, row, call.setup.apps))).rejects.toThrow("That row doesn't exist, or you can't see it.");
    expect((await read("ada", (call) => listRows(call, "contracts", "contracts"))).some((r) => r.id === row)).toBe(false);
    expect(await count()).toBe(before - 1);
    await expect(write(sql, ctx("ada"), [{ kind: "change", app: "contracts", sheet: "contracts", row, values: { value: 1 } }])).rejects.toThrow("doesn't exist");
    expect(await lastAudit()).toMatchObject({ event: "row.deleted", details: { sheet: "Contracts", row: "Quill Media" } });
    // Kept, with its values, in the change set that deleted it (Freewheel's record; undo puts it back).
    expect(w.changes).toMatchObject([{ op: "delete", row, before: { customer: "Quill Media" }, after: null }]);

    // A link to it is refused.
    const withContacts = contractsFile([P.ada]);
    withContacts.sheets.push({
      id: "contacts",
      name: "Contacts",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text" },
        { id: "contract", name: "Contract", type: "link", link: { sheet: "contracts" } },
      ],
    });
    withContacts.roles[1]!.sheets = ["contracts"];
    await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: withContacts });
    await expect(add("ada", "contracts", "contacts", { name: "Ravi Shah", contract: row })).rejects.toThrow("Contract must be a row you can see.");
  });

  it("deletes the rows in the same capability that link to it", async () => {
    const row = await newContract({ customer: "Kova", value: 1_080_000 });
    const contact = (name: string) => add("ada", "contracts", "contacts", { name, contract: row });
    const [a, b] = [await contact("Billing"), await contact("Legal")];
    const w = await write(sql, ctx("ada"), [{ kind: "delete", app: "contracts", sheet: "contracts", row }]);
    expect(w.changes.filter((c) => c.op === "delete").map((c) => c.sheet)).toEqual(["contacts", "contacts", "contracts"]);
    expect(w.changes.filter((c) => c.op !== "delete")).toEqual([]);
    for (const x of [a, b]) await expect(read("ada", (call) => findRow(call, x, call.setup.apps))).rejects.toThrow("doesn't exist");
  });
});

describe("bulkUpdate and importRows", () => {
  it("a bulk change is one audit entry listing the rows", async () => {
    const ids = [await newContract({ customer: "A1", value: 1 }), await newContract({ customer: "A2", value: 2 })];
    const before = await auditCount();
    await write(sql, ctx("ada"), ids.map((row) => ({ kind: "change" as const, app: "contracts", sheet: "contracts", row, values: { owner: P.rita } })));
    expect(await auditCount()).toBe(before + 1);
    expect(await lastAudit()).toMatchObject({ event: "rows.updated", details: { sheet: "Contracts", rows: ["A1", "A2"] } });
  });
});
