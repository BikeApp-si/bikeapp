import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { write } from "./write.ts";

// The records the database itself keeps as written, from Bike 1's tests/tenancy.sql.test.ts (its 0023 locks): the
// Audit log (change sets, their changes and events), notes, chats and the AI log, and jobs. Bike 1's row security
// by workspace_id isn't here: a company is its own schema (plan §9j).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-locks";
const S = schemaFor(C);
const ADA = "00000000-0000-4000-8000-0000000006a1";
const KEPT = /only added|kept as it was written/;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@locks.example", admin: true }]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ADA]) }, ADA);
  const w = await write(sql, { company: C, person: ADA, way: "screen", today: "2026-11-01" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 100 } }]);
  await sql.unsafe(`insert into ${S}.events (at, who, event) values (now(), $1, 'probe')`, [ADA]);
  await sql.unsafe(`insert into ${S}.notes (app, sheet, row_id, author, text, at) values ('contracts', 'contracts', $1, $2, 'Probe', now())`, [w.rows[0]!, ADA]);
  const [chat] = await sql.unsafe(`insert into ${S}.chats (author, kind, created_at, updated_at) values ($1, 'app', now(), now()) returning id`, [ADA]);
  await sql.unsafe(`insert into ${S}.messages (chat, from_, text, at) values ($1, 'person', 'Track contracts', now())`, [chat!.id]);
  await sql.unsafe(`insert into ${S}.plans (chat, version, draft, created_at) values ($1, 1, '{}', now())`, [chat!.id]);
  await sql.unsafe(
    `insert into ${S}.ai_calls (at, prompt, version, model, tokens_in, tokens_out, cache_read, cache_write, cost_usd, ms, attempt, passed) values (now(), 'probe', 1, 'm', 1, 1, 0, 0, 0, 1, 1, true)`,
  );
});

describe("row-level security as bike_app", () => {
  it("keeps the Audit log append-only", async () => {
    for (const [t, set] of [["change_sets", "agent = 'x'"], ["changes", "op = 'x'"], ["events", "agent = 'x'"]]) {
      await expect(sql.unsafe(`update ${S}.${t} set ${set}`)).rejects.toThrow(KEPT);
      await expect(sql.unsafe(`delete from ${S}.${t}`)).rejects.toThrow(KEPT);
    }
  });

  it("keeps notes as posted (0.4)", async () => {
    await expect(sql.unsafe(`update ${S}.notes set text = 'x'`)).rejects.toThrow(KEPT);
    await expect(sql.unsafe(`delete from ${S}.notes`)).rejects.toThrow(KEPT);
  });

  it("lets the app add jobs and mark them, but not change what a job does or remove one", async () => {
    await sql.unsafe(`insert into ${S}.jobs (kind, payload, status, created_at) values ('probe', '{}', 'done', now())`);
    await expect(sql.unsafe(`update ${S}.jobs set payload = '{}'`)).rejects.toThrow(KEPT);
    await expect(sql.unsafe(`update ${S}.jobs set kind = 'x'`)).rejects.toThrow(KEPT);
    await expect(sql.unsafe(`delete from ${S}.jobs`)).rejects.toThrow(KEPT);
    const marked = await sql.unsafe(`update ${S}.jobs set status = 'done'`);
    expect(marked.count).toBeGreaterThan(0);
  });
});

describe("chats are private to their author", () => {
  it("keeps chats and the AI log from being deleted, and the AI log as written", async () => {
    for (const t of ["plans", "messages", "chats", "ai_calls"]) await expect(sql.unsafe(`delete from ${S}.${t}`)).rejects.toThrow(KEPT);
    await expect(sql.unsafe(`update ${S}.ai_calls set passed = false`)).rejects.toThrow(KEPT);
  });
});
