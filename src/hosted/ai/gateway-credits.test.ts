import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { useAiEdition } from "../../ai/edition.ts";
import { ask, useProvider } from "../../ai/gateway.ts";
import type { Prompt } from "../../ai/prompt.ts";
import type { Provider, ProviderRequest, ProviderResponse } from "../../ai/providers/types.ts";
import { resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { createCompany } from "../../kernel/directory.ts";
import { schemaFor } from "../../tables/apply.ts";
import { CREDITS, creditsFor } from "../pricing.ts";
import { grantCredits, markPaid } from "./credit-admin.ts";
import { hostedAi, OVER_BUDGET, TRIAL_OVER } from "./credits.ts";

// The gateway's AI credits (Bike 1's hosted/tests/gateway-credits.test.ts, P1): each call's credits logged, and
// building stopped with none left or after the trial. The cases are unchanged.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);

const echo: Prompt<{ say: string }, { said: string }> = {
  name: "gateway-test",
  version: 1,
  model: "large",
  effort: "low",
  maxTokens: 100,
  structured: true,
  system: "Repeat the message.",
  schema: z.object({ said: z.string() }),
  render: ({ say }) => ({ context: "No context.", message: say }),
};

const usage = { tokensIn: 1_000, tokensOut: 500, cacheRead: 0, cacheWrite: 0 };
const answer = (text: string, stop: ProviderResponse["stop"] = "done"): ProviderResponse => ({ model: "claude-sonnet-5-5", text, stop, usage, ms: 5 });

function scripted(...answers: ProviderResponse[]) {
  const sent: ProviderRequest[] = [];
  const p: Provider = { call: async (req) => (sent.push(req), answers.shift() ?? answer("{}")) };
  return { p, sent };
}

let n = 0;
const company = async (opts: { paid?: boolean; at?: Date } = {}) => {
  const address = `tgwc${Date.now().toString(36)}${n++}`;
  await createCompany(sql, { address, name: "Out Co", timeZone: "UTC", admin: { name: "Ola", email: `ola@${address}.dev` }, ...(opts.at ? { at: opts.at } : {}) });
  if (opts.paid) await markPaid(sql, address, "test");
  return address;
};
let ws = "";
const who = () => ({ sql, company: ws, person: null });

beforeAll(async () => {
  process.env.AI_MODEL_LARGE ??= "claude-sonnet-5-5";
  await resetAuth(sql, "tgwc");
  useAiEdition(hostedAi);
  ws = await company({ paid: true });
});
afterEach(() => useProvider(null));
afterAll(async () => {
  useAiEdition(null);
  await sql.end();
});

describe("the gateway's AI credits", () => {
  it("logs each call's credits: its Claude cost × 1.5, in credits of $0.01", async () => {
    useProvider(scripted(answer('{"said":"hi"}')).p);
    await ask(echo, { say: "hi" }, who());
    const [c] = await sql.unsafe<{ credits: number; cost_usd: string }[]>(`select credits, cost_usd from "${schemaFor(ws)}".ai_calls order by seq desc limit 1`);
    expect(c!.credits).toBe(creditsFor(Number(c!.cost_usd)));
    expect(c!.credits).toBeGreaterThan(0);
  });

  it("with no credits left, stops new builds but not calls that keep work going", async () => {
    const sub = await company({ paid: true });
    // An adjustment that takes away all of this month's credits.
    await grantCredits(sql, sub, -CREDITS.onboarding, "test");
    useProvider(scripted(answer('{"said":"hi"}'), answer('{"said":"hi"}')).p);
    await expect(ask(echo, { say: "hi" }, { sql, company: sub, person: null })).rejects.toThrow(OVER_BUDGET);
    expect(await ask(echo, { say: "hi" }, { sql, company: sub, person: null }, { building: false })).toEqual({ said: "hi" });
    // A top-up lets it build again.
    await grantCredits(sql, sub, 1000, "test", "agreed in writing");
    expect(await ask(echo, { say: "hi" }, { sql, company: sub, person: null })).toEqual({ said: "hi" });
  });

  it("a trial that has ended stops new builds", async () => {
    const sub = await company({ at: new Date(Date.now() - 400 * 24 * 60 * 60 * 1000) });
    useProvider(scripted(answer('{"said":"hi"}')).p);
    await expect(ask(echo, { say: "hi" }, { sql, company: sub, person: null })).rejects.toThrow(TRIAL_OVER);
  });
});
