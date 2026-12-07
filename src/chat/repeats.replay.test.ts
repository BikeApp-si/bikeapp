import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { seedFernwood } from "../../test/fernwood-seeded.ts";
import { recordedOrStandIn } from "../../test/recorded.ts";
import type { CapabilityFile } from "../appfile/file.ts";
import { useProvider } from "../ai/gateway.ts";
import { connect } from "../db.ts";
import { readChat } from "../kernel/chats.ts";
import { plansOf } from "../kernel/customize/propose.ts";
import { asPerson, listRows } from "../kernel/reads.ts";
import { runRepeats } from "../kernel/repeats.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { applyFromChat, sendCustomize, type CustomizeDraft } from "./customize.ts";

// From Bike 1's server/chat/repeats.replay.test.ts. Rows that repeat (M32): Customize on Spend writes "every month on
// the 1st, add the office rent", on the seeded Fernwood, from Bike 1's recorded answers (test/recorded.ts says when a
// stand-in gives them). Behaviour, not wording: the preview reads the schedule and the row and adds nothing; Apply
// saves a repeating rule; the daily run then adds the rent once on the 1st, for Wade, and Maya never sees it.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const C = "t-repeats-replay";
const S = q(schemaFor(C));
const NOW = new Date("2026-10-27T15:00:00Z");
const MESSAGE = "Every month on the 1st, add the office rent to Expenses: $2,400, Office, paid with the company card, for Wade.";
const provider = recordedOrStandIn({ "customize-router@3": ["7c18a737720c5dd6"], "customize-planner@16": ["070890cb035063a2"], "logic-writer@9": ["50fe1446ab0a5b8b"] }, { suggestions: [] });

let ids: Map<string, string>;
let spend: string;
const w = () => ({ company: C, person: ids.get("wade")!, now: NOW });
const rent = async (who = "wade") => (await asPerson(sql, C, ids.get(who)!, NOW, (call) => listRows(call, spend, "expenses"))).filter((r) => r.data.what === "Office rent");

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  ({ ids } = await seedFernwood(sql, C));
  spend = (await sql.unsafe<{ id: string; file: CapabilityFile }[]>(`select a.id, v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version`)).find((a) => a.file.name === "Spend")!.id;
  useProvider(provider);
}, 120_000);
afterAll(async () => {
  console.info(`Repeats replay: Bike 1's recorded answer given by a stand-in for ${[...provider.standIns].join(", ") || "none"}.`);
  useProvider(null);
  vi.unstubAllEnvs();
  await sql.end();
});

describe("rows that repeat, from Customize", () => {
  it("previews the schedule and the row it adds, adding nothing; Apply saves a repeating rule; the 1st adds the rent once", async () => {
    const out = await sendCustomize(sql, w(), spend, MESSAGE);
    await out.work();
    const last = (await sql.begin((tx) => readChat(tx, w(), out.chatId))).messages.at(-1)!;
    expect(last.status).toBe("done");
    const plan = (await plansOf(sql, w(), out.chatId)).findLast((p) => p.status === "waiting")!;
    const draft = plan.draft as unknown as CustomizeDraft;
    expect(draft.rule?.repeats).toMatchObject({ next: "Nov 1, 2026", past: 3, pastWords: "Aug 1, Sep 1 and Oct 1, 2026" });
    expect(draft.rule?.when).toBe("Every month on the 1st, from Oct 27, 2026");
    expect(draft.rule?.repeats?.values.find((v) => v.person)?.text).toBe("Wade Wilson");
    expect(draft.rule?.repeats?.values.map((v) => v.text)).toEqual(expect.arrayContaining(["Office rent", "$2,400", "Office", "The 1st"]));
    expect(await rent()).toEqual([]);

    const applied = await applyFromChat(sql, w(), out.chatId, plan.id);
    await applied.work();
    const [app] = await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${S}.apps a join ${S}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [spend]);
    const rule = app!.file.rules.find((r) => r.trigger.kind === "repeats")!;
    expect(rule.trigger).toMatchObject({ sheet: "expenses", every: { unit: "month", day: 1 } });

    const tick = (day: string) => runRepeats(sql, C, new Date(`${day}T12:00:00Z`));
    expect(await tick("2026-10-31")).toEqual({ added: 0 });
    expect(await tick("2026-11-01")).toEqual({ added: 1 });
    expect(await tick("2026-11-01")).toEqual({ added: 0 });
    const [row, ...more] = await rent();
    expect(more).toEqual([]);
    expect(row!.data).toMatchObject({ who: ids.get("wade"), date: "2026-11-01", amount: 240000, category: "office", paid_with: "company_card" });
    expect(await rent("maya")).toEqual([]);
    const runs = await sql.unsafe<{ on_date: string }[]>(`select to_char(on_date, 'YYYY-MM-DD') as on_date from ${S}.rule_runs where rule = $1`, [rule.id]);
    expect(runs.map((r) => r.on_date)).toEqual(["2026-11-01"]);
  });
});
