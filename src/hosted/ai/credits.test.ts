import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { useAiEdition } from "../../ai/edition.ts";
import { logCall } from "../../ai/log.ts";
import { connect } from "../../db.ts";
import { resetAuth } from "../../auth/test-helpers.ts";
import { installApp } from "../../kernel/company.ts";
import { createCompany } from "../../kernel/directory.ts";
import { eventsOf } from "../../kernel/events.ts";
import { schemaFor } from "../../tables/apply.ts";
import { aiTasks, allowanceFor, creditsOf, creditsView, hostedAi, periodOf, unlimited, type Plan } from "./credits.ts";
import { grantCredits, markPaid, setPlan } from "./credit-admin.ts";

// AI credits (Bike 1's hosted/ai/credits.test.ts, P1): a plan's months run from its start; 5,000 in the first, 2,500
// after; the trial 1,000 for 30 days; Enterprise its agreed number; top-ups count in their month; nothing rolls over.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
beforeAll(async () => {
  await resetAuth(sql, "tcred");
  useAiEdition(hostedAi);
});
afterAll(async () => {
  useAiEdition(null);
  await sql.end();
});

const d = (s: string) => new Date(`${s}T12:00:00Z`);
const business = (start: string): Plan => ({ plan: "business", startedAt: d(start), monthlyCredits: null, paid: true, trialEndsAt: null });
let n = 0;
const newCompany = async (admin: string) => {
  const address = `tcred${Date.now().toString(36)}${n++}`;
  const co = await createCompany(sql, { address, name: "Plan Co", timeZone: "UTC", admin: { name: admin, email: `${admin.toLowerCase()}@${address}.dev` } });
  return { ...co, email: `${admin.toLowerCase()}@${address}.dev` };
};

describe("a plan's months", () => {
  it("run from the day the plan started: 5,000 in the first, 2,500 in each after", () => {
    const p = business("2026-11-05");
    const first = periodOf(p, d("2026-11-20"));
    expect(first).toMatchObject({ n: 1, start: d("2026-11-05"), end: d("2026-12-05") });
    expect(allowanceFor(p, first)).toBe(5000);
    const second = periodOf(p, d("2026-12-05"));
    expect(second).toMatchObject({ n: 2, start: d("2026-12-05"), end: d("2027-01-05") });
    expect(allowanceFor(p, second)).toBe(2500);
    expect(periodOf(p, d("2027-03-04")).n).toBe(4);
  });

  it("started on the 31st, end on the last day of a shorter month", () => {
    const p = business("2027-01-31");
    expect(periodOf(p, d("2027-02-15"))).toMatchObject({ n: 1, end: d("2027-02-28") });
    expect(periodOf(p, d("2027-03-01"))).toMatchObject({ n: 2, start: d("2027-02-28"), end: d("2027-03-31") });
  });

  it("give Business's free trial 1,000 credits for its 30 days, and Enterprise its agreed number", () => {
    const trial: Plan = { plan: "business", startedAt: d("2026-11-01"), monthlyCredits: null, paid: false, trialEndsAt: d("2026-12-01") };
    expect(periodOf(trial, d("2026-11-10"))).toMatchObject({ n: 0, start: d("2026-11-01"), end: d("2026-12-01") });
    expect(allowanceFor(trial, periodOf(trial, d("2026-11-10")))).toBe(1000);
    const ent: Plan = { plan: "enterprise", startedAt: d("2026-11-01"), monthlyCredits: 20000, paid: true, trialEndsAt: null };
    expect(allowanceFor(ent, periodOf(ent, d("2027-02-10")))).toBe(20000);
  });

  it("are never unlimited in production", () => {
    expect(unlimited({ AI_CREDITS_UNLIMITED: "1", NODE_ENV: "development" })).toBe(true);
    expect(unlimited({ AI_CREDITS_UNLIMITED: "1", NODE_ENV: "production" })).toBe(false);
    expect(unlimited({})).toBe(false);
  });
});

describe("the Bike team's command", () => {
  it("a new company is on Business's free trial; paid, its first month has 5,000; Audit entries for each", async () => {
    const co = await newCompany("Pia");
    const sub = co.address;
    expect(await creditsOf(sql, sub)).toMatchObject({ plan: "business", onTrial: true, allowance: 1000, left: 1000 });
    await markPaid(sql, sub, "wade");
    expect(await creditsOf(sql, sub)).toMatchObject({ plan: "business", onTrial: false, allowance: 5000, used: 0, left: 5000 });
    await expect(markPaid(sql, sub, "wade")).rejects.toThrow("is paid already");
    await grantCredits(sql, sub, 1000, "wade", "agreed in writing");
    expect((await creditsOf(sql, sub)).left).toBe(6000);
    await setPlan(sql, sub, "education", "wade");
    expect((await creditsOf(sql, sub)).plan).toBe("education");
    const audit = (await eventsOf(sql, sub)).filter((e) => e.details.by === "Bike team");
    expect(audit.map((a) => [a.event, a.details.name])).toEqual([["billing.paid", "wade"], ["credits.granted", "wade"], ["billing.plan_set", "wade"]]);
    await expect(setPlan(sql, sub, "enterprise", "wade")).rejects.toThrow("Enterprise needs its monthly credits.");
    await expect(grantCredits(sql, "nowhere", 10, "wade")).rejects.toThrow("No company at nowhere.");
  });
});

describe("the tasks the credits went on", () => {
  const usage = { tokensIn: 2000, tokensOut: 1000, cacheRead: 0, cacheWrite: 0 };
  const call = (prompt: string) => ({ prompt, version: 1, model: "claude-sonnet-5-5", usage, ms: 5, attempt: 1, passed: true });

  it("groups calls into tasks, newest first, adding up to what was used; admins only", async () => {
    const co = await newCompany("Tara");
    await markPaid(sql, co.address, "test");
    // Two AI steps on one day for nobody, and one filter in words by Tara: two tasks.
    await logCall({ sql, company: co.address, person: null }, call("ai-step"));
    await logCall({ sql, company: co.address, person: null }, call("ai-step"));
    await logCall({ sql, company: co.address, person: co.personId }, call("filter-words"));
    const tasks = await aiTasks(sql, co.address, co.personId);
    const view = await creditsView(sql, co.address, co.personId);
    expect(tasks.map((t) => [t.kind, t.title, t.who, t.href])).toEqual(
      expect.arrayContaining([["AI steps", "AI steps (2)", "Bike", null], ["Finding rows", "Found rows in plain words", "Tara", null]]),
    );
    expect(tasks.reduce((n, t) => n + t.credits, 0)).toBe(view.used);
    // An employee is refused.
    const eli = "00000000-0000-4000-8000-0000000000f9";
    await sql.unsafe(`insert into "${schemaFor(co.address)}".people (id, name, email) values ($1, 'Eli', $2)`, [eli, `eli@${co.address}.dev`]);
    await expect(aiTasks(sql, co.address, eli)).rejects.toThrow();
  });

  it("names a task without a chat by what it was, not \"Other AI\" (#15)", async () => {
    const co = await newCompany("Tara");
    await markPaid(sql, co.address, "test");
    for (const [id, name] of [["leave", "Leave"], ["jobs", "Jobs"]] as const) await installApp(sql, co.address, { key: id, id, file: { ...contractsFile([co.personId]), name } }, co.personId);
    const as = (app: string | null) => ({ sql, company: co.address, person: co.personId, app });
    await logCall(as("leave"), call("tutorial-writer"));
    await logCall(as("jobs"), call("tutorial-writer"));
    await logCall(as("leave"), call("import-mapping"));
    await logCall(as(null), call("ontology-writer"));
    await logCall(as(null), call("coherence-check"));
    await logCall(as(null), call("a-prompt-bike-doesnt-know"));
    const tasks = await aiTasks(sql, co.address, co.personId);
    expect(tasks.map((t) => t.title).sort()).toEqual(["How to use Jobs", "How to use Leave", "Import into Leave", "Ontology page", "Other AI"]);
  });
});
