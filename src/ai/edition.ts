import type postgres from "postgres";
import type { Who } from "./log.ts";
import { aiCap } from "./settings.ts";
import { spentThisMonth } from "./use.ts";

// What differs between the open Bike and the hosted service, for the AI: whether a company sets its own Anthropic key
// and monthly cap in Settings › AI, what stops a new build, and the credits each call takes. The open Bike's is here;
// the hosted service puts its own in place at start (hosted/ai/credits.ts), so open code never imports hosted code.
export type AiEdition = {
  // Settings › AI takes the company's own key and a monthly cap (the open Bike). Hosted: the service's key, from .env.
  ownKey: boolean;
  // A plain-words reason a new build can't start now, or null.
  beforeBuild(who: Who): Promise<string | null>;
  // The credits a call of this many dollars takes (hosted); 0 in the open Bike.
  creditsFor(usd: number): number;
};

export const CAP_REACHED = (cap: number) =>
  `This month’s AI cap of $${cap % 1 ? cap.toFixed(2) : cap} is reached, so building and changing apps waits until the 1st. An admin can raise it in Settings › AI.`;

// Building and changing apps stop for the month once its AI use reaches the cap in Settings › AI.
async function capReached(sql: postgres.Sql, company: string, now: Date): Promise<string | null> {
  const cap = await aiCap(sql, company);
  if (cap === null) return null;
  return (await spentThisMonth(sql, company, now)) >= cap ? CAP_REACHED(cap) : null;
}

export const openAi: AiEdition = {
  ownKey: true,
  beforeBuild: (who) => capReached(who.sql, who.company, who.now?.() ?? new Date()),
  creditsFor: () => 0,
};

let current: AiEdition = openAi;
export const aiEdition = (): AiEdition => current;
// The hosted service's start (and its tests) put theirs in place; null puts the open Bike's back.
export function useAiEdition(e: AiEdition | null) {
  current = e ?? openAi;
}
