// The AI cost report (M9, brief › Guardrails: track cost per workspace and per prompt), from the AI log: per
// prompt and version, per build (each chat that built capabilities, with every call it made, retries
// included), and per workspace: the credits it was charged (P1), their price, and Bike's margin over the real cost.
// Pure: the rows in, the tables out.
import { CREDIT_USD, creditsFor } from "../pricing.ts";

export type Call = {
  workspace: string; // subdomain
  prompt: string;
  version: number;
  model: string;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number; // dollars, at Claude's price
  ms: number;
  attempt: number;
  passed: boolean;
  chatId: string | null;
};
export type Chat = { id: string; workspace: string; kind: string; title: string | null; capabilities: string[]; created: boolean };

type Sum = { calls: number; retries: number; failed: number; tokensIn: number; tokensOut: number; cacheRead: number; cacheWrite: number; cost: number; credits: number; ms: number };
const zero = (): Sum => ({ calls: 0, retries: 0, failed: 0, tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheWrite: 0, cost: 0, credits: 0, ms: 0 });
function add(s: Sum, c: Call) {
  s.calls++;
  if (c.attempt > 1) s.retries++;
  if (!c.passed) s.failed++;
  s.tokensIn += c.tokensIn;
  s.tokensOut += c.tokensOut;
  s.cacheRead += c.cacheRead;
  s.cacheWrite += c.cacheWrite;
  s.cost += c.cost;
  s.credits += creditsFor(c.cost); // per call, as the gateway charges it
  s.ms += c.ms;
}

export type CostReport = {
  total: Sum;
  byPrompt: ({ prompt: string; model: string } & Sum)[];
  // Builds: a build chat (Build all from documents), or a chat that created a new capability.
  builds: ({ workspace: string; title: string; kind: "Build" | "New capability"; capabilities: string[] } & Sum)[];
  byWorkspace: ({ workspace: string } & Sum)[];
};

export function costReport(calls: Call[], chats: Chat[]): CostReport {
  const total = zero();
  const prompts = new Map<string, { prompt: string; model: string } & Sum>();
  const perChat = new Map<string, Sum>();
  const workspaces = new Map<string, Sum>();
  for (const c of calls) {
    add(total, c);
    const key = `${c.prompt}@${c.version}`;
    if (!prompts.has(key)) prompts.set(key, { prompt: key, model: c.model, ...zero() });
    add(prompts.get(key)!, c);
    if (c.chatId) {
      if (!perChat.has(c.chatId)) perChat.set(c.chatId, zero());
      add(perChat.get(c.chatId)!, c);
    }
    if (!workspaces.has(c.workspace)) workspaces.set(c.workspace, zero());
    add(workspaces.get(c.workspace)!, c);
  }
  const builds = chats
    .filter((ch) => (ch.kind === "build" || (ch.kind === "capability" && ch.created)) && perChat.has(ch.id))
    .map((ch) => ({ workspace: ch.workspace, title: ch.title ?? "A chat", kind: ch.kind === "build" ? ("Build" as const) : ("New capability" as const), capabilities: ch.capabilities, ...perChat.get(ch.id)! }))
    .sort((a, b) => b.cost - a.cost);
  return {
    total,
    byPrompt: [...prompts.values()].sort((a, b) => b.cost - a.cost),
    builds,
    byWorkspace: [...workspaces.entries()].map(([workspace, s]) => ({ workspace, ...s })).sort((a, b) => b.cost - a.cost),
  };
}

// As plain-text tables for the terminal, and one CSV with a section column.
const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;
const k = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : String(n));
function table(head: string[], rows: string[][]): string {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i]!.length)));
  const line = (r: string[]) => r.map((c, i) => (i === 0 ? c.padEnd(w[i]!) : c.padStart(w[i]!))).join("  ");
  return [line(head), line(w.map((n) => "-".repeat(n))), ...rows.map(line)].join("\n");
}
const cols = (s: Sum) => [String(s.calls), String(s.retries), String(s.failed), k(s.tokensIn), k(s.tokensOut), k(s.cacheRead), usd(s.cost), `${(s.ms / Math.max(1, s.calls) / 1000).toFixed(1)} s`];
const HEAD = ["Calls", "Retries", "Failed", "In", "Out", "Cache read", "Cost", "Avg time"];

export function costText(r: CostReport, title: string): string {
  return [
    `${title}: ${r.total.calls} calls, ${usd(r.total.cost)}`,
    "",
    "Per prompt",
    table(["Prompt", "Model", ...HEAD], r.byPrompt.map((p) => [p.prompt, p.model, ...cols(p)])),
    "",
    "Per build",
    r.builds.length ? table(["Build", "Workspace", "Capabilities", ...HEAD], r.builds.map((b) => [`${b.kind}: ${b.title}`, b.workspace, String(b.capabilities.length), ...cols(b)])) : "No builds.",
    "",
    "Per workspace (credits charged, their price, and the margin over the real cost)",
    table(["Workspace", "Credits", "Charged", "Margin", ...HEAD], r.byWorkspace.map((w) => [w.workspace, String(w.credits), usd(w.credits * CREDIT_USD), usd(w.credits * CREDIT_USD - w.cost), ...cols(w)])),
  ].join("\n");
}

export function costCsvRows(r: CostReport): (string | number)[][] {
  const n = (s: Sum) => [s.calls, s.retries, s.failed, s.tokensIn, s.tokensOut, s.cacheRead, s.cacheWrite, Math.round(s.cost * 10_000) / 10_000, Math.round(s.ms / Math.max(1, s.calls))];
  return [
    ["Section", "Name", "Workspace", "Model or capabilities", "Calls", "Retries", "Failed", "Tokens in", "Tokens out", "Cache read", "Cache write", "Cost (USD)", "Avg ms"],
    ...r.byPrompt.map((p) => ["Prompt", p.prompt, "", p.model, ...n(p)]),
    ...r.builds.map((b) => [b.kind, b.title, b.workspace, b.capabilities.join("; "), ...n(b)]),
    ...r.byWorkspace.map((w) => ["Workspace", w.workspace, w.workspace, `${w.credits} credits`, ...n(w)]),
  ];
}
