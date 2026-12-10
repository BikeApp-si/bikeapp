import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { enqueue } from "./queue.ts";
import { failInterrupted, register, runQueued } from "./run.ts";

// The app adds jobs in its own transaction; the worker runs them in order and marks each done or failed. A job the
// transaction rolled back never runs. (Bike 1's server/jobs/run.test.ts, over a company's own jobs table.)
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-jobs";
const S = schemaFor(COMPANY);
const ADA = "00000000-0000-4000-8000-0000000000e1";
const ran: string[] = [];

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada", email: "ada@j.dev", admin: true }]);
  register<{ say: string }>("ontology", async (p, job) => {
    expect(job.company).toBe(COMPANY);
    if (p.say === "boom") throw new Error("boom");
    ran.push(p.say);
  });
});

const add = (say: string) => sql.begin((tx) => enqueue(tx, COMPANY, ADA, "ontology", { say }));
const statuses = () => sql.unsafe<{ status: string; error: string | null; person: string | null }[]>(`select status, error, person from ${S}.jobs order by created_at, seq`);

describe("jobs", () => {
  it("runs queued jobs oldest first and marks them", async () => {
    await add("one");
    await add("boom");
    await add("two");
    expect(await runQueued(sql, COMPANY)).toBe(3);
    expect(ran).toEqual(["one", "two"]);
    const s = await statuses();
    expect(s.map((j) => j.status)).toEqual(["done", "failed", "done"]);
    expect(s[1]!.error).toBe("boom");
    expect(s[0]!.person).toBe(ADA);
    expect(await runQueued(sql, COMPANY)).toBe(0);
  });

  it("never runs a job whose transaction was rolled back", async () => {
    await sql
      .begin(async (tx) => {
        await enqueue(tx, COMPANY, ADA, "ontology", { say: "never" });
        throw new Error("rolled back");
      })
      .catch(() => {});
    expect(await runQueued(sql, COMPANY)).toBe(0);
    expect(ran).not.toContain("never");
  });

  it("marks jobs a stopped worker left running as failed", async () => {
    const id = await add("left");
    await sql.unsafe(`update ${S}.jobs set status = 'running' where id = $1`, [id]);
    await failInterrupted(sql, COMPANY);
    const [j] = await sql.unsafe<{ status: string }[]>(`select status from ${S}.jobs where id = $1`, [id]);
    expect(j!.status).toBe("failed");
  });

  // Freewheel's own (Dec 10): a deploy that stopped a build left it stopped for good; a build keeps each app as it is
  // made, so it is queued again and goes on.
  it("queues a build a stopped worker left running again, and fails the rest", async () => {
    const [build, other] = await sql.begin(async (tx) => [await enqueue(tx, COMPANY, null, "build", {}), await enqueue(tx, COMPANY, null, "other", {})]);
    await sql.unsafe(`update ${S}.jobs set status = 'running', started_at = now() where id in ($1, $2)`, [build, other]);
    await failInterrupted(sql, COMPANY);
    const rows = await sql.unsafe<{ id: string; status: string; started_at: Date | null }[]>(`select id, status, started_at from ${S}.jobs where id in ($1, $2)`, [build, other]);
    expect(rows.find((r) => r.id === build)).toMatchObject({ status: "queued", started_at: null });
    expect(rows.find((r) => r.id === other)!.status).toBe("failed");
    await sql.unsafe(`delete from ${S}.jobs where id in ($1, $2)`, [build, other]).catch(() => sql.unsafe(`update ${S}.jobs set status = 'failed' where id = $1`, [build]));
  });

  // Freewheel's own: a kind nobody registered fails with Bike 1's words, and two workers never run one job twice.
  it("fails a job no runner takes, and runs each job once when two workers look at once", async () => {
    await sql.begin((tx) => enqueue(tx, COMPANY, null, "unknown", {}));
    expect(await runQueued(sql, COMPANY)).toBe(1);
    expect((await statuses()).at(-1)).toMatchObject({ status: "failed", error: "No runner for unknown", person: null });
    ran.length = 0;
    for (const say of ["a", "b", "c", "d"]) await add(say);
    const [x, y] = await Promise.all([runQueued(sql, COMPANY), runQueued(sql, COMPANY)]);
    expect(x + y).toBe(4);
    expect([...ran].sort()).toEqual(["a", "b", "c", "d"]);
  });
});
