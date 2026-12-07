import { readFileSync } from "node:fs";
import path from "node:path";
import type postgres from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { useProvider } from "../ai/gateway.ts";
import { fixturesProvider } from "../ai/providers/fixtures.ts";
import type { Provider } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { createCompany, ensureDirectory } from "../kernel/directory.ts";
import { eventsOf } from "../kernel/events.ts";
import { readSetup } from "../kernel/setup/state.ts";
import { leadsTable } from "../kernel/setup/team.ts";
import { schemaFor } from "../tables/apply.ts";
import { continueToTeam, finishSetup, sendOrganization, sendTeam, skipOrganization, skipTeam, type SetupCtx, type SetupUpload, type Work } from "./flow.ts";

// Setup 2b → 2f from the messages on the screens (Bike 1's server/setup/flow.test.ts), replayed in a new company.
// Bike 1's Priya has a private surname; here she is Priya Rao, as in Freewheel's team template. Her name is in the
// requests that read the team, so those answers come from a stand-in (STAND_IN below): Bike 1's recorded answers,
// with her name changed (each request checked to be Bike 1's, byte for byte, but for her surname), until recorded again. The organization reading is Bike 1's own recording.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const PREFIX = "setupflow";
const FILES = path.join(import.meta.dirname, "..", "..", "test", "files");

const SETUP = {
  organization:
    "Fernwood Labs, 210 Congress Ave, Austin TX. fernwood.dev. We build developer tools: Fernwood CI for build pipelines and Fernwood Trace for debugging in production. Sold as monthly subscriptions to engineering teams.",
  team: "I'm the founder. Priya leads engineering, Dev leads growth, Krishna runs ops, Lena is our part-time accountant.",
  correction: "Lena reports to Krishna",
  // The founder default (leads report to the founder) loses to what the admin says.
  override: "I'm the founder. Priya Rao leads engineering and Dev Kumar leads growth. Priya reports to Dev while we hire.",
  typed: "I'm the founder. Priya Rao leads engineering, with Maya Chen and Omar Ali. Dev Kumar leads growth. Lena Ortiz is our part-time accountant, lena@fernwood.dev.",
};

const FILE_TEAM = (lena: string) => ({
  people: [
    ["Wade Wilson", "wade", "Founder", null, "Leadership"],
    ["Priya Rao", "priya", "Engineering lead", "wade", "Engineering"],
    ["Maya Chen", "maya", "Backend engineer", "priya", "Engineering"],
    ["Omar Ali", "omar", "Frontend engineer", "priya", "Engineering"],
    ["Kim Tran", "kim", "Platform engineer", "priya", "Engineering"],
    ["Ana Ruiz", "ana", "Senior backend engineer", "priya", "Engineering"],
    ["Dev Kumar", "dev", "Growth lead", "wade", "Growth"],
    ["Rita Gomez", "rita", "Account manager", "dev", "Growth"],
    ["Leo Grant", "leo", "Sales executive", "dev", "Growth"],
    ["Nina Park", "nina", "Marketing manager", "dev", "Growth"],
    ["Krishna", "krishna", "Operations", "wade", "Operations"],
    ["Jon Bell", "jon", "IT and office", "krishna", "Operations"],
    ["Aisha Khan", "aisha", "People partner", "krishna", "Operations"],
    ["Lena Ortiz", "lena", "Accountant, part time", lena, "Finance"],
  ].map(([name, email, title, manager, team]) => ({ name, email: `${email}@fernwood.dev`, title, manager: manager ? `${manager}@fernwood.dev` : null, team })),
  teams: ["Leadership", "Engineering", "Growth", "Operations", "Finance"],
  problems: [],
});

// Bike 1's recorded answers (server/ai/fixtures/<prompt>/<key>.json), by the last line of the request they answer.
const STAND_IN: { prompt: string; ends: string; from: string; answer: unknown }[] = [
  { prompt: "setup-reader@1", ends: SETUP.team, from: "3d5e26b2891518d1", answer: FILE_TEAM("wade") },
  { prompt: "setup-reader@1", ends: SETUP.correction, from: "cb49621f1a36c137", answer: FILE_TEAM("krishna") },
  {
    prompt: "setup-reader@1",
    ends: SETUP.override,
    from: "552ee36bd099e1d2",
    answer: {
      people: [
        { name: "Wade Wilson", email: "wade@fernwood.dev", title: "Founder", manager: null, team: null },
        { name: "Dev Kumar", email: null, title: null, manager: "wade@fernwood.dev", team: "Growth" },
        { name: "Priya Rao", email: null, title: null, manager: "Dev Kumar", team: "Engineering" },
      ],
      teams: ["Engineering", "Growth"],
      problems: [],
    },
  },
  {
    prompt: "setup-reader@1",
    ends: SETUP.typed,
    from: "e818cdd886613fe4",
    answer: {
      people: [
        { name: "Wade Wilson", email: "wade@fernwood.dev", title: "Founder", manager: null, team: null },
        { name: "Priya Rao", email: null, title: "Engineering lead", manager: "Wade Wilson", team: "Engineering" },
        { name: "Maya Chen", email: null, title: null, manager: "Priya Rao", team: "Engineering" },
        { name: "Omar Ali", email: null, title: null, manager: "Priya Rao", team: "Engineering" },
        { name: "Dev Kumar", email: null, title: "Growth lead", manager: "Wade Wilson", team: "Growth" },
        { name: "Lena Ortiz", email: "lena@fernwood.dev", title: "Part-time accountant", manager: "Wade Wilson", team: null },
      ],
      teams: ["Engineering", "Growth"],
      problems: ["Which team is Lena Ortiz in, or does she sit outside the teams?", "Who do Maya Chen and Omar Ali report to: is it Priya Rao as engineering lead?"],
    },
  },
  {
    prompt: "import-mapping@1",
    ends: `"Lena Ortiz","lena@fernwood.dev","Accountant, part time","wade@fernwood.dev","2024-07-01"`,
    from: "8c5d37b3176eb5b6",
    answer: {
      mapping: [
        { from: "Name", to: "Full name", format: null, values: [] },
        { from: "Email", to: "Work email", format: null, values: [] },
        { from: "Role", to: "Job title", format: null, values: [] },
        { from: "Reports to", to: "Manager email", format: null, values: [] },
        { from: "Joined", to: "Start date", format: "YYYY-MM-DD", values: [] },
      ],
      unmapped: [],
      problems: [
        "The Team column has no matching column in the file, so it is left empty and must be filled in another way.",
        "Joined dates are in ISO year-month-day form (e.g. 2024-01-15), so the order is unambiguous; the sample confirms it because 15 can only be a day.",
        "Reports to is blank for Wade Wilson, who appears to be the founder with no manager; leave Manager email empty for that row.",
        "Role values are free text (e.g. 'Accountant, part time'), not a fixed set of choices, so no value mapping was made.",
        "Only a 5-row sample was provided, so the full file should be checked for other date formats or blank emails.",
      ],
    },
  },
];

// The stand-in answers what it has; anything else is replayed from the recordings.
const standIn: Provider = {
  async call(req, key) {
    const hit = STAND_IN.find((s) => s.prompt === req.prompt && req.message.trimEnd().endsWith(s.ends));
    if (!hit) return fixturesProvider().call(req, key);
    return { model: req.model, text: JSON.stringify(hit.answer), stop: "done", usage: { tokensIn: 10, tokensOut: 10, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
  },
};

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await ensureDirectory(sql);
  const schemas = await sql.unsafe<{ s: string }[]>(`select schema_name as s from information_schema.schemata where schema_name like $1`, [`${schemaFor(PREFIX)}%`]);
  for (const { s } of schemas) await sql.unsafe(`drop schema if exists "${s}" cascade`);
  await sql.unsafe(`delete from bike.companies where address like $1`, [`${PREFIX}%`]);
});
afterEach(() => useProvider(null));
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql.end();
});

type Tx = postgres.TransactionSql;
let n = 0;
async function newFernwood() {
  const address = `${PREFIX}${n++}`;
  const { personId } = await createCompany(sql, { address, name: "Fernwood Labs", timeZone: "America/Chicago", admin: { name: "Wade Wilson", email: "wade@fernwood.dev" } });
  const c: SetupCtx = { sql, company: address, by: personId };
  const s = `"${schemaFor(address)}"`;
  const k = <T>(fn: (tx: Tx, c: SetupCtx) => Promise<T>) => sql.begin((tx) => fn(tx, c)) as Promise<T>;
  // A send, then its work as it runs after the response.
  const say = async (send: (tx: Tx, c: SetupCtx) => Promise<Work>) => {
    const work = await k(send);
    await work();
  };
  const company = async () => (await sql.unsafe(`select * from ${s}.company`))[0]!;
  const people = () => sql.unsafe<{ id: string; email: string; title: string | null; setup_role: string | null; manager: string | null; admin: boolean }[]>(`select * from ${s}.people`);
  const aiCalls = () => sql.unsafe<{ prompt: string }[]>(`select prompt from ${s}.ai_calls order by seq`);
  return { address, personId, c, s, k, say, company, people, aiCalls };
}
type Fernwood = Awaited<ReturnType<typeof newFernwood>>;

const file = (name: string, body?: string): SetupUpload => ({ name, body: body !== undefined ? new TextEncoder().encode(body) : new Uint8Array(readFileSync(path.join(FILES, name))) });
const lastReply = async (w: Fernwood) => (await readSetup(sql, w.address, w.personId)).state.messages.at(-1)!;

describe("setup from the screens' messages", () => {
  it("2b → 2c → Continue → 2d with team.xlsx → 2e reply → Finish", async () => {
    useProvider(standIn);
    const w = await newFernwood();
    await w.say((tx, c) => sendOrganization(tx, c, SETUP.organization, []));
    const org = await lastReply(w);
    expect(org).toMatchObject({ from: "bike", status: "done", text: "Here’s what I collected. Reply to correct anything." });
    expect(org.from === "bike" && org.status === "done" && org.organization).toMatchObject({
      name: "Fernwood Labs",
      address: { street: "210 Congress Ave", city: "Austin", region: "TX", country: "US" },
      website: "fernwood.dev",
      products: ["Fernwood CI", "Fernwood Trace"],
      missing: [],
    });
    // Nothing is saved before Continue.
    expect((await w.company()).city).toBeNull();
    await w.k(continueToTeam);
    expect(await w.company()).toMatchObject({ city: "Austin", country: "US", currency: "USD", holiday_country: "US", fiscal_year_start: 1, website: "fernwood.dev", setup_done_at: null });

    await w.say((tx, c) => sendTeam(tx, c, SETUP.team, [file("team.xlsx")]));
    const team = await lastReply(w);
    expect(team).toMatchObject({ status: "done", text: "I found 14 people in team.xlsx. These are the leads; the other 9 report to them." });
    const draft = team.from === "bike" && team.status === "done" ? team.team! : null;
    expect(leadsTable(draft!).leads.map((l) => [l.name, l.reports, l.role])).toEqual([
      ["Wade Wilson", 0, "Founder"],
      ["Priya Rao", 4, "Team lead"],
      ["Dev Kumar", 3, "Team lead"],
      ["Krishna", 2, "Ops"],
      ["Lena Ortiz", 0, "Finance"],
    ]);
    // Start dates come from the file, not the model.
    expect(draft!.people.find((p) => p.name === "Maya Chen")!.startDate).toBe("2024-06-10");

    await w.say((tx, c) => sendTeam(tx, c, SETUP.correction, []));
    const corrected = await lastReply(w);
    const after = corrected.from === "bike" && corrected.status === "done" ? corrected.team! : null;
    // The reply beats both the file and the founder default.
    expect(after!.people.find((p) => p.name === "Lena Ortiz")).toMatchObject({ manager: "krishna@fernwood.dev", role: "Finance" });
    expect(leadsTable(after!).leads.map((l) => l.name)).toEqual(["Wade Wilson", "Priya Rao", "Dev Kumar", "Krishna"]);
    expect((await w.people()).length).toBe(1);

    await w.k(finishSetup);
    const all = await w.people();
    const by = (e: string) => all.find((p) => p.email === `${e}@fernwood.dev`)!;
    expect(all).toHaveLength(14);
    expect(by("lena")).toMatchObject({ manager: by("krishna").id, setup_role: "Finance" });
    expect(by("wade")).toMatchObject({ title: "Founder", setup_role: "Founder", admin: true });
    expect(by("jon")).toMatchObject({ manager: by("krishna").id, setup_role: "Ops" });
    const done = await readSetup(sql, w.address, w.personId);
    expect(done.doneAt).not.toBeNull();
    expect(done.state).toEqual({ step: "done", messages: [], done: { leftOut: [], noManager: [] } });
    const events = (await eventsOf(sql, w.address)).map((e) => e.event);
    expect(events).toEqual(["workspace.created", "settings.updated", "people.imported"]);
    // Setup can't be changed once it is done.
    await expect(w.k((tx, c) => sendTeam(tx, c, "Add Sam", []))).rejects.toThrow("Setup is done");
  });

  it("a typed team: emails only as written, the rest asked for and left out at Finish", async () => {
    useProvider(standIn);
    const w = await newFernwood();
    await w.k(skipOrganization);
    await w.say((tx, c) => sendTeam(tx, c, SETUP.typed, []));
    const reply = await lastReply(w);
    const d = reply.from === "bike" && reply.status === "done" ? reply.team! : null;
    expect(reply).toMatchObject({ text: "I found 6 people in your message. These are the leads; the other 2 report to them." });
    expect(d!.people.map((p) => [p.name, p.email, p.role])).toEqual([
      ["Wade Wilson", "wade@fernwood.dev", "Founder"],
      ["Priya Rao", null, "Team lead"],
      ["Maya Chen", null, "Member"],
      ["Omar Ali", null, "Member"],
      ["Dev Kumar", null, "Member"],
      ["Lena Ortiz", "lena@fernwood.dev", "Finance"],
    ]);
    expect(d!.problems).toEqual(expect.arrayContaining(["What is Priya Rao's work email?", "What is Dev Kumar's work email?"]));
    await w.k(finishSetup);
    expect((await w.people()).map((p) => p.email).sort()).toEqual(["lena@fernwood.dev", "wade@fernwood.dev"]);
    expect((await readSetup(sql, w.address, w.personId)).state.done).toEqual({ leftOut: ["Priya Rao", "Maya Chen", "Omar Ali", "Dev Kumar"], noManager: [] });
  });

  // Leads report to the founder by default (prompt 8, developer notes §8), but never over what the admin
  // says: in one message here, and in a reply on 2e ("Lena reports to Krishna") in the first test.
  it("an explicit line from the admin beats the founder default", async () => {
    useProvider(standIn);
    const w = await newFernwood();
    await w.k(skipOrganization);
    await w.say((tx, c) => sendTeam(tx, c, SETUP.override, []));
    const reply = await lastReply(w);
    const d = reply.from === "bike" && reply.status === "done" ? reply.team! : null;
    const by = (n: string) => d!.people.find((p) => p.name === n)!;
    expect(by("Priya Rao").manager).toBe("Dev Kumar");
    expect(by("Dev Kumar").manager).toBe("wade@fernwood.dev");
    expect(leadsTable(d!).leads.map((l) => [l.name, l.reports])).toEqual([
      ["Wade Wilson", 0],
      ["Dev Kumar", 1],
    ]);
  });

  it("a guessed email from the model counts as missing", async () => {
    const w = await newFernwood();
    await w.k(skipOrganization);
    const guessed = { people: [{ name: "Wade Wilson", email: "wade@fernwood.dev", title: "Founder", manager: null, team: null }, { name: "Priya Rao", email: "priya@fernwood.dev", title: "Engineering lead", manager: "wade@fernwood.dev", team: null }], teams: [], problems: [] };
    useProvider({ call: async (req) => ({ model: req.model, text: JSON.stringify(guessed), stop: "done", usage: { tokensIn: 10, tokensOut: 10, cacheRead: 0, cacheWrite: 0 }, ms: 1 }) });
    await w.say((tx, c) => sendTeam(tx, c, "I'm the founder. Priya leads engineering.", []));
    const reply = await lastReply(w);
    const d = reply.from === "bike" && reply.status === "done" ? reply.team! : null;
    expect(d!.people.find((p) => p.name === "Priya Rao")!.email).toBeNull();
    expect(d!.problems).toContain("What is Priya Rao's work email?");
    await w.k(finishSetup);
    expect((await w.people()).map((p) => p.email)).toEqual(["wade@fernwood.dev"]);
  });

  it("a team file alone is read by the CSV rules, with no prompt 8; other headers are mapped first", async () => {
    useProvider(standIn);
    const w = await newFernwood();
    await w.k(skipOrganization);
    await w.say((tx, c) => sendTeam(tx, c, "", [file("team.csv")]));
    expect(await lastReply(w)).toMatchObject({ status: "done", text: "I found 14 people in team.csv. These are the leads; the other 9 report to them." });
    expect(await w.aiCalls()).toHaveLength(0);

    const v = await newFernwood();
    await v.k(skipOrganization);
    await v.say((tx, c) => sendTeam(tx, c, "", [file("team-other-headers.csv")]));
    const reply = await lastReply(v);
    const d = reply.from === "bike" && reply.status === "done" ? reply.team! : null;
    expect(d!.people.map((p) => [p.name, p.manager, p.startDate, p.role])).toEqual([
      ["Wade Wilson", null, "2024-01-15", "Founder"],
      ["Priya Rao", "wade@fernwood.dev", "2024-03-01", "Team lead"],
      ["Maya Chen", "priya@fernwood.dev", "2024-06-10", "Member"],
      ["Dev Kumar", "wade@fernwood.dev", "2024-04-08", "Member"],
      ["Lena Ortiz", "wade@fernwood.dev", "2024-07-01", "Finance"],
    ]);
    expect((await v.aiCalls()).map((c) => c.prompt)).toEqual(["import-mapping"]);
  });

  it("refuses the wrong files, and skipping the team finishes with the admin alone", async () => {
    const w = await newFernwood();
    await expect(w.k((tx, c) => sendOrganization(tx, c, "", [file("team.csv")]))).rejects.toThrow("Bike reads PDFs");
    await w.k(skipOrganization);
    await expect(w.k((tx, c) => sendTeam(tx, c, "", [file("Purchasing policy.pdf")]))).rejects.toThrow("CSV and Excel");
    await w.k(skipTeam);
    expect((await w.company()).setup_done_at).not.toBeNull();
    expect((await w.people()).filter((p) => p.admin)).toHaveLength(1);
  });

  it("is for admins only", async () => {
    const w = await newFernwood();
    const [maya] = await sql.unsafe<{ id: string }[]>(`insert into ${w.s}.people (id, name, email) values (gen_random_uuid(), 'Maya', 'maya@fernwood.dev') returning id`);
    const asMaya: SetupCtx = { ...w.c, by: maya!.id };
    await expect(sql.begin((tx) => sendOrganization(tx, asMaya, SETUP.organization, []))).rejects.toThrow("Only admins");
    await expect(readSetup(sql, w.address, maya!.id)).rejects.toThrow("Only admins");
  });
});
