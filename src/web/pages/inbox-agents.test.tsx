import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { agentWrite, makeAgent } from "../../kernel/agents.ts";
import { installApp } from "../../kernel/company.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// An agent's bigger change waits in its person's Inbox, under To do: what it would do, with Approve and Decline.
// Approved, it is made as the agent asked; declined, nothing is made. Only its person can decide it.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ sql, rootHost: ROOT });
const RITA = "00000000-0000-4000-8000-0000000000e2";
let address = "";
let wade: Browser;
let rita: Browser;
let agent = "";
const rows = async () => Number((await sql.unsafe(`select count(*) as n from "${schemaFor(address)}".contracts__contracts`))[0]!.n);
const ask = (n: number) => agentWrite(sql, { company: address, agent, today: "2026-12-07" }, Array.from({ length: n }, (_, i) => ({ kind: "add" as const, app: "contracts", sheet: "contracts", values: { customer: `Customer ${i}`, value: 100_000 } })));

beforeAll(async () => {
  await resetAuth(sql, "tinag");
  const co = await freshCompany(sql, "tinag", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev')`, [RITA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
  agent = (await makeAgent(sql, address, co.personId, { name: "Claude Code", rowLimit: 2 })).id;
  wade = new Browser(app, "10.71.0.1");
  rita = new Browser(app, "10.71.0.2");
  await wade.signIn(address, "wade@fernwood.dev");
  await rita.signIn(address, "rita@fernwood.dev");
});

describe("an agent's bigger change in the Inbox", () => {
  it("shows under To do with what it would do, for its person only", async () => {
    expect((await ask(3)).held).toBeTruthy();
    const page = await wade.go(hostOf(address), "/inbox");
    for (const t of ['aria-label="Agents"', "Claude Code", "Approve or decline", "add 3 rows in Contracts", "Approve", "Decline"]) expect(page.html).toContain(t);
    expect((await rita.go(hostOf(address), "/inbox")).html).not.toContain("Claude Code");
  });

  it("is made on Approve, and nothing is made on Decline", async () => {
    const id = (await wade.go(hostOf(address), "/inbox")).html.match(/\/inbox\/agent\/([0-9a-f-]{36})\?choice=approve/)![1]!;
    expect((await rita.part(address, `/inbox/agent/${id}?choice=approve`, {})).status).toBe(400);
    const before = await rows();
    expect((await wade.part(address, `/inbox/agent/${id}?choice=approve`, {})).res.headers.get("HX-Redirect")).toBe("/inbox");
    expect(await rows()).toBe(before + 3);
    await ask(4);
    const next = (await wade.go(hostOf(address), "/inbox")).html.match(/\/inbox\/agent\/([0-9a-f-]{36})\?choice=decline/)![1]!;
    await wade.part(address, `/inbox/agent/${next}?choice=decline`, {});
    expect(await rows()).toBe(before + 3);
    expect((await wade.go(hostOf(address), "/inbox")).html).not.toContain('aria-label="Agents"');
  });
});
