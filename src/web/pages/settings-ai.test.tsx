import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { logCall } from "../../ai/log.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// Settings › AI through the service (Bike 1's O3, docs/design/o3/a-ai-tab.png and a2): admins only; the key is entered,
// checked (recorded answers take any key) and never shown back, only its last four; the monthly cap; this month's use.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => (vi.unstubAllEnvs(), sql.end()));
const app = createApp({ ...asApp(sql), rootHost: ROOT });

const KEY = `sk-ant-api03-${"Q".repeat(40)}9z7k`;
const MAYA = "00000000-0000-4000-8000-0000000000e9";
let address = "";
let wade = "";
let b: Browser;
let m: Browser;

beforeAll(async () => {
  vi.stubEnv("ANTHROPIC_API_KEY", ""); // only a key set here counts
  await resetAuth(sql, "tsai");
  const co = await freshCompany(sql, "tsai", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Maya Chen', 'maya@fernwood.dev')`, [MAYA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) }, wade);
  b = new Browser(app, "10.34.0.1");
  await b.signIn(address, "wade@fernwood.dev");
  m = new Browser(app, "10.34.0.2");
  await m.signIn(address, "maya@fernwood.dev");
});

describe("Settings › AI", () => {
  it("is for admins only, and says what works without a key", async () => {
    expect((await m.go(hostOf(address), "/settings/ai")).status).toBe(404);
    expect((await m.part(address, "/settings/ai/cap", { usd: "50" })).status).not.toBe(200);
    const page = await b.go(hostOf(address), "/settings/ai");
    expect(page.status).toBe(200);
    expect(page.html).toContain('aria-label="Anthropic key"');
    expect(page.html).toContain("No AI used yet.");
    expect(page.html).toContain("Without a key");
    expect(page.html).toContain(">None<");
  });

  it("takes the key and never shows it back, only its last four", async () => {
    expect((await b.part(address, "/settings/ai/key", { key: "not-a-key" })).html).toContain("That isn’t an Anthropic key.");
    const saved = await b.part(address, "/settings/ai/key", { key: KEY });
    expect(saved.res.headers.get("hx-redirect")).toBe("/settings/ai");
    const page = await b.go(hostOf(address), "/settings/ai");
    expect(page.html).not.toContain(KEY);
    expect(page.html).not.toContain("QQQQ");
    expect(page.html).toContain("sk-ant-…9z7k");
    expect(page.html).toContain("Set here. It works: checked just now.");
    expect(page.html).not.toContain("Without a key");
    // Nor in the Audit log.
    expect((await b.go(hostOf(address), "/audit")).html).not.toContain(KEY);
    expect((await b.go(hostOf(address), "/settings/ai?edit=key")).html).not.toContain(KEY);
  });

  it("sets the monthly cap and shows this month's use against it", async () => {
    expect((await b.part(address, "/settings/ai/cap", { usd: "0" })).html).toContain("A cap is a dollar amount above 0");
    expect((await b.part(address, "/settings/ai/cap", { usd: "$50" })).res.headers.get("hx-redirect")).toBe("/settings/ai");
    const usage = { tokensIn: 100_000, tokensOut: 20_000, cacheRead: 0, cacheWrite: 0 };
    await logCall({ sql, company: address, person: wade, app: "contracts" }, { prompt: "customize-planner", version: 17, model: "claude-sonnet-5-5", usage, ms: 900, attempt: 1, passed: true });
    await logCall({ sql, company: address, person: null }, { prompt: "report-writer", version: 3, model: "claude-sonnet-5-5", usage, ms: 400, attempt: 1, passed: true });
    const page = await b.go(hostOf(address), "/settings/ai");
    expect(page.html).toContain("$50 a month");
    expect(page.html).toContain("$0.80 of $50");
    expect(page.html).toContain("Building and changing apps");
    expect(page.html).toContain("Customize · Customer contracts");
    expect(page.html).toContain("Costs at Anthropic’s list prices.");
  });

  it("removes the key", async () => {
    expect((await b.part(address, "/settings/ai/key/remove", {})).res.headers.get("hx-redirect")).toBe("/settings/ai");
    expect((await b.go(hostOf(address), "/settings/ai")).html).toContain("Without a key");
  });
});
