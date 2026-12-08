import type postgres from "postgres";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { aiEdition } from "./edition.ts";
import { costOf, type Usage } from "./prices.ts";

// Every AI call is logged in its own transaction, so a call that fails or is refused is still counted, with its real
// cost and the credits it takes (hosted; none in the open Bike). What a company has left is in hosted/ai/credits.ts.

// Who a call is for: the company (and the database it lives in), the person who asked (null: Bike itself, a rule's
// AI step), and the app and chat it was about, when there is one. now: the clock (tests, replays).
export type Who = { sql: postgres.Sql; company: string; person: string | null; app?: string | null; chat?: string | null; now?: () => Date };

export type CallLog = { prompt: string; version: number; model: string; usage: Usage; ms: number; attempt: number; passed: boolean; problem?: string | null };

export async function logCall(who: Who, c: CallLog) {
  const cost = costOf(c.model, c.usage);
  const at = who.now?.() ?? new Date();
  await who.sql.unsafe(
    `insert into ${q(schemaFor(who.company))}.ai_calls (at, prompt, version, model, tokens_in, tokens_out, cache_read, cache_write, cost_usd, credits, ms, person, app, chat, attempt, passed, problem)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
    [
      at.toISOString(),
      c.prompt,
      c.version,
      c.model,
      c.usage.tokensIn,
      c.usage.tokensOut,
      c.usage.cacheRead,
      c.usage.cacheWrite,
      cost.toFixed(6),
      aiEdition().creditsFor(cost),
      Math.round(c.ms),
      who.person,
      who.app ?? null,
      who.chat ?? null,
      c.attempt,
      c.passed,
      c.problem ?? null,
    ],
  );
}
