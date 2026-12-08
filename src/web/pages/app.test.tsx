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

// The Data tab through the service (F9), from Bike 1's table, status and data flows: each click is the request HTMX
// sends, and each answer is the table as the person may see it.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
let wade = "";
const KRISHNA = "00000000-0000-4000-8000-0000000000a2";
const MAYA = "00000000-0000-4000-8000-0000000000a3";
const ids: Record<string, string> = {};

beforeAll(async () => {
  await resetAuth(sql, "tdata");
  const co = await freshCompany(sql, "tdata", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  const s = schemaFor(address);
  await sql.unsafe(`insert into "${s}".people (id, name, email) values ($1, 'Krishna', 'krishna@fernwood.dev'), ($2, 'Maya Chen', 'maya@fernwood.dev')`, [KRISHNA, MAYA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) });
  const ctx = { company: address, person: wade, way: "screen" as const, today: "2026-12-07" };
  for (const [customer, value, owner] of [["Northwind", 3_840_000, KRISHNA], ["Acme Health", 2_880_000, wade], ["Pinecone Labs", 1_920_000, KRISHNA], ["Orbit Health", 1_440_000, wade]] as const) {
    const w = await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer, value, start: "2026-01-15", owner } }]);
    ids[customer] = w.rows[0]!;
  }
});

const value = async (customer: string) => {
  const [r] = await sql.unsafe(`select value, notice, status from "${schemaFor(address)}".contracts__contracts where customer = $1`, [customer]);
  return r;
};
// Wade signs in once: the code requests per address are limited.
let wadeB: Browser | null = null;
const asWade = async () => {
  if (!wadeB) {
    wadeB = new Browser(app, "10.30.0.1");
    await wadeB.signIn(address, "wade@fernwood.dev");
  }
  return wadeB;
};
const cellAt = (customer: string, col: string) => `/a/contracts/cell?sheet=contracts&row=${ids[customer]}&col=${col}`;

describe("the Data tab", () => {
  it("shows the sheet as the shared table: type icons in the header, a tile on the name, Count and Sum under it", async () => {
    const b = await asWade();
    const page = await b.go(`${address}.${ROOT}`, "/a/contracts");
    expect(page.status).toBe(200);
    expect(page.html).toContain("<title>Customer contracts");
    for (const h of ["Customer", "Value a year", "Renews on", "Owner", "Days left", "Status"]) expect(page.html).toContain(h);
    expect(page.html).toContain('data-initials="AH"');
    expect(page.html).toContain("Count 4");
    expect(page.html).toContain("Sum $100,800");
    expect(page.html).toContain("$38,400");
    expect(page.html).toContain("Jan 15, 2027");
    expect(page.html).toContain("New row");
  });

  it("changes a cell in place, with the kernel's checks, an Undo bar and an entry in the record", async () => {
    const b = await asWade();
    const editor = await b.part(address, cellAt("Northwind", "notice"));
    expect(editor.html).toContain('value="30 days"');
    const bad = await b.part(address, cellAt("Northwind", "notice"), { "v.notice": "soon" });
    expect(bad.res.headers.get("hx-retarget")).toBe(`#cell-${ids.Northwind}-notice`);
    expect(bad.html).toContain("Notice must be a whole number of days.");
    const good = await b.part(address, cellAt("Northwind", "notice"), { "v.notice": "60" });
    expect(good.html).toContain("Changed Notice on Northwind");
    expect(good.html).toContain("60 days");
    expect((await value("Northwind"))!.notice).toBe(60);
    const set = good.html.match(/set=([0-9a-f-]{36})/)![1]!;
    const back = await b.part(address, `/a/contracts/undo?sheet=contracts&set=${set}`, {});
    expect(back.html).toContain("Undone");
    expect((await value("Northwind"))!.notice).toBe(30);
    const [n] = await sql.unsafe(`select count(*)::int as n from "${schemaFor(address)}".change_sets where undoes = $1`, [set]);
    expect(n!.n).toBe(1);
  });

  it("never opens the name, a worked-out value or the status as a cell editor", async () => {
    const b = await asWade();
    for (const col of ["customer", "days_left", "status"]) expect((await b.part(address, cellAt("Northwind", col))).status).toBe(400);
  });

  it("adds a row in the table, then undoes it", async () => {
    const b = await asWade();
    const form = await b.part(address, "/a/contracts/new?sheet=contracts");
    expect(form.html).toContain('name="v.customer"');
    expect(form.html).toContain('name="v.value"');
    expect(form.html).not.toContain('name="v.notice"');
    const missing = await b.part(address, "/a/contracts/add?sheet=contracts", { "v.customer": "Kova", "v.value": "" });
    expect(missing.res.headers.get("hx-retarget")).toBe("#new-row");
    expect(missing.html).toContain("Value a year is required.");
    expect(missing.html).toContain('value="Kova"');
    const added = await b.part(address, "/a/contracts/add?sheet=contracts", { "v.customer": "Kova", "v.value": "10,800" });
    expect(added.html).toContain("Added Kova");
    expect(added.html).toContain("Count 5");
    expect(await value("Kova")).toMatchObject({ value: 1_080_000, status: "draft" });
    const set = added.html.match(/set=([0-9a-f-]{36})/)![1]!;
    await b.part(address, `/a/contracts/undo?sheet=contracts&set=${set}`, {});
    expect(await value("Kova")).toBeUndefined();
  });

  it("moves a row on from its status, only to the steps the flow allows", async () => {
    const b = await asWade();
    const page = await b.go(`${address}.${ROOT}`, "/a/contracts");
    expect(page.html).toContain(`/a/contracts/move?row=${ids["Acme Health"]}&amp;step=signed`);
    expect(page.html).not.toContain(`/a/contracts/move?row=${ids["Acme Health"]}&amp;step=active`);
    const moved = await b.part(address, `/a/contracts/move?sheet=contracts&row=${ids["Acme Health"]}&step=signed`, {});
    expect(moved.html).toContain("Moved Acme Health to Signed");
    expect((await value("Acme Health"))!.status).toBe("signed");
    const skipped = await b.part(address, `/a/contracts/move?sheet=contracts&row=${ids["Orbit Health"]}&step=renewed`, {});
    expect(skipped.html).not.toContain("Moved Orbit Health");
    expect((await value("Orbit Health"))!.status).toBe("draft");
  });

  it("searches, then deletes the picked rows as one change, which can be undone", async () => {
    const b = await asWade();
    const found = await b.part(address, "/a/contracts/table?sheet=contracts&q=health");
    expect(found.html).toContain("Orbit Health");
    expect(found.html).not.toContain("Pinecone Labs");
    expect(found.html).toContain("· showing 2");
    const picked = new URLSearchParams([["row", ids["Acme Health"]!], ["row", ids["Orbit Health"]!]]);
    const ask = await b.part(address, "/a/contracts/delete/ask?sheet=contracts&q=health", picked);
    expect(ask.html).toContain("Delete 2 rows?");
    expect(ask.html).toContain("Acme Health");
    const gone = await b.part(address, "/a/contracts/delete?sheet=contracts&q=health", picked);
    expect(gone.html).toContain("Deleted 2 rows");
    expect(await value("Acme Health")).toBeUndefined();
    const set = gone.html.match(/set=([0-9a-f-]{36})/)![1]!;
    const [n] = await sql.unsafe(`select count(*)::int as n from "${schemaFor(address)}".changes where change_set = $1`, [set]);
    expect(n!.n).toBe(2);
    await b.part(address, `/a/contracts/undo?sheet=contracts&set=${set}`, {});
    expect(await value("Acme Health")).toBeDefined();
    expect(await value("Orbit Health")).toBeDefined();
  });

  it("shows an owner only their rows, and refuses a change to one they can't see", async () => {
    const b = new Browser(app, "10.30.0.7");
    await b.signIn(address, "krishna@fernwood.dev");
    const page = await b.go(`${address}.${ROOT}`, "/a/contracts");
    expect(page.html).toContain("Northwind");
    expect(page.html).not.toContain("Acme Health");
    expect(page.html).not.toContain("New row");
    expect(page.html).not.toContain('name="row"');
    const refused = await b.part(address, cellAt("Acme Health", "notice"), { "v.notice": "90" });
    expect(refused.status).toBe(400);
    expect((await value("Acme Health"))!.notice).toBe(30);
  });

  it("is not there for someone with no role in the app", async () => {
    const b = new Browser(app, "10.30.0.8");
    await b.signIn(address, "maya@fernwood.dev");
    expect((await b.go(`${address}.${ROOT}`, "/a/contracts")).status).toBe(404);
    expect((await b.part(address, "/a/contracts/table?sheet=contracts")).status).toBe(400);
  });
});
