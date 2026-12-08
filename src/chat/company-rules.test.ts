import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fernwoodFiles, fernwoodNames, fernwoodPerson } from "../../test/fernwood.ts";
import { connect } from "../db.ts";
import { runQueued } from "../jobs/run.ts";
import { addMessage, plansIn, readChat, type Who } from "../kernel/chats.ts";
import { installApps, setupCompany, type Person } from "../kernel/company.ts";
import { companyRules } from "../kernel/company-rules.ts";
import { renderCapabilityText } from "../kernel/customize/text.ts";
import { write, type Ctx } from "../kernel/write.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { applyCompanyFromChat, companyChatFor, registerCompanyRules, saveDraft, sendCompanyRules, type CompanyDraft } from "./company-rules.ts";

// The Company rules tab's chat (Bike 1's server/chat/company-rules.test.ts, 0.2 M14), replaying the answers Bike 1
// recorded for its tests/company.ts in order: the policy is previewed (where it applies, the last 90 days, a warning)
// and applied, and a big expense then waits on Lena; it is changed and applied; a vague message gets a question; it is
// removed. Maya can't use it, and a stale preview can't be applied. Fernwood is set up as Bike 1's seed has it (its
// people with their titles, its six apps), so each request is the one Bike 1 recorded; the rows the 90 days replay are
// added here.

const COMPANY = {
  policy: "Expenses and contracts over $10,000 need Lena's approval",
  change: "Make that $20,000 instead of $10,000",
  vague: "Big spending should be watched",
  remove: "Remove the rule about expenses and contracts needing Lena's approval",
};

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-chat-company-rules";
const NOW = new Date("2026-10-27T15:00:00Z");
const id = { wade: fernwoodPerson("Wade Wilson"), maya: fernwoodPerson("Maya Chen"), lena: fernwoodPerson("Lena Ortiz") };
const files = fernwoodFiles();
const spend = [...files].find(([, f]) => f.name === "Spend")![0];
const contracts = [...files].find(([, f]) => f.name === "Customer contracts")![0];
const as = (who: string, now = NOW): Who => ({ company: C, person: who, now });
const ctx = (who: string, now = NOW): Ctx => ({ company: C, person: who, way: "screen", today: now.toISOString().slice(0, 10), now });

// Bike 1's Fernwood people (seed/fernwood.ts) in the order it adds them, by first name, with their titles; their full
// names and ids come from the seed (test/fernwood.ts).
const TITLES: [string, string][] = [
  ["Wade", "Founder"],
  ["Priya", "Engineering lead"],
  ["Maya", "Backend engineer"],
  ["Omar", "Frontend engineer"],
  ["Kim", "Platform engineer"],
  ["Ana", "Senior backend engineer"],
  ["Dev", "Growth lead"],
  ["Rita", "Account manager"],
  ["Leo", "Sales executive"],
  ["Nina", "Marketing manager"],
  ["Krishna", "Operations"],
  ["Jon", "IT and office"],
  ["Aisha", "People partner"],
  ["Lena", "Accountant, part time"],
];
const fullName = (first: string) => [...fernwoodNames().values()].find((n) => n.split(" ")[0] === first)!;
const PEOPLE: [string, string, string][] = TITLES.map(([first, title]) => [fullName(first), first.toLowerCase(), title]);

async function say(text: string) {
  const out = await sendCompanyRules(sql, as(id.wade), text);
  await runQueued(sql, C);
  const last = (await readChat(sql, as(id.wade), out.chatId)).messages.at(-1)!;
  const plan = (await plansIn(sql, as(id.wade), out.chatId)).at(-1);
  return { chatId: out.chatId, last, plan };
}
async function apply(chatId: string, planId: string) {
  await applyCompanyFromChat(sql, as(id.wade), chatId, planId);
  await runQueued(sql, C);
  return (await readChat(sql, as(id.wade), chatId)).messages.at(-1)!;
}
const lenaWaits = () => sql.unsafe<{ rowId: string }[]>(`select row_id as "rowId" from ${q(schemaFor(C))}.waits where person = $1 and rule like 'company:%'`, [id.lena]);
const add = async (who: string, app: string, sheet: string, values: Record<string, unknown>, now = NOW) => (await write(sql, ctx(who, now), [{ kind: "add", app, sheet, values }])).rows[0]!;

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  registerCompanyRules(sql);
  const S = q(schemaFor(C));
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  const people: Person[] = PEOPLE.map(([name, mail]) => ({ id: fernwoodPerson(name), name, email: `${mail}@fernwood.dev`, admin: name === "Wade Wilson" }));
  await setupCompany(sql, C, people, { timeZone: "America/Chicago" });
  await sql.unsafe(`update ${S}.company set name = 'Fernwood Labs'`);
  for (const [name, , title] of PEOPLE) await sql.unsafe(`update ${S}.people set title = $2 where id = $1`, [fernwoodPerson(name), title]);
  await installApps(sql, C, [...files].map(([appId, file], i) => ({ key: `a${i + 1}`, id: appId, file })), id.wade, new Date("2026-08-12T09:00:00Z"));
  // The last 90 days: a big expense submitted and a big contract added, which the policy would have caught.
  const sept = new Date("2026-09-21T15:00:00Z");
  const expense = await add(id.maya, spend, "expenses", { what: "Team offsite venue", amount: 1_500_000, date: "2026-09-21" }, sept);
  await write(sql, ctx(id.maya, sept), [{ kind: "move", app: spend, sheet: "expenses", row: expense, step: "submitted" }]);
  await add(id.wade, contracts, "contracts", { customer: "Northwind", value: 2_400_000, owner: id.wade }, new Date("2026-10-05T15:00:00Z"));
}, 180_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql.end();
});

describe("the Company rules chat", () => {
  it("previews the policy where it applies, with its last 90 days and a warning, and Apply makes it live", async () => {
    const p = await say(COMPANY.policy);
    expect(p.last.status).toBe("done");
    const d = p.plan!.draft as CompanyDraft;
    expect(d.change).toBe("add");
    expect(d.appliesTo.map((a) => a.where)).toEqual(["Spend · Expenses", "Customer contracts · Contracts"]);
    expect(d.preview.rows.length).toBeGreaterThan(0);
    expect(d.warnings).toEqual([expect.stringContaining("Lena can't see Customer contracts")]);
    // Nothing is live yet.
    expect((await companyRules(sql, C, id.wade)).version).toBe(0);

    const done = await apply(p.chatId, p.plan!.id);
    expect(done.parts.at(-1)).toEqual({ kind: "text", text: "Done. Company rules are at version 1." });
    const now = await companyRules(sql, C, id.wade);
    expect(now.rules.map((r) => r.text)).toEqual([d.text]);

    // A $12,500 expense, submitted, now waits on Lena; Spend's Customize text lists the rule.
    const big = await add(id.maya, spend, "expenses", { what: "Conference sponsorship", amount: 1_250_000, date: "2026-10-27" });
    await write(sql, ctx(id.maya), [{ kind: "move", app: spend, sheet: "expenses", row: big, step: "submitted" }]);
    expect((await lenaWaits()).map((w) => w.rowId)).toContain(big);
    const names = new Map(PEOPLE.map(([name]) => [fernwoodPerson(name), name]));
    const text = renderCapabilityText(files.get(spend)!, { capId: spend, files, personName: (i) => names.get(i), viewerId: null, company: now.rules });
    expect(text.find((s) => s.heading === "Company rules that apply here")?.lines[0]).toBe(d.text);
  });

  it("changes the rule, asks back when the message is vague, and removes it", async () => {
    const c = await say(COMPANY.change);
    const cd = c.plan!.draft as CompanyDraft;
    expect(cd.change).toBe("change");
    expect(JSON.stringify(cd.rules)).toContain("2000000");
    expect((await apply(c.chatId, c.plan!.id)).parts.at(-1)).toEqual({ kind: "text", text: "Done. Company rules are at version 2." });

    const v = await say(COMPANY.vague);
    expect(v.last.parts.some((p) => p.kind === "buttons")).toBe(true);

    const r = await say(COMPANY.remove);
    const rd = r.plan!.draft as CompanyDraft;
    expect(rd.change).toBe("remove");
    expect(rd.button).toBe("Remove this rule");
    expect((await apply(r.chatId, r.plan!.id)).parts.at(-1)).toEqual({ kind: "text", text: "Done. Company rules are at version 3." });
    expect((await companyRules(sql, C, id.wade)).rules).toEqual([]);
  });

  it("refuses a preview the company rules have moved past", async () => {
    const chatId = (await companyChatFor(sql, as(id.wade)))!;
    const stale: CompanyDraft = { kind: "company", version: 1, rules: [], ruleId: null, change: "remove", text: "Old.", reply: "", when: null, then: null, appliesTo: [], preview: { rows: [] }, warnings: [], button: "Remove this rule", collapsed: { lead: "", tail: "" } };
    const plan = await sql.begin(async (tx) => saveDraft(tx, as(id.wade), chatId, await addMessage(tx, as(id.wade), chatId, { from: "bike", text: "" }), stale));
    const done = await apply(chatId, plan.id);
    expect(done.status).toBe("failed");
    expect(JSON.stringify(done.parts)).toContain("The company rules changed since this preview.");
    expect((await companyRules(sql, C, id.wade)).version).toBe(3);
  });

  it("is admins' only: Maya can't write or apply", async () => {
    await expect(sendCompanyRules(sql, as(id.maya), COMPANY.policy)).rejects.toThrow("Only admins can do that.");
    const chatId = (await companyChatFor(sql, as(id.wade)))!;
    const plan = (await plansIn(sql, as(id.wade), chatId)).at(-1)!;
    await expect(applyCompanyFromChat(sql, as(id.maya), chatId, plan.id)).rejects.toThrow();
  });
});
