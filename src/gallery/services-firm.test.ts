import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { runDateRules } from "../kernel/dates.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { addSet, previewSet } from "./add.ts";
import { checkSet } from "./check.ts";
import { loadSet } from "./format.ts";
import { at, testCompany, type TestCompany } from "./test-company.ts";

// G4 · Bike 1's server/kernel/gallery/services-firm.test.ts: the professional services set (gallery/services-firm),
// added to a test company and run through a firm's days in the kernel: a contract comes up for renewal, time is logged
// at the rate in force on its day and approved by the person's manager into the project's budget, an overrun tells the
// partner, expenses and purchases wait on finance and the partner, a hire starts onboarding, and people see only their
// own time. Ada is the partner, Rita operations, Omar finance, Priya a project manager (and Maya's and Omar's
// manager); Maya is a consultant.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const set = () => loadSet(path.join(import.meta.dirname, "..", "..", "gallery/services-firm"));
const APPS = ["clients", "projects", "timesheets", "spend", "onboarding", "hiring", "time_off"];
type K = TestCompany;
const slots = (k: K) => ({ partner: [k.id.ada], operations: [k.id.rita], finance: [k.id.omar], project_managers: [k.id.priya] });

describe("the professional services set", () => {
  it("passes the set's check", () => {
    const r = checkSet(set());
    expect(r.ok ? [] : r.problems).toEqual([]);
  });

  it("can't add Timesheets without Projects, or Hiring without Onboarding", async () => {
    const k = await testCompany(sql, "t-firm-1");
    const p = await previewSet(sql, k.who(), set(), { apps: ["clients", "timesheets", "hiring"], slots: slots(k) });
    expect(p.problems).toContain("Timesheets needs Projects, so add them together.");
    expect(p.problems).toContain("Hiring needs Onboarding, so add them together.");
  });

  it("names its four slots, and adds no company rules", async () => {
    const k = await testCompany(sql, "t-firm-2");
    const p = await previewSet(sql, k.who(), set(), { apps: APPS, slots: slots(k) });
    expect(p.problems).toEqual([]);
    expect(p.slots.map((s) => s.name)).toEqual(["Partner", "Operations", "Finance", "Project managers"]);
    expect((p.alsoChanges ?? []).filter((c) => c.startsWith("Ontology › Company rules"))).toEqual([]);
  });
});

describe("a firm's days", () => {
  let k: K;
  let app: Record<string, string>;
  const ids: Record<string, string> = {};

  const mailTo = async (who: "ada" | "rita" | "priya") => sql.unsafe(`select 1 from ${q(schemaFor(k.company))}.outbox where person = $1`, [k.id[who]]);
  const waiting = async (who: "ada" | "rita" | "priya" | "omar", day: string) => (await k.waiting(who, day)).map((w) => [w.title, w.label]);
  const project = (day: string) => k.get("priya", app.projects!, "projects", ids.project!, day);
  const logTime = (who: "maya" | "omar", date: string, hours: number) => k.add(who, app.timesheets!, "time", { project: ids.project, date, hours, work: "Design and build" }, date);
  const move = (who: "maya" | "priya" | "omar" | "ada" | "rita", sheet: string, appKey: string, row: string, step: string, day: string) => k.move(who, app[appKey]!, sheet, row, step, day);

  beforeAll(async () => {
    k = await testCompany(sql, "t-firm-days");
    const added = await addSet(sql, k.who("ada", "2026-01-02"), set(), { apps: APPS, slots: slots(k) });
    app = Object.fromEntries(added.apps.map((a) => [a.key, a.id]));
    ids.client = (await k.add("rita", app.clients!, "clients", { name: "Northwind" }, "2026-01-02")).id;
    // €10,000 for the project; Maya at €100 an hour, €120 from July.
    ids.project = (await k.add("priya", app.projects!, "projects", { name: "Website rebuild", client: ids.client, budget: 1_000_000 }, "2026-01-05")).id;
    await move("priya", "projects", "projects", ids.project!, "active", "2026-01-05");
    for (const [from, rate] of [["2026-01-01", 10_000], ["2026-07-01", 12_000]] as const) await k.add("omar", app.timesheets!, "rates", { person: k.id.maya, from, rate }, "2026-01-02");
  }, 60_000);

  it("60 days before a contract's notice date, it waits on the client's account owner, and the partner hears 30 days on", async () => {
    // Renews a year after Jan 1, 2026, with 30 days' notice: Dec 2, 2026.
    const contract = await k.add("rita", app.clients!, "contracts", { client: ids.client, title: "Retainer 2026", kind: "retainer", value: 6_000_000, start: "2026-01-01" }, "2026-01-02");
    expect((await k.get("rita", app.clients!, "contracts", contract.id, "2026-01-02")).data).toMatchObject({ renews_on: "2027-01-01", notice_date: "2026-12-02" });
    for (const step of ["signed", "active"]) await move("rita", "contracts", "clients", contract.id, step, "2026-01-02");
    const tick = (day: string) => runDateRules(sql, k.company, at(day), { app: app.clients! });
    await tick("2026-10-03");
    expect((await k.get("rita", app.clients!, "contracts", contract.id, "2026-10-03")).data.status).toBe("renewal_due");
    expect(await waiting("rita", "2026-10-03")).toContainEqual(["Retainer 2026", "Decide on the renewal"]);
    const before = (await mailTo("ada")).length;
    await tick("2026-11-02");
    expect((await mailTo("ada")).length).toBe(before + 1);
  });

  it("time is valued at the rate in force on its day; the manager approves it into what the project has spent", async () => {
    const june = await logTime("maya", "2026-06-30", 8);
    const july = await logTime("maya", "2026-07-01", 8);
    const read = async (id: string) => (await k.get("maya", app.timesheets!, "time", id, "2026-07-03")).data;
    expect(await read(june.id).then((d) => [d.rate, d.value])).toEqual([10_000, 80_000]);
    expect(await read(july.id).then((d) => [d.rate, d.value])).toEqual([12_000, 96_000]);
    for (const t of [june, july]) await move("maya", "time", "timesheets", t.id, "submitted", "2026-07-03");
    // Maya can't approve her own time; Priya, her manager, is asked.
    await expect(move("maya", "time", "timesheets", june.id, "approved", "2026-07-03")).rejects.toThrow();
    expect((await waiting("priya", "2026-07-03")).filter(([, l]) => l === "Approve or reject")).toHaveLength(2);
    for (const t of [june, july]) await move("priya", "time", "timesheets", t.id, "approved", "2026-07-03");
    expect((await project("2026-07-03")).data).toMatchObject({ spent: 176_000, remaining: 824_000 });
    expect(await waiting("priya", "2026-07-03")).not.toContainEqual(expect.arrayContaining(["Approve or reject"]));
  });

  it("time without a rate is refused, and each person sees only their own time", async () => {
    await expect(logTime("omar", "2026-07-02", 4)).rejects.toThrow(/has a rate on this date/);
    await k.add("omar", app.timesheets!, "rates", { person: k.id.omar, from: "2026-01-01", rate: 9_000 }, "2026-07-02");
    await logTime("omar", "2026-07-02", 4);
    const who = async (name: "maya" | "omar" | "priya") => new Set((await k.list(name, app.timesheets!, "time", "2026-07-02")).map((r) => r.data.person));
    expect(await who("maya")).toEqual(new Set([k.id.maya]));
    expect(await who("priya")).toEqual(new Set([k.id.maya, k.id.omar]));
    // Rates are finance's: Maya sees none of them.
    expect(await k.list("maya", app.timesheets!, "rates", "2026-07-02")).toEqual([]);
  });

  it("an approved project expense counts toward the budget; finance approves it", async () => {
    const expense = await k.add("maya", app.spend!, "expenses", { what: "Train to the client", amount: 14_000, category: "travel", project: ids.project, billable: "yes" }, "2026-07-06");
    expect((await k.get("maya", app.spend!, "expenses", expense.id, "2026-07-06")).data.status).toBe("needs_receipt");
    await move("maya", "expenses", "spend", expense.id, "submitted", "2026-07-06");
    expect(await waiting("omar", "2026-07-06")).toContainEqual(["Train to the client", "Approve or reject"]);
    await move("omar", "expenses", "spend", expense.id, "approved", "2026-07-06");
    expect((await project("2026-07-06")).data).toMatchObject({ spent: 190_000, remaining: 810_000 });
  });

  it("a purchase waits on the partner", async () => {
    const p = await k.add("maya", app.spend!, "purchases", { what: "Stock photos", amount: 30_000, project: ids.project }, "2026-07-06");
    expect(await waiting("ada", "2026-07-06")).toContainEqual(["Stock photos", "Approve or reject"]);
    await move("ada", "purchases", "spend", p.id, "approved", "2026-07-07");
    expect((await project("2026-07-07")).data.spent).toBe(220_000);
  });

  it("the partner hears once when a project goes over its budget", async () => {
    const before = (await mailTo("ada")).length;
    // 70 hours at €120 over three days takes €2,200 spent to €10,600, over the €10,000 budget.
    for (const [date, hours] of [["2026-07-08", 24], ["2026-07-09", 24], ["2026-07-10", 22]] as const) {
      const t = await logTime("maya", date, hours);
      await move("maya", "time", "timesheets", t.id, "submitted", "2026-07-10");
      await move("priya", "time", "timesheets", t.id, "approved", "2026-07-10");
    }
    expect((await project("2026-07-10")).data).toMatchObject({ spent: 1_060_000, remaining: -60_000 });
    expect((await mailTo("ada")).length).toBe(before + 1);
    // Further time on a project already over doesn't tell the partner again.
    const more = await logTime("maya", "2026-07-13", 2);
    await move("maya", "time", "timesheets", more.id, "submitted", "2026-07-13");
    await move("priya", "time", "timesheets", more.id, "approved", "2026-07-13");
    expect((await mailTo("ada")).length).toBe(before + 1);
  });

  it("an offer above the band waits on the partner; a hire starts an onboarding plan with two tasks", async () => {
    const role = await k.add("rita", app.hiring!, "openings", { role: "Designer", hiring_manager: k.id.priya, salary_band: { from: 5_000_000, to: 6_000_000 } }, "2026-08-03");
    await move("rita", "openings", "hiring", role.id, "open", "2026-08-03");
    const cand = await k.add("rita", app.hiring!, "candidates", { name: "Lea Novak", opening: role.id, offer: 6_500_000, start_date: "2026-09-01" }, "2026-08-03");
    for (const step of ["screen", "interview", "offer"]) await move("rita", "candidates", "hiring", cand.id, step, "2026-08-10");
    expect(await waiting("ada", "2026-08-10")).toContainEqual(["Lea Novak", "Approve the offer"]);
    const offer = (await k.waiting("ada", "2026-08-11")).find((w) => w.label === "Approve the offer")!;
    await k.decide("ada", offer.app, offer.sheetId, offer.rowId, "approve", "2026-08-11");
    expect(await waiting("priya", "2026-08-11")).toContainEqual(["Lea Novak", "Send the offer"]);
    await move("rita", "candidates", "hiring", cand.id, "hired", "2026-08-12");
    const plans = await k.list("rita", app.onboarding!, "plans", "2026-08-12");
    expect(plans.map((p) => p.data)).toEqual([expect.objectContaining({ name: "Lea Novak", start_date: "2026-09-01", manager: k.id.priya })]);
    const tasks = await k.list("priya", app.onboarding!, "tasks", "2026-08-12");
    expect(tasks.map((t) => t.data.task)).toEqual(["Welcome and first-week plan", "Laptop and accounts ready"]);
    expect((await k.get("rita", app.hiring!, "openings", role.id, "2026-08-12")).data.status).toBe("filled");
  });

  it("time off waits on the person's manager", async () => {
    await k.add("maya", app.time_off!, "requests", { type: "vacation", from: "2026-08-17", to: "2026-08-21" }, "2026-08-03");
    expect(await waiting("priya", "2026-08-03")).toContainEqual(["Maya Chen", "Approve or decline"]);
  });
});
