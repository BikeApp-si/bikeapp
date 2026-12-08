import type postgres from "postgres";
import { KernelError } from "../kernel/company.ts";
import { logEvent } from "../kernel/events.ts";
import { mustBeAdmin } from "../kernel/settings.ts";
import { seal, SealBroken, unseal } from "../lib/secret.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { aiEdition } from "./edition.ts";
import { checkAnthropicKey, type KeyCheck } from "./key-check.ts";
import { providerName } from "./providers/which.ts";

// Settings › AI (Bike 1's O3, server/kernel/instance-settings.ts, docs/design/o3/a-ai-tab.png): the company's Anthropic
// key, set by an admin and sealed with SESSION_SECRET, else ANTHROPIC_API_KEY from .env; and the monthly cap in
// dollars. Kept per company. Admins only, each change in the Audit log with the key's last four characters, never the
// key. The hosted service reads .env only and has credits instead of a cap.

const PURPOSE = "anthropic-key";

export type AiKey = { key: string; source: "settings" | "env"; last4: string };
type Stored = { key: string | null; last4: string | null; cap: number | null; broken: boolean };
type Env = Record<string, string | undefined>;

async function stored(sql: postgres.Sql | postgres.TransactionSql, company: string): Promise<Stored> {
  const [row] = await sql.unsafe<{ key_sealed: string | null; key_last4: string | null; cap_usd: string | null }[]>(
    `select key_sealed, key_last4, cap_usd from ${q(schemaFor(company))}.ai_settings`,
  );
  let key: string | null = null;
  let broken = false;
  if (row?.key_sealed) {
    try {
      key = unseal(row.key_sealed, PURPOSE);
    } catch (e) {
      if (!(e instanceof SealBroken)) throw e;
      broken = true; // SESSION_SECRET changed: the key must be added again
    }
  }
  return { key, last4: row?.key_last4 ?? null, cap: row?.cap_usd === null || row?.cap_usd === undefined ? null : Number(row.cap_usd), broken };
}

const last4 = (key: string) => key.slice(-4);

// The key the company's AI calls use, or null: no model.
export async function aiKey(sql: postgres.Sql, company: string, env: Env = process.env): Promise<AiKey | null> {
  if (aiEdition().ownKey) {
    const s = await stored(sql, company);
    if (s.key) return { key: s.key, source: "settings", last4: last4(s.key) };
  }
  const fromEnv = env.ANTHROPIC_API_KEY?.trim();
  return fromEnv ? { key: fromEnv, source: "env", last4: last4(fromEnv) } : null;
}

// Whether anything that needs a model can run: replaying or recording answers always can; Anthropic needs a key.
export async function hasModel(sql: postgres.Sql, company: string, env: Env = process.env): Promise<boolean> {
  if (providerName(env) !== "anthropic") return true;
  return (await aiKey(sql, company, env)) !== null;
}

// The monthly cap in dollars, or null: none. Only the open Bike has one (the hosted service has credits).
export async function aiCap(sql: postgres.Sql | postgres.TransactionSql, company: string): Promise<number | null> {
  return aiEdition().ownKey ? (await stored(sql, company)).cap : null;
}

export type AiKeyView = { source: "settings" | "env" | null; last4: string | null; broken: boolean; cap: number | null };

// What Settings › AI shows about the key (never the key itself).
export async function aiKeyView(sql: postgres.Sql, company: string, env: Env = process.env): Promise<AiKeyView> {
  const s = aiEdition().ownKey ? await stored(sql, company) : null;
  const k = await aiKey(sql, company, env);
  return { source: k?.source ?? null, last4: k?.last4 ?? null, broken: s?.broken ?? false, cap: s?.cap ?? null };
}

export const AI_KEY = /^sk-ant-[A-Za-z0-9_-]{20,200}$/;
export const KEY_REFUSED: Record<Exclude<KeyCheck, "ok">, string> = {
  refused: "Anthropic doesn’t accept that key. Check it in your Anthropic console and paste it again.",
  error: "Anthropic couldn’t check the key just now. Try again in a few minutes.",
  unreachable: "Bike can’t reach Anthropic to check the key. Check that the server may reach api.anthropic.com.",
};

async function mustBeOwnBike(tx: postgres.TransactionSql, company: string, by: string) {
  await mustBeAdmin(tx, q(schemaFor(company)), by);
  if (!aiEdition().ownKey) throw new KernelError("AI settings are for a company’s own Bike.");
}

async function write(tx: postgres.TransactionSql, company: string, by: string, set: Record<string, string | null>, at: Date) {
  const cols = Object.keys(set);
  await tx.unsafe(
    `insert into ${q(schemaFor(company))}.ai_settings (${cols.join(", ")}, updated_at, updated_by) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}, $${cols.length + 1}, $${cols.length + 2})
     on conflict (one) do update set ${cols.map((c) => `${c} = excluded.${c}`).join(", ")}, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    [...cols.map((c) => set[c]!), at.toISOString(), by] as never[],
  );
}

// Saves the key once Anthropic accepts it (check: tests pass their own).
export async function setAiKey(sql: postgres.Sql, company: string, by: string, input: string, check: (key: string) => Promise<KeyCheck> = checkAnthropicKey, at = new Date()) {
  const key = input.trim();
  await sql.begin((tx) => mustBeOwnBike(tx, company, by));
  if (!AI_KEY.test(key)) throw new KernelError("That isn’t an Anthropic key. It starts with sk-ant-.");
  // Checked outside the transaction: it asks Anthropic, which may take seconds.
  const checked = await check(key);
  if (checked !== "ok") throw new KernelError(KEY_REFUSED[checked]);
  await sql.begin(async (tx) => {
    await mustBeOwnBike(tx, company, by);
    await write(tx, company, by, { key_sealed: seal(key, PURPOSE), key_last4: last4(key) }, at);
    await logEvent(tx, company, { at, who: by, event: "ai.key_set", details: { key: `…${last4(key)}` } });
  });
}

export async function removeAiKey(sql: postgres.Sql, company: string, by: string, at = new Date()) {
  await sql.begin(async (tx) => {
    await mustBeOwnBike(tx, company, by);
    const s = await stored(tx, company);
    if (!s.key && !s.broken) throw new KernelError("No key is set here.");
    await write(tx, company, by, { key_sealed: null, key_last4: null }, at);
    await logEvent(tx, company, { at, who: by, event: "ai.key_removed", details: { key: `…${s.last4 ?? ""}` } });
  });
}

// usd null: no cap.
export async function setAiCap(sql: postgres.Sql, company: string, by: string, usd: number | null, at = new Date()) {
  await sql.begin(async (tx) => {
    await mustBeOwnBike(tx, company, by);
    if (usd !== null && (!Number.isFinite(usd) || usd <= 0 || usd > 100_000)) throw new KernelError("A cap is a dollar amount above 0, up to 100,000.");
    const rounded = usd === null ? null : Math.round(usd * 100) / 100;
    const before = (await stored(tx, company)).cap;
    await write(tx, company, by, { cap_usd: rounded === null ? null : rounded.toFixed(2) }, at);
    await logEvent(tx, company, { at, who: by, event: "ai.cap_changed", details: { from: before, to: rounded } });
  });
}
