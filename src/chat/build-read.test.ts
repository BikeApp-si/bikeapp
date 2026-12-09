import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useProvider } from "../ai/gateway.ts";
import type { ProviderRequest } from "../ai/providers/types.ts";
import { connect } from "../db.ts";
import { register, runQueued } from "../jobs/run.ts";
import { plansIn, readChat, type Part, type Who } from "../kernel/chats.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { PACK_PLAN } from "../kernel/plans/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { runBuildRead, type BuildDraft, type BuildReadJob } from "./build-read.ts";
import { handBuildsTo, runDesign, type DesignJob } from "./design.ts";
import { saveFile } from "./files.ts";
import { send } from "./send.ts";

// Bike 1's server/chat/build-read.test.ts. 4a–4b on a Fernwood with only its founder: the pack in one message, prompt 2
// says it needs several apps, the chat becomes a build, the files are read and prompt 1's plan is checked and shown. A
// reply plans again. The AI answers come from a stand-in provider (as in Bike 1); the kernel's side is real.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const COMPANY = "t-build-read";
const WADE = "00000000-0000-4000-8000-0000000004a1";
const w: Who = { company: COMPANY, person: WADE };
const as = <T>(fn: (tx: import("postgres").TransactionSql, w: Who) => Promise<T>) => sql.begin((tx) => fn(tx, w)) as Promise<T>;
const PACK = path.join(import.meta.dirname, "../../test/files/pack");

const DESIGN_BUILD = { type: "build", lead: "This needs several capabilities.", brief: null, left_out: null, question: null, capability: null, rule_requests: [], rules_from: null, suggested_connections: [], also_changes: [], experience: null, flags: [] };
const sent: ProviderRequest[] = [];
let plannerAnswers: unknown[] = [];

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-opus-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  await sql.unsafe(`drop schema if exists ${q(schemaFor(COMPANY))} cascade`);
  await setupCompany(sql, COMPANY, [{ id: WADE, name: "Wade Wilson", email: "wade@fernwood.dev", admin: true }], { timeZone: "America/Chicago" });
  await sql.unsafe(`update ${q(schemaFor(COMPANY))}.company set name = 'Fernwood Labs'`);
  await sql.unsafe(`update ${q(schemaFor(COMPANY))}.people set title = 'Founder', team = 'Leadership'`);
  register<DesignJob>("design", (p) => runDesign(sql, p));
  register<BuildReadJob>("build-read", (p) => runBuildRead(sql, p));
  handBuildsTo(runBuildRead);
  useProvider({
    call: async (req) => {
      sent.push(req);
      const answer = req.prompt === "capability-designer@11" ? DESIGN_BUILD : plannerAnswers.shift();
      return { model: "claude-opus-5-5", text: JSON.stringify(answer), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
    },
  });
});
afterAll(async () => {
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

const upload = (name: string) => as((tx, w) => saveFile(tx, w, { name, body: new Uint8Array(readFileSync(path.join(PACK, name))) }));
const lastReply = async (chatId: string) => (await as((tx, w) => readChat(tx, w, chatId))).messages.at(-1)!;
const tableOf = (parts: Part[]) => parts.find((p) => p.kind === "table") as Extract<Part, { kind: "table" }>;

describe("a build from documents (4a–4b)", () => {
  let chatId: string;

  it("turns the pack into a build and shows the plan", async () => {
    // The first answer names a file that isn't there: the kernel sends it back once with the problem.
    plannerAnswers = [{ ...PACK_PLAN, people: { ...PACK_PLAN.people, file: "staff.csv" } }, PACK_PLAN];
    const ids: string[] = [];
    for (const n of ["How Fernwood runs.docx", "Fernwood policies.pdf", "zoho-export.zip"]) ids.push((await upload(n)).id);
    chatId = (await as((tx, w) => send(tx, w, null, "This is how we run, our policies, and an export from our old ERP. Set Bike up from these.", ids))).chatId;
    await runQueued(sql, COMPANY);

    // An export with rows goes straight to a build (Dec 9): prompt 2 isn't asked, so the AI runs once.
    expect(sent.some((r) => r.prompt === "capability-designer@11")).toBe(false);

    const planner = sent.filter((r) => r.prompt === "workspace-planner@2");
    expect(planner).toHaveLength(2);
    expect(planner[0]!.message).toContain('"file":"contracts.csv","column":"Account Owner"');
    expect(planner[1]!.retry?.problems.join(" ")).toContain('"staff.csv" isn\'t one of the tables');

    const reply = await lastReply(chatId);
    expect(reply.status).toBe("done");
    expect(tableOf(reply.parts).rows.map((r) => r[1])).toEqual(["People", "Hiring", "Onboarding", "Tools and budgets", "Spend", "Time off", "Customer contracts"]);
    expect(reply.parts.at(-1)).toEqual({ kind: "buttons", buttons: [{ action: "build", label: "Build all", primary: true }] });

    const { chat } = await as((tx, w) => readChat(tx, w, chatId));
    expect(chat.kind).toBe("build");
    expect(chat.title).toBe("Fernwood Labs from the brief");
    const [plan] = await as((tx, w) => plansIn(tx, w, chatId));
    const draft = plan!.draft as BuildDraft;
    expect(draft.files.map((f) => f.uploadId)).toEqual(ids);
    expect(draft.flags.length).toBeGreaterThan(0); // the line in the policies that tries to direct Bike
    const audit = await eventsOf(sql, COMPANY, { event: ["plan.drafted"], chat: chatId });
    expect(audit).toHaveLength(1);
  });

  it("plans again when the founder replies", async () => {
    sent.length = 0;
    const fewer = { ...PACK_PLAN, lead: "I've left out Customer contracts, so I'll build **5 capabilities**.", capabilities: PACK_PLAN.capabilities.slice(0, 5), connections: PACK_PLAN.connections.slice(0, 2) };
    plannerAnswers = [fewer];
    await as((tx, w) => send(tx, w, chatId, "Leave out customer contracts for now.", []));
    await runQueued(sql, COMPANY);

    // Straight to prompt 1, with the plan it replaces and what was said.
    expect(sent.map((r) => r.prompt)).toEqual(["workspace-planner@2"]);
    expect(sent[0]!.message).toContain("The current plan:");
    expect(sent[0]!.message).toContain("Wade Wilson: This is how we run");
    const reply = await lastReply(chatId);
    expect(reply.status).toBe("done");
    expect(tableOf(reply.parts).rows).toHaveLength(6);
    expect((await as((tx, w) => plansIn(tx, w, chatId))).map((p) => [p.version, p.status])).toEqual([[1, "replaced"], [2, "waiting"]]);
  });

  it("sends one app's plan with an export to a build too, so Build all brings its rows in (Fernwood, Dec 9)", async () => {
    sent.length = 0;
    plannerAnswers = [PACK_PLAN, PACK_PLAN];
    const csv = await as((tx, w) => saveFile(tx, w, { name: "deals.csv", body: new TextEncoder().encode("Deal,Value\nParent app,31750\n") }));
    const one = (await as((tx, w) => send(tx, w, null, "Plan a Sales CRM for us, with our deals from the old one.", [csv.id]))).chatId;
    await runQueued(sql, COMPANY);
    expect((await as((tx, w) => readChat(tx, w, one))).chat.kind).toBe("build");
    // The build's planner reads it; the designer isn't asked. (This plan names the pack's files, so the kernel sends it back.)
    expect(sent[0]?.prompt).toBe("workspace-planner@2");
    expect(sent.some((r) => r.prompt === "capability-designer@11")).toBe(false);
  });

  it("still asks the designer when the files bring no rows", async () => {
    sent.length = 0;
    const empty = await as((tx, w) => saveFile(tx, w, { name: "deals.csv", body: new TextEncoder().encode("Deal,Value\n") }));
    await as((tx, w) => send(tx, w, null, "Plan a Sales CRM for us.", [empty.id]));
    await runQueued(sql, COMPANY);
    expect(sent[0]?.prompt).toBe("capability-designer@11");
  });
});
