// Bike 1's tests/seed.test.ts on Freewheel: Fernwood Labs as Bike 1's seed leaves it (test/fernwood-seeded.ts replays
// the seed's recorded writes), then its 18 AI steps answered from Bike 1's recordings. The versions, rows, waits and
// screens the Step 6–8 screens show, and safe to run twice.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useProvider } from "../src/ai/gateway.ts";
import { runAiStep } from "../src/ai-step/run.ts";
import type { CapabilityFile } from "../src/appfile/file.ts";
import { validateFile } from "../src/appfile/validate.ts";
import { connect } from "../src/db.ts";
import { auditLog } from "../src/kernel/audit.ts";
import { doItYourself } from "../src/kernel/do-it-yourself.ts";
import { queueMorningEmails } from "../src/kernel/morning.ts";
import { rolesHeld } from "../src/kernel/people-list.ts";
import { proposalsFor } from "../src/kernel/proposals.ts";
import { appsFor, asPerson, listRows, movesFor } from "../src/kernel/reads.ts";
import { getSettings } from "../src/kernel/settings.ts";
import { sheetOf } from "../src/kernel/setup.ts";
import { stepColumn } from "../src/kernel/steps.ts";
import { reasonFor, waitingCounts, waitingFor, waitingRowIds } from "../src/kernel/waiting.ts";
import { itemLine, morningEmail } from "../src/mail/templates/morning.ts";
import { schemaFor } from "../src/tables/apply.ts";
import { q } from "../src/tables/ddl.ts";
import { bike1Recordings, HAS_BIKE1 } from "./bike1-recordings.ts";
import { seedFernwood as fernwoodBeforeStep5 } from "./fernwood-db.ts";
import { seedFernwood } from "./fernwood-seeded.ts";

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-seed";
const S = q(schemaFor(C));
const at = new Date("2026-10-27T15:00:00Z");
let ids: Map<string, string>;
const caps = new Map<string, string>();

// The seed, then its queued AI steps (8h's suggested categories) answered as Bike 1's recordings answered them.
async function seed() {
  ({ ids } = await seedFernwood(sql, C));
  if (HAS_BIKE1) for (const s of await sql.unsafe<{ id: string }[]>(`select id from ${S}.ai_steps where status = 'queued'`)) await runAiStep(sql, C, s.id, () => at);
}

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  useProvider(bike1Recordings(["ai-step"]));
  await seed();
  for (const a of await sql.unsafe<{ id: string; name: string }[]>(`select a.id, v.file->>'name' as name from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)) caps.set(a.name, a.id);
}, 120_000);
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

type Listed = { id: string; data: Record<string, unknown>; stepId: unknown };
const as = <T>(name: string, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(sql, C, ids.get(name)!, at, fn);
const list = (name: string, cap: string, sheet: string): Promise<Listed[]> =>
  as(name, async (call) => {
    const app = call.setup.apps.find((a) => a.id === caps.get(cap))!;
    const col = stepColumn(sheetOf(app, sheet));
    return (await listRows(call, app.id, sheet)).map((r) => ({ id: r.id, data: r.data, stepId: col ? r.data[col.id] : null }));
  });
const moves = (name: string, cap: string, sheet: string, rowId: string) =>
  as(name, async (call) => {
    const app = call.setup.apps.find((a) => a.id === caps.get(cap))!;
    const s = sheetOf(app, sheet);
    const row = (await listRows(call, app.id, sheet)).find((r) => r.id === rowId)!;
    return (await movesFor(call, app, s, row)).map((m) => ({ id: m.id, name: m.name }));
  });
const ctx = (name: string) => ({ company: C, person: ids.get(name)!, way: "screen" as const, today: "2026-10-27", now: at });

describe("the Fernwood seed", () => {
  it("has the six capabilities, each file valid, at the versions the screens show", async () => {
    const apps = await sql.unsafe<{ id: string; version: number; file: CapabilityFile }[]>(`select a.id, a.version, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`);
    const versions = Object.fromEntries(apps.map((a) => [a.file.name, a.version]));
    // Freewheel numbers an app's versions by its own saves; Bike 1's recording holds Customer contracts' v1, v2 and
    // v4 (its v3 was a step of the same change), so it is at 3 here where Bike 1 says 4.
    expect(versions).toEqual({ Hiring: 3, Onboarding: 1, "Time off": 1, Spend: 1, "Tools and budgets": 1, "Customer contracts": 3 });
    const people = new Set((await sql.unsafe<{ id: string }[]>(`select id from ${S}.people`)).map((p) => p.id));
    for (const f of apps) {
      const others = new Map(apps.filter((o) => o.id !== f.id).map((o) => [o.id, o.file]));
      expect(validateFile(f.file, { selfId: f.id, others, people })).toMatchObject({ ok: true });
    }
    // 9a: v1 of Customer contracts had 1 sheet; 6a: "Created Aug 12 from your message".
    const [v1] = await sql.unsafe<{ file: CapabilityFile; created_at: Date }[]>(`select file, created_at from ${S}.app_versions where app = $1 order by version limit 1`, [caps.get("Customer contracts")!]);
    expect(v1!.file.sheets).toHaveLength(1);
    expect(v1!.created_at.toISOString().slice(0, 10)).toBe("2026-08-12");
  });

  it.skipIf(!HAS_BIKE1)("has 8h's 18 suggested categories waiting on Lena, from the recorded AI step answers", async () => {
    const found = await proposalsFor(sql, ctx("lena"), caps.get("Spend")!);
    expect(found).toHaveLength(18);
    expect(found.every((p) => p.column === "Category" && p.reason.length > 0)).toBe(true);
    expect(await proposalsFor(sql, ctx("wade"), caps.get("Spend")!)).toEqual([]);
    // Lena still waits on the same 18 rows (Waiting on me counts rows).
    expect((await waitingFor(sql, C, ids.get("lena")!, { app: caps.get("Spend")!, at })).length).toBe(18);
  });

  it("is safe to run again", async () => {
    const count = async () => {
      const [n] = await sql.unsafe<{ apps: number; people: number }[]>(`select (select count(*)::int from ${S}.apps) as apps, (select count(*)::int from ${S}.people) as people`);
      const tables = await sql.unsafe<{ table_name: string }[]>(`select table_name from information_schema.tables where table_schema = $1 and table_name like 'a%\\_\\_%'`, [schemaFor(C)]);
      let rows = 0;
      for (const t of tables) rows += (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from ${S}.${q(t.table_name)}`))[0]!.n;
      return [n!.apps, rows, n!.people];
    };
    const before = await count();
    await seed();
    expect(await count()).toEqual(before);
  }, 120_000);

  it("Customer contracts: 12 contracts, 4 renewals, 18 contacts; Rita owns 6 (8c)", async () => {
    const contracts = await list("wade", "Customer contracts", "contracts");
    expect(contracts).toHaveLength(12);
    expect(contracts.reduce((n, r) => n + Number(r.data.value), 0)).toBe(29_640_000); // 6a: Sum $296,400
    // Northwind came in at Renewal due; the 60-day rule moved Acme Health, Orbit Health and Brightline on Oct 22.
    expect(contracts.filter((r) => r.stepId === "renewal_due").map((r) => r.data.customer)).toEqual(["Northwind", "Acme Health", "Orbit Health", "Brightline"]);
    expect(await list("wade", "Customer contracts", "renewals")).toHaveLength(4);
    expect(await list("wade", "Customer contracts", "contacts")).toHaveLength(18);
    const rita = (await list("rita", "Customer contracts", "contracts")).map((r) => r.data.customer as string);
    expect(rita.sort()).toEqual(["Fieldstone", "Kova", "Orbit Health", "Pinecone Labs", "Quill Media", "Sable Analytics"]);
    const northwind = contracts.find((r) => r.data.customer === "Northwind")!;
    expect(northwind.data).toMatchObject({ notice_date: "2026-10-15" }); // 7a: notice date Oct 15
  });

  it("Hiring: Priya sees her 9 candidates (8d), Sam Okafor at Offer, 5 already Hired", async () => {
    const priya = await list("priya", "Hiring", "candidates");
    expect(priya.map((r) => r.data.name as string).sort()).toEqual(
      ["Eli Brooks", "Grace Kim", "Hannah Cole", "Jordan Lee", "Lucy Ward", "Ravi Menon", "Sam Okafor", "Sofia Park", "Tom Weiss"],
    );
    expect(priya.find((r) => r.data.name === "Sam Okafor")).toMatchObject({ stepId: "offer", data: { offer: 16_800_000 } });
    expect(priya.find((r) => r.data.name === "Hannah Cole")).toMatchObject({ stepId: "screen", data: { referred_by: ids.get("maya") } });
    const all = await list("wade", "Hiring", "candidates");
    // 6h's 5 Hired. Bike 1's seed adds Ana Ruiz, hired before Bike, from its report history (an import of history,
    // which the replay skips), as Step 6's Playwright copy of Fernwood does.
    expect(all.filter((r) => r.stepId === "hired").map((r) => r.data.name)).toEqual(["Leo Grant", "Mei Chen", "Nina Park", "Aisha Khan", "Jon Bell"]);
  });

  it("Time off: Maya's 4 requests (8a), Priya's team's 7 (X1)", async () => {
    const maya = await list("maya", "Time off", "requests");
    expect(maya.map((r) => [r.data.from, r.data.days, r.stepId])).toEqual([
      ["2026-12-28", 4, "submitted"],
      ["2026-10-15", 2, "approved"],
      ["2026-08-04", 5, "taken"],
      ["2026-06-02", 1, "taken"],
    ]);
    expect(await list("priya", "Time off", "requests")).toHaveLength(7);
    expect((await list("maya", "Time off", "balances"))[0]!.data).toMatchObject({ allowance: 20, used: 8, left: 12 });
  });

  it("Spend: Maya sees her 5 expenses (8b); Lena sees all, with 18 that have no category (8h)", async () => {
    expect((await list("maya", "Spend", "expenses")).map((r) => r.data.what)).toEqual(["Taxi to SFO", "Seattle trip", "Keyboard", "Conference books", "Team lunch"]);
    const lena = await list("lena", "Spend", "expenses");
    expect(lena.filter((r) => !r.data.category)).toHaveLength(18);
    // 8b: the taxi needs a receipt, which only Maya can move on; Lena's 18 (8h) are the ones at Submitted.
    expect(lena.find((r) => r.data.what === "Taxi to SFO")!.stepId).toBe("needs_receipt");
    expect(lena.filter((r) => r.stepId === "submitted")).toHaveLength(18);
    const taxi = lena.find((r) => r.data.what === "Taxi to SFO")!.id;
    expect(await moves("lena", "Spend", "expenses", taxi)).toEqual([]);
    expect((await moves("maya", "Spend", "expenses", taxi)).map((m) => m.id)).toEqual(["submitted"]); // not Rejected: that's a decision on her own expense
  });

  it("Onboarding: Ana Ruiz's plan, 4 of 6 tasks done, Maya her buddy", async () => {
    const tasks = await list("maya", "Onboarding", "tasks");
    expect(tasks).toHaveLength(6);
    expect(tasks.filter((r) => r.stepId === "done")).toHaveLength(4);
  });

  it("each person sees the capabilities in their sidebar on the screens", async () => {
    const sidebar = (name: string) => as(name, async (call) => (await appsFor(call)).map((a) => a.file.name));
    expect(await sidebar("wade")).toEqual(["Hiring", "Onboarding", "Time off", "Spend", "Tools and budgets", "Customer contracts"]); // 6b
    expect(await sidebar("maya")).toEqual(["Hiring", "Onboarding", "Time off", "Spend"]); // 8a
    expect(await sidebar("priya")).toEqual(["Hiring", "Onboarding", "Time off", "Spend"]); // 8d
    expect(await sidebar("rita")).toEqual(["Time off", "Spend", "Customer contracts"]); // 8c
  });
});

describe("the Fernwood seed on the M3 screens", () => {
  it("Do it yourself: Maya's three (3a1) and Wade's nine (12a)", async () => {
    const maya = await as("maya", (call) => doItYourself(call, at));
    expect(maya.map((a) => [a.label, a.app?.file.name])).toEqual([
      ["Add an expense", "Spend"],
      ["Request time off", "Time off"],
      ["Request a purchase", "Spend"],
    ]);
    const wade = await as("wade", (call) => doItYourself(call, at));
    expect(wade).toHaveLength(9);
    expect(wade.map((a) => a.label).sort()).toEqual(
      ["Add a person", "Add a tool", "Add an expense", "New contract", "Open a role", "Plan a starter’s first week", "Request a purchase", "Request time off", "Set a budget"],
    );
  });

  it("Wade (Owner) and Lena are the admins (9b)", async () => {
    const s = await getSettings(sql, C, ids.get("wade")!);
    expect(s.admins.map((a) => [a.name, a.owner])).toEqual([["Wade Wilson", true], ["Lena Ortiz", false]]);
  });
});

describe("7g roles", () => {
  it("lists what Maya holds, without the roles that give her nothing", async () => {
    const roles = await as("wade", (call) => rolesHeld(call, ids.get("maya")!));
    expect(roles).toContain("Requesters in Spend");
    expect(roles).toContain("Buddies in Onboarding");
    expect(roles).not.toContain("Managers in Time off");
    expect(roles).not.toContain("Everyone (holidays) in Time off");
    // Asked by Maya, Wade's roles leave out Customer contracts, which she can't see.
    const wade = await as("maya", (call) => rolesHeld(call, ids.get("wade")!));
    expect(wade.some((r) => r.endsWith("in Customer contracts"))).toBe(false);
    expect((await as("lena", (call) => rolesHeld(call, ids.get("wade")!))).some((r) => r.endsWith("in Customer contracts"))).toBe(true);
  });
});

describe("the Fernwood rules, replayed to 06:00 on Oct 27 (M4)", () => {
  const waiting = (name: string) => waitingFor(sql, C, ids.get(name)!, { at });
  const counts = async (name: string) => {
    const byId = await waitingCounts(sql, C, ids.get(name)!);
    return Object.fromEntries([...caps].filter(([, id]) => byId[id]).map(([n, id]) => [n, byId[id]]));
  };

  it("Priya: Hiring 2 and Time off 1 (8d, 8e, X1)", async () => {
    expect(await counts("priya")).toEqual({ Hiring: 2, "Time off": 1 });
    expect((await waiting("priya")).map((i) => [i.appName, i.title, i.step ?? i.rowName, i.label])).toEqual([
      ["Hiring", "Sam Okafor", "Offer", "Send the offer"],
      ["Time off", "Maya Chen", "Submitted", "Approve or decline"],
      ["Hiring", "Tom Weiss", "Interview", "Your scorecard"],
    ]);
  });

  it("everyone else, as plan.md lists them", async () => {
    expect(await counts("maya")).toEqual({ Spend: 1 });
    expect(await counts("lena")).toEqual({ Spend: 18 });
    expect(await counts("rita")).toEqual({ "Customer contracts": 1 });
    expect(await counts("krishna")).toEqual({ "Customer contracts": 3 });
    expect(await counts("omar")).toEqual({ Hiring: 1 });
    expect(await counts("wade")).toEqual({});
    expect((await waiting("rita")).map((i) => i.title)).toEqual(["Orbit Health"]);
    expect((await waiting("krishna")).map((i) => i.title)).toEqual(["Northwind", "Acme Health", "Brightline"]);
  });

  it("Priya's morning email lists the same 3 items (8i)", async () => {
    const when = new Date("2026-10-27T12:00:00Z"); // 07:00 in Chicago
    await sql.unsafe(`delete from ${S}.morning_emails`);
    await sql.unsafe(`delete from ${S}.outbox where kind = 'morning'`);
    await queueMorningEmails(sql, C, when);
    const [mail] = await sql.unsafe<{ payload: { date: string; items: Parameters<typeof itemLine>[0][] } }[]>(`select payload from ${S}.outbox where person = $1 and kind = 'morning'`, [ids.get("priya")!]);
    const email = morningEmail({ ...mail!.payload, to: "priya@fernwood.dev", firstName: "Priya", company: "Fernwood Labs", address: "fernwood", mark: "" });
    expect(email.subject).toBe("3 things wait on you at Fernwood Labs");
    expect(mail!.payload.items.map((i) => [i.appName, i.title, itemLine(i, "2026-10-27")])).toEqual([
      ["Hiring", "Sam Okafor", "Offer · send the offer"],
      ["Time off", "Maya Chen", "Submitted · approve or decline"],
      ["Hiring", "Tom Weiss", "Interview · your scorecard, due today"],
    ]);
    await sql.unsafe(`delete from ${S}.morning_emails`);
    await sql.unsafe(`delete from ${S}.outbox where kind = 'morning'`);
  });

  it("dates every rule run when it would really have happened (9a's Acme move is the rule's, Oct 22 06:00)", async () => {
    // Freewheel keeps each rule run in its change set (rule_runs, one per row, in the order run), and the Audit log is a
    // view of them: one entry for what the rule changed, named as the rule's.
    const ran = await sql.unsafe<{ at: Date; row: string }[]>(
      `select cs.at, c.customer as row from ${S}.rule_runs r join ${S}.change_sets cs on cs.id = r.change_set join ${S}.${q("a6__contracts")} c on c.__id = r.row_id where r.rule = 'remind_owner' order by cs.seq, r.n`,
    );
    const log = await as("wade", (call) => auditLog(call, { who: "rule:remind_owner", limit: 1000 }));
    expect(log.entries.map((e) => [e.at.toISOString(), e.text])).toContainEqual(["2026-10-22T11:00:00.000Z", "Contracts · 3 rows (Acme Health, Orbit Health, Brightline)"]);
    expect(ran.map((e) => [e.at.toISOString(), e.row])).toEqual([
      ["2026-10-22T11:00:00.000Z", "Northwind"],
      ["2026-10-22T11:00:00.000Z", "Acme Health"],
      ["2026-10-22T11:00:00.000Z", "Orbit Health"],
      ["2026-10-22T11:00:00.000Z", "Brightline"],
    ]);
  });

  it("Leo Grant's hire started his Onboarding plan with name, start date and manager (9a)", async () => {
    const plans = await list("wade", "Onboarding", "plans");
    expect(plans.find((p) => p.data.name === "Leo Grant")!.data).toMatchObject({ start_date: "2026-11-10", manager: ids.get("dev") });
  });

  it("Waiting on me in Priya's Hiring table is Tom (through his interview) and Sam (8e); X1's reason", async () => {
    const rowIds = await waitingRowIds(sql, C, ids.get("priya")!, caps.get("Hiring")!, "candidates", at);
    const named = (await list("priya", "Hiring", "candidates")).filter((r) => rowIds.includes(r.id)).map((r) => r.data.name as string);
    expect(named.sort()).toEqual(["Sam Okafor", "Tom Weiss"]);
    const [dec] = (await list("priya", "Time off", "requests")).filter((r) => r.stepId === "submitted");
    expect(await reasonFor(sql, C, ids.get("priya")!, caps.get("Time off")!, dec!.id)).toBe(
      "Waiting on you because you are Maya’s manager. Rule: “Requests go to the person’s manager.” Maya and Lena are emailed when you decide.",
    );
  });
});

describe("Fernwood before Step 5", () => {
  it("has Fernwood's people and admins and its five capabilities, without Customer contracts", async () => {
    const co = "t-seed-new";
    await fernwoodBeforeStep5(sql, co, { contracts: false });
    const s = q(schemaFor(co));
    const names = (await sql.unsafe<{ name: string }[]>(`select v.file->>'name' as name from ${s}.apps a join ${s}.app_versions v on v.app = a.id and v.version = a.version order by a.position`)).map((c) => c.name);
    expect(names).toEqual(["Hiring", "Onboarding", "Time off", "Spend", "Tools and budgets"]);
    const team = await sql.unsafe<{ email: string; admin: boolean }[]>(`select email, admin from ${s}.people`);
    expect(team).toHaveLength(14);
    expect(team.filter((p) => p.admin).map((p) => p.email).sort()).toEqual(["lena@fernwood.dev", "wade@fernwood.dev"]);
  });
});
