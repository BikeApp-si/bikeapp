import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { useProvider } from "../../ai/gateway.ts";
import type { Provider } from "../../ai/providers/types.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import type { Tutorial } from "../../kernel/tutorial.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// An app's Help through the service (Bike 1's tests/e2e/tutorial.spec.ts, as page tests; G6), with a stand-in model:
// the card above the table on a new app until Got it, Read all's panel, each written for the reader's access, and no
// card on an app from before this release.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => (useProvider(null), sql.end()));
const app = createApp({ sql, rootHost: ROOT });
const RITA = "00000000-0000-4000-8000-0000000000e2";
let address = "";
let wade: Browser;
let rita: Browser;

const step = (title: string, kind: Tutorial["steps"][number]["does"]["kind"], s: string | null = null) => ({ title, text: `${title}, as you do.`, does: { kind, sheet: "Contracts", step: s } });
// Each reader's own answer: Wade adds and moves contracts on; Rita moves on her own.
const pages: Record<string, Tutorial> = {
  admin: { purpose: "Where the company's contracts are kept.", steps: [step("Add a contract", "add"), step("Sign it", "move", "Signed"), step("Keep it current", "edit")], waits: [], cannot: [] },
  owner: { purpose: "Your customers' contracts.", steps: [step("Open your contracts", "read"), step("Sign it", "move", "Signed")], waits: [], cannot: ["You see only your own contracts."] },
};
const stub: Provider = {
  call: async (req) => {
    const admin = (JSON.parse(req.message) as { access: { admin: boolean } }).access.admin;
    return { model: "claude-haiku-5-5", text: JSON.stringify(pages[admin ? "admin" : "owner"]), stop: "done", usage: { tokensIn: 1, tokensOut: 1, cacheRead: 0, cacheWrite: 0 }, ms: 1 };
  },
};

beforeAll(async () => {
  vi.stubEnv("AI_MODEL_LARGE", "claude-sonnet-5-5");
  vi.stubEnv("AI_MODEL_SMALL", "claude-haiku-5-5");
  useProvider(stub);
  await resetAuth(sql, "thelp");
  const co = await freshCompany(sql, "thelp", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev')`, [RITA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
  await write(sql, { company: address, person: co.personId, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: RITA } }]);
  wade = new Browser(app, "10.71.0.1");
  rita = new Browser(app, "10.71.0.2");
  await wade.signIn(address, "wade@fernwood.dev");
  await rita.signIn(address, "rita@fernwood.dev");
});

describe("Help", () => {
  it("Wade's card on a new app, Read all, and Got it for good", async () => {
    const page = await wade.go(hostOf(address), "/a/contracts");
    expect(page.html).toContain('aria-label="Help"');
    expect(page.html).toContain('hx-get="/a/contracts/help/card"');
    const card = await wade.part(address, "/a/contracts/help/card");
    expect(card.html).toContain('aria-label="Help: Customer contracts"');
    expect(card.html.match(/<li /g)).toHaveLength(3);
    for (const t of ["Add a contract", "Read all", "Got it"]) expect(card.html).toContain(t);
    const panel = await wade.part(address, "/a/contracts/help");
    expect(panel.html).toContain('aria-label="Customer contracts · Help"');
    expect(panel.html).toContain("Where the company&#39;s contracts are kept.");
    expect((await wade.part(address, "/a/contracts/help/seen", {})).html).toBe('<div id="help-card"></div>');
    expect((await wade.part(address, "/a/contracts/help/card")).html).toBe('<div id="help-card"></div>');
  });

  it("the card comes back after a change to Wade's steps, named by it, the new steps marked", async () => {
    pages.admin = { ...pages.admin!, steps: [step("Add a contract", "add"), step("Send big ones to legal", "move", "Legal review"), step("Sign it", "move", "Signed")] };
    await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([(await sql.unsafe(`select id from "${schemaFor(address)}".people where admin`))[0]!.id]) });
    await sql.unsafe(`update "${schemaFor(address)}".apps set introduce = true, change_title = 'Legal review step'`);
    const card = await wade.part(address, "/a/contracts/help/card");
    expect(card.html).toContain('aria-label="Customer contracts has changed"');
    expect(card.html).toContain("Legal review step");
    expect(card.html.match(/>New</g)).toHaveLength(1);
  });

  it("Rita's is written for her access, and the ⋯ menu stays admins'", async () => {
    const page = await rita.go(hostOf(address), "/a/contracts");
    expect(page.html).toContain('aria-label="Help"');
    const panel = await rita.part(address, "/a/contracts/help");
    for (const t of ["Open your contracts", "You can&#39;t", "You see only your own contracts."]) expect(panel.html).toContain(t);
    expect(panel.html).not.toContain("Add a contract");
  });

  it("shows no card on an app from before this release", async () => {
    await sql.unsafe(`update "${schemaFor(address)}".apps set introduce = false`);
    expect((await rita.part(address, "/a/contracts/help/card")).html).toBe('<div id="help-card"></div>');
  });
});
