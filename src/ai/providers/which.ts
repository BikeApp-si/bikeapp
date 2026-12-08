// Which provider answers when no test has put its own in place: AI_PROVIDER when it is set (anthropic, fixtures or
// record); otherwise recorded answers in tests (Vitest), and Anthropic everywhere else, with the company's key or
// none (then nothing that needs a model runs, and it says so).
export type ProviderName = "anthropic" | "fixtures" | "record";

export function providerName(env: Record<string, string | undefined> = process.env): ProviderName {
  const set = env.AI_PROVIDER?.trim();
  if (set === "fixtures" || set === "record" || set === "anthropic") return set;
  return env.VITEST ? "fixtures" : "anthropic";
}
