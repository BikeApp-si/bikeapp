import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// The rest of the workspace through the service (F12): People and the Inbox for everyone; the Audit log with undo,
// the Ontology and Settings for admins only; notes on a row from its History.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
let wade = "";
const KRISHNA = "00000000-0000-4000-8000-0000000000e2";
const host = () => `${address}.${ROOT}`;
let b: Browser;
let k: Browser;

beforeAll(async () => {
  await resetAuth(sql, "twork");
  const co = await freshCompany(sql, "twork", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email, manager) values ($1, 'Krishna', 'krishna@fernwood.dev', $2)`, [KRISHNA, wade]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) }, wade);
  await write(sql, { company: address, person: wade, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: KRISHNA } }]);
  b = new Browser(app, "10.33.0.1");
  await b.signIn(address, "wade@fernwood.dev");
  k = new Browser(app, "10.33.0.2");
  await k.signIn(address, "krishna@fernwood.dev");
});

describe("the workspace's pages", () => {
  it("keeps the Audit log, the Ontology and Settings to admins", async () => {
    for (const path of ["/audit", "/ontology", "/settings", "/settings/money", "/settings/admins", "/settings/mcp", "/audit.csv"]) {
      expect((await b.go(host(), path)).status, path).toBe(200);
      expect((await k.go(host(), path)).status, path).toBe(404);
    }
    expect((await k.go(host(), "/people")).status).toBe(200);
    expect((await k.go(host(), "/inbox")).status).toBe(200);
  });

  it("lists the change in the Audit log and undoes it from there", async () => {
    const page = await b.go(host(), "/audit");
    expect(page.html).toContain("Contracts/Northwind");
    const set = page.html.match(/\/audit\/undo\?set=([0-9a-f-]+)/)![1]!;
    const undone = await b.part(address, `/audit/undo?set=${set}`, {});
    expect(undone.res.headers.get("hx-redirect")).toBe("/audit");
    const after = await b.go(host(), "/audit");
    expect(after.html).toContain("change.undone");
    expect(after.html).toContain(">Undone<");
    expect((await b.part(address, `/audit/undo?set=${set}`, {})).html).toContain("already been undone");
  });

  it("shows People with the Org chart, and adds a person", async () => {
    const chart = await b.go(host(), "/people?tab=chart");
    expect(chart.html).toContain('aria-label="Org chart"');
    const added = await b.go(host(), "/people/add", { name: "Rita Gomez", email: "rita@fernwood.dev", managerId: wade });
    expect(added.status).toBe(303);
    expect((await b.go(host(), "/people")).html).toContain("rita@fernwood.dev");
    expect((await b.go(host(), "/people/add", { name: "", email: "x" })).html).toContain("Full name is needed.");
  });

  it("saves a setting from its row and makes an MCP key shown once", async () => {
    const saved = await b.part(address, "/settings/save?tab=money", { currency: "INR" });
    expect(saved.res.headers.get("hx-redirect")).toBe("/settings/money");
    expect((await b.go(host(), "/settings/money")).html).toMatch(/value="INR" selected/);
    const made = await b.go(host(), "/settings/mcp/make", { name: "Claude Code" });
    expect(made.html).toContain("claude mcp add --transport http bike");
    expect((await b.go(host(), "/settings/mcp")).html).not.toContain("claude mcp add");
  });

  it("posts a note from a row's History", async () => {
    const row = (await write(sql, { company: address, person: wade, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Kova", value: 100_000, owner: KRISHNA } }])).rows[0]!;
    const posted = await k.part(address, `/a/contracts/row/note?row=${row}`, { text: "Called them today." });
    expect(posted.html).toContain("Called them today.");
    expect((await k.part(address, `/a/contracts/row/note?row=${row}`, { text: " " })).html).toContain("Write the note first.");
  });
});
