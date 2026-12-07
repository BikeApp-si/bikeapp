import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { openAi, useAiEdition } from "./edition.ts";
import { aiCap, aiKey, aiKeyView, hasModel, KEY_REFUSED, removeAiKey, setAiCap, setAiKey } from "./settings.ts";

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

// Bike 1's server/kernel/instance-settings.test.ts, under its own names: the settings are per company here (§9j F16
// default 1), so this company's row is cleared between cases instead of the one Bike's.
const BIKE1_CO = "t-ai-settings-bike1";
const clear = () => sql.unsafe(`delete from "${schemaFor(BIKE1_CO)}".ai_settings`);
const lastEvent = async (event: string) => (await eventsOf(sql, BIKE1_CO, { event: [event] })).at(-1);
const env = (key?: string) => ({ AI_PROVIDER: "anthropic", ...(key ? { ANTHROPIC_API_KEY: key } : {}) });

describe("the AI key", () => {
  beforeAll(async () => {
    await sql.unsafe(`drop schema if exists "${schemaFor(BIKE1_CO)}" cascade`);
    await setupCompany(sql, BIKE1_CO, [
      { id: ADA, name: "Ada Admin", email: "ada@k.example", admin: true },
      { id: MAYA, name: "Maya Chen", email: "maya@k.example" },
    ]);
  });
  beforeEach(clear);

  it("is the one set here, else .env's, else none", async () => {
    expect(await aiKey(sql, BIKE1_CO, env())).toBeNull();
    expect(await hasModel(sql, BIKE1_CO, env())).toBe(false);
    expect(await aiKey(sql, BIKE1_CO, env("sk-ant-from-env-1234"))).toEqual({ key: "sk-ant-from-env-1234", source: "env", last4: "1234" });
    await setAiKey(sql, BIKE1_CO, ADA, ` ${KEY} `, ok);
    expect(await aiKey(sql, BIKE1_CO, env("sk-ant-from-env-1234"))).toEqual({ key: KEY, source: "settings", last4: "4f2a" });
    expect(await hasModel(sql, BIKE1_CO, env())).toBe(true);
    expect(await aiKeyView(sql, BIKE1_CO, env())).toEqual({ source: "settings", last4: "4f2a", broken: false, cap: null });
    // Stored sealed, never as written.
    const [row] = await sql.unsafe<{ key_sealed: string; key_last4: string }[]>(`select key_sealed, key_last4 from "${schemaFor(BIKE1_CO)}".ai_settings`);
    expect(row!.key_sealed).not.toContain("sk-ant");
    expect(row!.key_last4).toBe("4f2a");
    // The Audit log has its last four characters only.
    expect((await lastEvent("ai.key_set"))?.details).toEqual({ key: "…4f2a" });
    await removeAiKey(sql, BIKE1_CO, ADA);
    expect(await aiKey(sql, BIKE1_CO, env())).toBeNull();
    expect((await lastEvent("ai.key_removed"))?.details).toEqual({ key: "…4f2a" });
  });

  it("is saved only when Anthropic accepts it, and only by an admin", async () => {
    await expect(setAiKey(sql, BIKE1_CO, ADA, "not-a-key", ok)).rejects.toThrow("starts with sk-ant-");
    await expect(setAiKey(sql, BIKE1_CO, ADA, KEY, async () => "refused")).rejects.toThrow(KEY_REFUSED.refused);
    await expect(setAiKey(sql, BIKE1_CO, ADA, KEY, async () => "unreachable")).rejects.toThrow(KEY_REFUSED.unreachable);
    await expect(setAiKey(sql, BIKE1_CO, MAYA, KEY, ok)).rejects.toThrow("Only admins");
    await expect(setAiCap(sql, BIKE1_CO, MAYA, 10)).rejects.toThrow("Only admins");
    expect(await aiKey(sql, BIKE1_CO, env())).toBeNull();
  });

  it("is .env's only on the hosted service, which has no AI settings", async () => {
    useAiEdition({ ...openAi, ownKey: false });
    await expect(setAiKey(sql, BIKE1_CO, ADA, KEY, ok)).rejects.toThrow("company’s own Bike");
    expect(await aiKey(sql, BIKE1_CO, env("sk-ant-from-env-1234"))).toMatchObject({ source: "env" });
    expect(await aiCap(sql, BIKE1_CO)).toBeNull();
  });
});

describe("the monthly cap", () => {
  beforeEach(clear);

  it("is set, changed and removed, in dollars, with Audit entries", async () => {
    await setAiCap(sql, BIKE1_CO, ADA, 50);
    expect(await aiCap(sql, BIKE1_CO)).toBe(50);
    expect((await lastEvent("ai.cap_changed"))?.details).toEqual({ from: null, to: 50 });
    await setAiCap(sql, BIKE1_CO, ADA, 12.345);
    expect(await aiCap(sql, BIKE1_CO)).toBe(12.35);
    await setAiCap(sql, BIKE1_CO, ADA, null);
    expect(await aiCap(sql, BIKE1_CO)).toBeNull();
    await expect(setAiCap(sql, BIKE1_CO, ADA, 0)).rejects.toThrow("above 0");
    await expect(setAiCap(sql, BIKE1_CO, ADA, -5)).rejects.toThrow("above 0");
  });
});
