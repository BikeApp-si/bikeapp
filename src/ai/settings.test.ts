import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { openAi, useAiEdition } from "./edition.ts";
import { aiCap, aiKey, aiKeyView, hasModel, removeAiKey, setAiCap, setAiKey } from "./settings.ts";

// Settings › AI in the kernel (Bike 1's O3): the company's own key, checked with Anthropic before it is kept, kept
// sealed and never shown back; the monthly cap. Admins only; each change in the Audit log with only the last four.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const CO = "t-ai-settings";
const ADA = "00000000-0000-4000-8000-0000000000d1";
const MAYA = "00000000-0000-4000-8000-0000000000d2";
const KEY = `sk-ant-api03-${"x".repeat(30)}4f2a`;
const ok = async () => "ok" as const;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists "${schemaFor(CO)}" cascade`);
  await setupCompany(sql, CO, [
    { id: ADA, name: "Ada Admin", email: "ada@k.example", admin: true },
    { id: MAYA, name: "Maya Chen", email: "maya@k.example" },
  ]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  useAiEdition(null);
});

describe("the company's AI key and cap", () => {
  it("has no model without a key when it asks Anthropic, and takes .env's key when none is set here", async () => {
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await hasModel(sql, CO)).toBe(false);
    expect(await aiKeyView(sql, CO)).toEqual({ source: null, last4: null, broken: false, cap: null });
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-from-env-1234");
    expect(await aiKey(sql, CO)).toMatchObject({ source: "env", last4: "1234" });
    vi.stubEnv("AI_PROVIDER", "fixtures");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await hasModel(sql, CO)).toBe(true);
  });

  it("keeps a key Anthropic accepts, sealed; shows and logs only its last four", async () => {
    await expect(setAiKey(sql, CO, ADA, "not-a-key", ok)).rejects.toThrow("That isn’t an Anthropic key. It starts with sk-ant-.");
    await expect(setAiKey(sql, CO, ADA, KEY, async () => "refused")).rejects.toThrow(/doesn’t accept that key/);
    await expect(setAiKey(sql, CO, MAYA, KEY, ok)).rejects.toThrow(/Only admins/);
    await setAiKey(sql, CO, ADA, ` ${KEY} `, ok);
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-from-env-1234");
    expect(await aiKey(sql, CO)).toEqual({ key: KEY, source: "settings", last4: "4f2a" });
    expect(await aiKeyView(sql, CO)).toEqual({ source: "settings", last4: "4f2a", broken: false, cap: null });
    const [row] = await sql.unsafe<{ key_sealed: string }[]>(`select key_sealed from "${schemaFor(CO)}".ai_settings`);
    expect(row!.key_sealed).not.toContain("sk-ant");
    const events = await eventsOf(sql, CO, { event: ["ai.key_set"] });
    expect(events.at(-1)?.details).toEqual({ key: "…4f2a" });
    expect(JSON.stringify(events)).not.toContain(KEY);
  });

  it("asks the key again once SESSION_SECRET changes", async () => {
    vi.stubEnv("SESSION_SECRET", "another-secret");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    expect(await aiKeyView(sql, CO)).toMatchObject({ broken: true, source: null });
    vi.unstubAllEnvs();
  });

  it("removes the key, and sets a cap from above 0 up to 100,000", async () => {
    await removeAiKey(sql, CO, ADA);
    await expect(removeAiKey(sql, CO, ADA)).rejects.toThrow("No key is set here.");
    expect((await eventsOf(sql, CO, { event: ["ai.key_removed"] })).at(-1)?.details).toEqual({ key: "…4f2a" });
    await expect(setAiCap(sql, CO, ADA, 0)).rejects.toThrow("A cap is a dollar amount above 0, up to 100,000.");
    await expect(setAiCap(sql, CO, MAYA, 50)).rejects.toThrow(/Only admins/);
    await setAiCap(sql, CO, ADA, 49.999);
    expect(await aiCap(sql, CO)).toBe(50);
    await setAiCap(sql, CO, ADA, null);
    expect(await aiCap(sql, CO)).toBeNull();
    expect((await eventsOf(sql, CO, { event: ["ai.cap_changed"] })).map((e) => e.details)).toEqual([{ from: null, to: 50 }, { from: 50, to: null }]);
  });

  it("is for a company's own Bike: the hosted service keeps neither", async () => {
    useAiEdition({ ...openAi, ownKey: false });
    await expect(setAiCap(sql, CO, ADA, 10)).rejects.toThrow("AI settings are for a company’s own Bike.");
    await expect(setAiKey(sql, CO, ADA, KEY, ok)).rejects.toThrow("AI settings are for a company’s own Bike.");
  });
});
