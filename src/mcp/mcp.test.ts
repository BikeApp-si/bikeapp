import { asApp } from "../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { contractsFile } from "../../test/fixtures.ts";
import { createApp } from "../app.tsx";
import { connect } from "../db.ts";
import { heldFor, makeAgent, revokeAgent } from "../kernel/agents.ts";
import { installApp, setupCompany } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { companyOf } from "./http.ts";
import { DATA_NOTE } from "./tools.ts";

// Bike's MCP server on Freewheel (F6, plan §9j decision 5), from Bike 1's server/mcp tests: the address picks the
// company and the key the agent; the tools are kernel calls as the agent's person, within its apps, on record with its
// name; a bigger change waits on the person; a retry with the same request id writes nothing.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-mcp";
const OTHER = "t-mcp-other";
const S = schemaFor(C);
const ID = { wade: "00000000-0000-4000-8000-0000000002a1", priya: "00000000-0000-4000-8000-0000000002a2", krishna: "00000000-0000-4000-8000-0000000002a3" };
const NOW = new Date("2026-12-07T09:00:00Z");
const app = createApp({ ...asApp(sql), rootHost: "localhost", now: () => NOW });

// Deals linked to companies, matched on a CRM id kept unique, for import_rows.
const sales: CapabilityFile = {
  name: "Sales pipeline",
  icon: "handshake",
  sheets: [
    { id: "companies", name: "Companies", kind: "list", titleColumn: "name", row: { one: "company", many: "companies" }, columns: [{ id: "name", name: "Company", type: "text", required: true }] },
    {
      id: "deals",
      name: "Deals",
      kind: "list",
      titleColumn: "deal",
      row: { one: "deal", many: "deals" },
      columns: [
        { id: "crm_id", name: "CRM id", type: "text", unique: true },
        { id: "deal", name: "Deal", type: "text", required: true },
        { id: "company", name: "Company", type: "link", link: { sheet: "companies" } },
        { id: "value", name: "Value", type: "money" },
        { id: "next", name: "Next action", type: "date" },
        { id: "status", name: "Status", type: "step" },
      ],
      steps: [
        { id: "new", name: "New", start: true },
        { id: "trial", name: "Trial" },
        { id: "won", name: "Won", end: "final" },
        { id: "lost", name: "Lost", end: "exit" },
      ],
    },
  ],
  roles: [{ id: "sales", name: "Sales", members: { kind: "people", people: [ID.wade] }, can: ["see", "add", "edit", "delete", "move_steps"], scope: "all" }],
  rules: [],
  later: [],
};

let wade: { id: string; key: string };
let krishna: { id: string; key: string };
let reader: { id: string; key: string };
let otherKey: string;

beforeAll(async () => {
  for (const c of [C, OTHER]) await sql.unsafe(`drop schema if exists ${schemaFor(c)} cascade`);
  const people = [
    { id: ID.wade, name: "Wade Warren", email: "wade@mcp.example", admin: true },
    { id: ID.priya, name: "Priya Nair", email: "priya@mcp.example" },
    { id: ID.krishna, name: "Krishna Rao", email: "krishna@mcp.example" },
  ];
  await setupCompany(sql, C, people);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ID.wade]) }, ID.wade);
  await installApp(sql, C, { key: "sales", id: "sales", file: sales }, ID.wade);
  wade = await makeAgent(sql, C, ID.wade, { rowLimit: 5 }, NOW);
  krishna = await makeAgent(sql, C, ID.wade, { name: "Krishna's assistant", person: ID.krishna, apps: ["contracts"] }, NOW);
  reader = await makeAgent(sql, C, ID.wade, { name: "Reader", readOnly: true, callsPerHour: 2 }, NOW);
  await setupCompany(sql, OTHER, [{ id: ID.wade, name: "Wade Warren", email: "wade@other.example", admin: true }]);
  otherKey = (await makeAgent(sql, OTHER, ID.wade, {}, NOW)).key;
});

let n = 0;
async function post(body: unknown, opts: { company?: string; key?: string | null; origin?: string } = {}) {
  const host = `${opts.company ?? C}.localhost:3200`;
  const headers: Record<string, string> = { host, "content-type": "application/json", accept: "application/json, text/event-stream" };
  const used = opts.key === undefined ? wade.key : opts.key;
  if (used) headers.authorization = `Bearer ${used}`;
  if (opts.origin) headers.origin = opts.origin;
  return app.request(`http://${host}/mcp`, { method: "POST", headers, body: JSON.stringify(body) });
}
async function call(name: string, args: Record<string, unknown> = {}, key = wade.key) {
  const res = await post({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }, { key });
  const result = (await res.json()).result as { content: { text: string }[]; isError?: boolean };
  return { text: result.content[0]!.text, isError: !!result.isError };
}
const json = (text: string) => JSON.parse(text.slice(text.indexOf("\n\n", text.indexOf(DATA_NOTE)) + 2));
const lastSet = async () => (await sql.unsafe(`select agent, way, who from ${S}.change_sets order by seq desc limit 1`))[0]!;
const countOf = async (table: string) => Number((await sql.unsafe(`select count(*) as n from ${S}.${table}`))[0]!.n);

describe("the address and the key", () => {
  const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } };

  it("reads the company from the address", () => {
    expect(companyOf("acme.bikeapp.si", "bikeapp.si")).toBe("acme");
    expect(companyOf("acme.localhost:3200", "localhost")).toBe("acme");
    expect(companyOf("bikeapp.si", "bikeapp.si")).toBeNull();
    expect(companyOf("a.b.bikeapp.si", "bikeapp.si")).toBeNull();
    expect(companyOf("acme.example.com", "bikeapp.si")).toBeNull();
  });

  it("refuses no key, a wrong key, another company's key, a revoked key and another site's page", async () => {
    expect((await post(init, { key: null })).status).toBe(401);
    expect((await post(init, { key: null })).headers.get("www-authenticate")).toContain("Bearer");
    expect((await post(init, { key: "bike_wrong" })).status).toBe(401);
    expect((await post(init, { key: otherKey })).status).toBe(401);
    expect((await post(init, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(init, { company: "nobody-here" })).status).toBe(404);
    const temp = await makeAgent(sql, C, ID.wade, { name: "Temp" }, NOW);
    expect((await post(init, { key: temp.key })).status).toBe(200);
    await revokeAgent(sql, C, ID.wade, temp.id, NOW);
    expect((await post(init, { key: temp.key })).status).toBe(401);
  });

  it("initializes, lists the tools and answers a notification with nothing", async () => {
    const res = await (await post(init, { origin: `http://${C}.localhost:3200` })).json();
    expect(res.result).toMatchObject({ protocolVersion: "2025-06-18", serverInfo: { name: "bike" }, capabilities: { tools: {} } });
    expect(res.result.instructions).toContain("waits for the person's yes");
    const list = await (await post({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json();
    expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(["list_apps", "describe_app", "list_rows", "get_row", "add_row", "update_row", "move_to_step", "delete_rows", "decide", "import_rows", "waiting_on_me", "plan_apps", "customize", "approve", "make_dashboard"]);
    for (const t of list.result.tools) expect(t.inputSchema.type).toBe("object");
    expect((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    expect((await (await post({ jsonrpc: "2.0", id: 3, method: "resources/list" })).json()).error.code).toBe(-32601);
    expect((await app.request(`http://${C}.localhost:3200/mcp`, { headers: { host: `${C}.localhost:3200` } })).status).toBe(405);
  });

  it("counts every call that changes something or asks Bike's AI, not reads, and says when to try again", async () => {
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    const read = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_apps", arguments: {} } };
    const write = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_row", arguments: { app: "Customer contracts", values: { Customer: "X" } } } };
    for (let i = 0; i < 4; i++) expect((await post(i % 2 ? ping : read, { key: reader.key })).status).toBe(200);
    expect((await post(write, { key: reader.key })).status).toBe(200);
    expect((await post(write, { key: reader.key })).status).toBe(200);
    const refused = await post(write, { key: reader.key });
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("3600");
    expect((await refused.json()).error.message).toBe("Too many calls. Try again in 60 minutes.");
    expect((await post(read, { key: reader.key })).status).toBe(200);
    await sql.unsafe(`update ${S}.agents set calls_per_hour = 1000 where id = $1`, [reader.id]);
  });
});

describe("the tools, as the agent's person", () => {
  let rowId: string;

  it("lists apps and describes one", async () => {
    expect(json((await call("list_apps")).text)).toEqual([
      { name: "Customer contracts", version: 1, sheets: [{ name: "Contracts", rows: 0 }] },
      { name: "Sales pipeline", version: 1, sheets: [{ name: "Companies", rows: 0 }, { name: "Deals", rows: 0 }] },
    ]);
    const d = json((await call("describe_app", { app: "customer contracts" })).text);
    expect(d.sheets[0].questions).toContainEqual({ name: "Value a year", type: "money", required: true });
    expect(d.sheets[0].questions).toContainEqual({ name: "Status", type: "step", steps: ["Draft", "Signed", "Legal review", "Active", "Ended", "Renewed"] });
    expect(d.roles[0]).toEqual({ role: "Contract managers", can: "see, add, edit, delete, move_steps, customize", rows: "every row" });
    expect((await call("describe_app", { app: "Payroll" })).text).toBe('There\'s no app called "Payroll". Apps: Customer contracts, Sales pipeline.');
  });

  it("adds a row from answers by name, through the kernel, on record with the agent's name", async () => {
    const r = await call("add_row", { app: "Customer contracts", values: { Customer: "Northwind", "Value a year": 41000, Start: "2026-11-01", Owner: "Priya Nair" } });
    expect(r.isError).toBe(false);
    expect(r.text.startsWith("Added to Customer contracts › Contracts.")).toBe(true);
    const out = json(r.text);
    rowId = out.id;
    expect(out).toMatchObject({ step: "Draft", values: { Customer: "Northwind", "Value a year": "$41,000", Owner: "Priya Nair" } });
    const [stored] = await sql.unsafe(`select value, owner from ${S}.contracts__contracts where __id = $1`, [rowId]);
    expect(stored).toEqual({ value: 4_100_000, owner: ID.priya });
    expect(await lastSet()).toEqual({ agent: "Claude Code", way: "mcp", who: ID.wade });
  });

  it("says plainly what it can't read, and changes nothing", async () => {
    const r = await call("add_row", { app: "Customer contracts", values: { Customer: "Acme", Colour: "red", Owner: "Nobody Atall" } });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('Contracts has no question called "Colour"');
    expect(r.text).toContain('No one matches "Nobody Atall"');
    expect((await call("add_row", { app: "Customer contracts", values: { Customer: "Acme" } })).text).toMatch(/Value a year/);
    expect((await call("get_row", { row_id: "not-an-id" })).text).toMatch(/isn't a row id/);
    // Dec 14 (GTM agent): a step on add_row was refused outright. The starting step is fine; another says how.
    expect((await call("add_row", { app: "Customer contracts", values: { Customer: "Acme", "Value a year": 1, Status: "Signed" } })).text).toBe(
      "A new row starts at Draft. Add it without Status, then move it on with move_to_step.",
    );
    expect(await countOf("contracts__contracts")).toBe(1);
  });

  it("add_row takes the step a new row starts at (Dec 14)", async () => {
    const out = json((await call("add_row", { app: "Customer contracts", values: { Customer: "Acme", "Value a year": 1, Status: "Draft" } })).text);
    expect(out.step).toBe("Draft");
    await sql.unsafe(`delete from ${S}.contracts__contracts where __id = $1`, [out.id]);
  });

  it("reads, changes and moves the row; the kernel's rules hold", async () => {
    const changed = json((await call("update_row", { row_id: rowId, values: { "Value a year": "45,500" } })).text);
    expect(changed.values["Value a year"]).toBe("$45,500");
    expect(json((await call("get_row", { row_id: rowId })).text).canMoveTo).toEqual(["Signed", "Ended"]);
    expect(json((await call("move_to_step", { row_id: rowId, step: "signed" })).text).step).toBe("Signed");
    expect((await call("move_to_step", { row_id: rowId, step: "Paid" })).text).toMatch(/no step called "Paid"/);
    expect((await call("update_row", { row_id: rowId, values: { "Days left": 3 } })).text).toMatch(/worked out by Bike/);
    expect(json((await call("get_row", { row_id: rowId, raw: true })).text).values).toMatchObject({ "Value a year": 45500, Start: "2026-11-01" });
  });

  it("get_row gives the columns worked out when read, as list_rows does (Dec 10: no Event date or Days left)", async () => {
    const one = json((await call("get_row", { row_id: rowId })).text).values;
    const listed = json((await call("list_rows", { app: "Customer contracts" })).text).rows.find((r: { id: string }) => r.id === rowId).values;
    expect(one).toHaveProperty("Days left");
    expect(one["Days left"]).toBe(listed["Days left"]);
  });

  it("list_rows keeps only the rows whose answers fit where (Dec 11: 882 activities paged through for today's)", async () => {
    const rows = async (where: unknown) => json((await call("list_rows", { app: "Customer contracts", where })).text).rows.map((r: { id: string }) => r.id);
    expect(await rows([{ question: "Start", from: "2026-11-01", to: "2026-11-01" }])).toEqual([rowId]);
    expect(await rows([{ question: "Start", from: "2026-11-02" }])).toEqual([]);
    expect(await rows([{ question: "Value a year", from: 45000, to: "45,500" }])).toEqual([rowId]);
    expect(await rows([{ question: "Status", is: ["Signed"] }, { question: "Owner", is: ["Priya Nair"] }])).toEqual([rowId]);
    expect(await rows([{ question: "Status", is: ["Draft"] }])).toEqual([]);
    expect((await call("list_rows", { app: "Customer contracts", where: [{ question: "Colour", is: ["red"] }] })).text).toMatch(/no question called "Colour"/);
    expect((await call("list_rows", { app: "Customer contracts", where: [{ question: "Start", to: "soon" }] })).text).toMatch(/"today"/);
  });

  it("writes money in the company's currency, not dollars (Dec 10: rupees read as $0)", async () => {
    await sql.unsafe(`update ${S}.company set currency = 'INR', number_grouping = 'indian'`);
    try {
      expect(json((await call("get_row", { row_id: rowId })).text).values["Value a year"]).toBe("₹45,500");
      expect(json((await call("list_rows", { app: "Customer contracts" })).text).rows[0].values["Value a year"]).toMatch(/^₹/);
    } finally {
      await sql.unsafe(`update ${S}.company set currency = null, number_grouping = null`);
    }
  });

  it("gives the first answer again for a retry with the same request id, and writes nothing", async () => {
    const add = { app: "Customer contracts", values: { Customer: "Kova", "Value a year": 1000 }, request_id: "kova-1" };
    const first = await call("add_row", add);
    const again = await call("add_row", add);
    expect(json(again.text).id).toBe(json(first.text).id);
    expect(await countOf("contracts__contracts")).toBe(2);
  });

  it("holds a delete for its person's yes, and lists it in their Waiting on me", async () => {
    const r = await call("delete_rows", { row_ids: [rowId] });
    expect(r.text).toBe("Nothing has changed yet: this is a bigger change, so it waits on Wade Warren in Bike's Waiting on me (delete 1 row in Contracts). Once they approve it, it is made as it was asked.");
    expect(await countOf("contracts__contracts")).toBe(2);
    expect((await heldFor(sql, C, ID.wade)).map((h) => h.what)).toEqual(["delete 1 row in Contracts"]);
    expect(json((await call("waiting_on_me")).text).agentChanges).toEqual([{ agent: "Claude Code", would: "delete 1 row in Contracts" }]);
  });

  it("works only within its person's access and its apps", async () => {
    const r = await call("get_row", { row_id: rowId }, krishna.key);
    expect(r).toEqual({ text: "That row doesn't exist, or you can't see it.", isError: true });
    expect((await call("list_apps", {}, krishna.key)).text).toBe("There are no apps this agent can see.");
    expect((await call("add_row", { app: "Sales pipeline", sheet: "Companies", values: { Company: "Orbit" } }, krishna.key)).text).toMatch(/no app called "Sales pipeline"/);
    expect((await call("add_row", { app: "Customer contracts", values: { Customer: "Lumen", "Value a year": 10 } }, reader.key)).text).toBe("This agent only reads, so it can't change anything.");
  });
});

describe("import_rows", () => {
  const deals = [
    { "CRM id": "D-1", Deal: "Northwind renewal", Company: "Northwind", Value: 41000, Status: "Trial", "Next action": "2026-12-07" },
    { "CRM id": "D-2", Deal: "Kova pilot", Company: "Kova", Status: "Won" },
    { "CRM id": "D-3", Deal: "Orbit", Status: "New" },
  ];

  beforeAll(async () => {
    await call("import_rows", { app: "Sales pipeline", sheet: "Companies", rows: [{ Company: "Northwind" }, { Company: "Kova" }], apply: true });
  });

  it("checks first and changes nothing", async () => {
    const r = await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows: deals, match: "CRM id" });
    expect(r.text).toBe("Checked, nothing changed: 3 deals added in Sales pipeline › Deals, as they were. Show the person, and after their yes call import_rows again with the same rows and apply true.");
    expect(await countOf("sales__deals")).toBe(0);
  });

  it("names every row that needs fixing, and imports none of them", async () => {
    const r = await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows: [{ Deal: "A", Status: "Signed" }, { Deal: "B", Company: "Acme" }], apply: true });
    expect(r.text).toContain("Nothing was imported: 2 rows need fixing first.");
    expect(r.text).toContain("- Row 1: Status must be one of New, Trial, Won, Lost.");
    expect(r.text).toContain('- Row 2: Company: no row called "Acme" that you can see.');
    expect(await countOf("sales__deals")).toBe(0);
  });

  it("brings them in at their steps with links by title", async () => {
    const r = await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows: deals, match: "CRM id", apply: true });
    expect(r.text).toBe("Done: 3 deals added in Sales pipeline › Deals, on record with this agent's name.");
    expect((await sql.unsafe(`select status from ${S}.sales__deals order by __seq`)).map((x) => x.status)).toEqual(["trial", "won", "new"]);
  });

  it("sent again with a change and a new row, changes the matched rows and adds only the new one", async () => {
    const again = [{ ...deals[0], "CRM id": " d-1", Status: "Won" }, deals[1], { "CRM id": "D-4", Deal: "Lumen", Status: "New" }];
    const r = await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows: again, match: "CRM id", apply: true });
    expect(r.text).toBe("Done: 1 deal added, 2 deals changed (matched on CRM id) in Sales pipeline › Deals, on record with this agent's name.");
    expect(await countOf("sales__deals")).toBe(4);
  });

  it("list_rows raw gives dates and amounts as kept", async () => {
    const shown = json((await call("list_rows", { app: "Sales pipeline", sheet: "Deals", search: "Northwind renewal" })).text);
    expect(shown.rows[0].values["Next action"]).toBe("Dec 7, 2026");
    const raw = json((await call("list_rows", { app: "Sales pipeline", sheet: "Deals", search: "Northwind renewal", raw: true })).text);
    expect(raw.rows[0].values).toMatchObject({ "Next action": "2026-12-07", Value: 41000, Company: "Northwind" });
    expect(json((await call("list_rows", { app: "Sales pipeline", sheet: "Deals", limit: 2, offset: 1 })).text).rows.map((r: { values: { Deal: string } }) => r.values.Deal)).toEqual(["Kova pilot", "Orbit"]);
  });

  it("changes rows by their row_id, only the questions given, many in one call (Dec 10: 867 update_row calls hit the hourly limit)", async () => {
    const before = json((await call("list_rows", { app: "Sales pipeline", sheet: "Deals", raw: true })).text).rows as { id: string; values: Record<string, unknown> }[];
    const kova = before.find((r) => r.values.Deal === "Kova pilot")!;
    const orbit = before.find((r) => r.values.Deal === "Orbit")!;
    const rows = [{ row_id: kova.id, Value: 1200 }, { row_id: orbit.id, Company: "Kova" }];
    expect((await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows })).text).toContain("2 deals changed");
    expect((await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows, apply: true })).text).toContain("2 deals changed");
    const after = json((await call("list_rows", { app: "Sales pipeline", sheet: "Deals", raw: true })).text).rows as { id: string; values: Record<string, unknown> }[];
    expect(after.find((r) => r.id === kova.id)!.values).toMatchObject({ Deal: "Kova pilot", Value: 1200, Company: "Kova" });
    expect(after.find((r) => r.id === orbit.id)!.values).toMatchObject({ Deal: "Orbit", Company: "Kova" });
    expect(await countOf("sales__deals")).toBe(4);
    expect((await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows: [{ row_id: "nope", Value: 1 }] })).text).toContain("row_id isn't a row id.");
  });

  it("matches only on a unique question", async () => {
    const r = await call("import_rows", { app: "Sales pipeline", sheet: "Deals", rows: [deals[0]], match: "Deal", apply: true });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Deal isn't kept unique, so rows can't be matched on it.");
  });

  it("says a bigger import would wait, and holds it when applied", async () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ Company: `Company ${i + 1}` }));
    expect((await call("import_rows", { app: "Sales pipeline", sheet: "Companies", rows: many })).text).toContain("Applied, it would wait on Wade Warren's yes in Bike.");
    expect((await call("import_rows", { app: "Sales pipeline", sheet: "Companies", rows: many, apply: true })).text).toContain("waits on Wade Warren in Bike's Waiting on me (bring in 6 companies in Companies)");
    expect(await countOf("sales__companies")).toBe(2);
  });
});
