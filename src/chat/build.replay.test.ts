import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bike1Recordings, HAS_BIKE1 } from "../../test/bike1-recordings.ts";
import { STEP4 } from "../../test/step4.ts";
import { useProvider } from "../ai/gateway.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { register, runQueued } from "../jobs/run.ts";
import { readChat, type Part, type Who } from "../kernel/chats.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { listHolidays } from "../kernel/holidays.ts";
import { asPerson, sheetTotals } from "../kernel/reads.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { answerBuild, runBuild, startBuild, type BuildJob } from "./build.ts";
import { runBuildRead, type BuildReadJob } from "./build-read.ts";
import { handBuildsTo, runDesign, type DesignJob } from "./design.ts";
import { saveFile } from "./files.ts";
import { send } from "./send.ts";

// Bike 1's server/chat/build.replay.test.ts. Step 4 replayed from the answers recorded on the synthetic pack: the
// message with the three files on a Fernwood with only its founder, the plan, Build all. Checks what the kernel did
// with the model's answers, never their wording: every table in the sheet it belongs to, People filled, the flagged
// page recorded.
//
// Its recordings name someone with a private surname, so they are read from Bike 1 in place (test/bike1-recordings.ts)
// rather than copied, and the test is skipped where Bike 1 isn't beside Freewheel. Every request is Bike 1's but the
// Ontology's: Freewheel counts teams down the manager chain (4 here) where Bike 1 counted the Team column (5), so its
// answer is Bike 1's recording with the same message (a stand-in; re-record with a real key later).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const COMPANY = "t-build-replay";
const S = q(schemaFor(COMPANY));
const WADE = "00000000-0000-4000-8000-0000000004c1";
const w: Who = { company: COMPANY, person: WADE };
const as = <T>(fn: (tx: import("postgres").TransactionSql, w: Who) => Promise<T>) => sql.begin((tx) => fn(tx, w)) as Promise<T>;
let chatId: string;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: WADE, name: "Wade Wilson", email: "wade@fernwood.dev", admin: true }], { timeZone: "America/Chicago" });
  await sql.unsafe(`update ${S}.company set name = 'Fernwood Labs'`);
  await sql.unsafe(`update ${S}.people set title = 'Founder', team = 'Leadership'`);
  register<DesignJob>("design", (p) => runDesign(sql, p));
  register<BuildReadJob>("build-read", (p) => runBuildRead(sql, p));
  register<BuildJob>("build", (p) => runBuild(sql, p));
  handBuildsTo(runBuildRead);
  useProvider(bike1Recordings(["ontology-writer@2"]));
}, 30_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

const last = async () => (await as((tx, w) => readChat(tx, w, chatId))).messages.at(-1)!;
const appNamed = async (name: string) => (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === name)!;
const countRows = (app: string, sheet: string) => asPerson(sql, COMPANY, WADE, new Date(), async (call) => (await sheetTotals(call, app, sheet)).count);

describe.skipIf(!HAS_BIKE1)("a build from the synthetic pack, replayed", () => {
  it("plans People and 6 capabilities", async () => {
    const ids: string[] = [];
    for (const f of STEP4.files) ids.push((await as((tx, w) => saveFile(tx, w, { name: path.basename(f), body: new Uint8Array(readFileSync(f)) }))).id);
    chatId = (await as((tx, w) => send(tx, w, null, STEP4.message, ids))).chatId;
    await runQueued(sql, COMPANY);
    const plan = await last();
    expect(plan.status).toBe("done");
    const table = plan.parts.find((p) => p.kind === "table") as Extract<Part, { kind: "table" }>;
    expect(table.rows).toHaveLength(7);
    expect(table.rows[0]![1]).toBe("People");
  }, 60_000);

  it("builds them all, each table in its own sheet", async () => {
    await as((tx, w) => startBuild(tx, w, chatId, "Build all"));
    await runQueued(sql, COMPANY);
    let done = await last();
    if (done.parts.some((p) => p.kind === "buttons")) {
      await as((tx, w) => answerBuild(tx, w, chatId, 0));
      await runQueued(sql, COMPANY);
      done = await last();
    }
    expect(done.status).toBe("done");
    expect(done.parts[0]).toMatchObject({ kind: "text", text: expect.stringContaining("3,214 of 3,214 rows imported") });
    expect(await sql.unsafe(`select id from ${S}.people`)).toHaveLength(14);

    // The candidates are in Hiring's Candidates sheet and nowhere else, whichever sheet comes first.
    const hiring = await appNamed("Hiring");
    const counts = Object.fromEntries(await Promise.all(hiring.file.sheets.map(async (s) => [s.name, await countRows(hiring.id, s.id)])));
    expect(counts).toEqual({ ...Object.fromEntries(hiring.file.sheets.map((s) => [s.name, 0])), Candidates: 46 });
    const spend = await appNamed("Spend");
    expect(await countRows(spend.id, spend.file.sheets.find((s) => s.name === "Expenses")!.id)).toBe(2890);

    // The 10 public holidays on page 13 of the policies are kept, and 4d says so.
    const holidays = await listHolidays(sql, COMPANY);
    expect(holidays).toHaveLength(10);
    expect(holidays.every((h) => h.file === "Fernwood policies.pdf" && h.page === 13)).toBe(true);
    expect(done.parts[0]).toMatchObject({ text: expect.stringContaining("I kept the 10 public holidays your policies list (p. 13).") });
    expect(done.parts[0]).toMatchObject({ text: expect.stringContaining("I’ve written the Ontology page from them.") });

    const flagged = await eventsOf(sql, COMPANY, { event: ["document.flagged"], chat: chatId });
    expect(flagged.map((f) => (f.details as { page: number }).page)).toEqual([24]);
  }, 120_000);
});
