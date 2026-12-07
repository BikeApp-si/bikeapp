import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../../appfile/file.ts";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// A row in the side panel through the service (F10), from Bike 1's record, status and data flows.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
const RITA = "00000000-0000-4000-8000-0000000000c2";
let northwind = "";
let wadeB: Browser;

// Contracts with their renewals, each renewal linked to its contract.
function withRenewals(admin: string): CapabilityFile {
  const f = contractsFile([admin]);
  f.sheets.push({
    id: "renewals",
    name: "Renewals",
    kind: "list",
    titleColumn: "term",
    row: { one: "renewal", many: "renewals" },
    columns: [
      { id: "term", name: "Term", type: "text", required: true },
      { id: "contract", name: "Contract", type: "link", link: { sheet: "contracts" } },
      { id: "price", name: "Price", type: "money" },
    ],
  });
  f.roles[1]!.scopeColumns = { ...f.roles[1]!.scopeColumns, renewals: { column: "owner", via: "contract" } };
  return f;
}

beforeAll(async () => {
  await resetAuth(sql, "trec");
  const co = await freshCompany(sql, "trec", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev'), (gen_random_uuid(), 'Maya Chen', 'maya@fernwood.dev')`, [RITA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: withRenewals(co.personId) });
  const ctx = { company: address, person: co.personId, way: "screen" as const, today: "2026-12-07" };
  northwind = (await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, start: "2025-11-15", owner: RITA } }])).rows[0]!;
  await write(sql, ctx, [
    { kind: "add", app: "contracts", sheet: "renewals", values: { term: "2027", contract: northwind, price: 4_000_000 } },
    { kind: "add", app: "contracts", sheet: "renewals", values: { term: "2028", contract: northwind, price: 4_200_000 } },
  ]);
  wadeB = new Browser(app, "10.50.0.1");
  await wadeB.signIn(address, "wade@fernwood.dev");
});

const panel = (b: Browser, extra = "") => b.part(address, `/a/contracts/row?sheet=contracts&row=${northwind}${extra}`);
const value = async (col: string) => (await sql.unsafe(`select ${col} as v from "${schemaFor(address)}".contracts__contracts where __id = $1`, [northwind]))[0]!.v;

describe("a row in the side panel", () => {
  it("opens from the table's name and from the address: its questions, its step and the moves it may make", async () => {
    const page = await wadeB.go(hostOf(address), "/a/contracts");
    expect(page.html).toContain(`/a/contracts/row?sheet=contracts&amp;row=${northwind}`);
    const opened = await wadeB.go(hostOf(address), `/a/contracts?row=${northwind}`);
    expect(opened.html).toContain('id="panel"');
    const p = await panel(wadeB);
    expect(p.html).toContain("Customer contracts › Contracts");
    for (const t of ["Northwind", "Value a year", "$38,400", "Nov 15, 2026", "Rita Gomez", "Draft", ">Signed<", ">Ended<", "Edit"]) expect(p.html).toContain(t);
    expect(p.html).toContain("Renewals");
  });

  it("finds Northwind's renewals as a tab, with the rows that point at it", async () => {
    const rel = await wadeB.part(address, `/a/contracts/row/related?sheet=contracts&row=${northwind}&in=contracts/renewals/contract`);
    expect(rel.html).toContain("2027");
    expect(rel.html).toContain("$42,000");
  });

  it("changes one question in place, with the kernel's checks and an Undo bar", async () => {
    const editor = await wadeB.part(address, `/a/contracts/field?sheet=contracts&row=${northwind}&col=notice`);
    expect(editor.html).toContain('value="30 days"');
    const bad = await wadeB.part(address, `/a/contracts/field?sheet=contracts&row=${northwind}&col=notice`, { "v.notice": "a while" });
    expect(bad.res.headers.get("hx-retarget")).toBe("#field-notice");
    expect(bad.html).toContain("Notice must be a whole number of days.");
    const good = await wadeB.part(address, `/a/contracts/field?sheet=contracts&row=${northwind}&col=notice`, { "v.notice": "60" });
    expect(good.res.headers.get("hx-trigger")).toBe("bike:table");
    expect(good.html).toContain("Changed Notice on Northwind");
    expect(await value("notice")).toBe(60);
  });

  it("edits every question and saves them as one change (7b); a refusal keeps what was typed", async () => {
    const form = await panel(wadeB, "&edit=1");
    expect(form.html).toContain('name="v.customer"');
    expect(form.html).toContain("Save");
    const refused = await wadeB.part(address, `/a/contracts/save?sheet=contracts&row=${northwind}`, { "v.customer": "", "v.value": "40,000" });
    expect(refused.html).toContain("Customer is required.");
    expect(refused.html).toContain('value="40,000"');
    const saved = await wadeB.part(address, `/a/contracts/save?sheet=contracts&row=${northwind}`, { "v.customer": "Northwind Ltd", "v.value": "40,000" });
    expect(saved.html).toContain("Saved Northwind");
    expect(await value("customer")).toBe("Northwind Ltd");
    expect(await value("value")).toBe(4_000_000);
    const [n] = await sql.unsafe(`select count(*)::int as n from "${schemaFor(address)}".changes where row_id = $1 and op = 'change'`, [northwind]);
    expect(n!.n).toBe(2);
  });

  it("moves the row on from its step, and its History reads newest first", async () => {
    const moved = await wadeB.part(address, `/a/contracts/move?sheet=contracts&row=${northwind}&step=signed&panel=1`, {});
    expect(moved.html).toContain("Moved Northwind Ltd to Signed");
    expect(moved.html).toContain('id="panel"');
    const h = await wadeB.part(address, `/a/contracts/row/history?row=${northwind}`);
    const order = ["Moved from Draft to Signed", "Customer Northwind → Northwind Ltd", "Notice 30 days → 60 days", "Created"].map((t) => h.html.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("lets Rita read the History of a contract she owns; Maya can't reach it", async () => {
    const rita = new Browser(app, "10.50.0.2");
    await rita.signIn(address, "rita@fernwood.dev");
    expect((await rita.part(address, `/a/contracts/row/history?row=${northwind}`)).html).toContain("Created");
    const maya = new Browser(app, "10.50.0.3");
    await maya.signIn(address, "maya@fernwood.dev");
    expect((await maya.part(address, `/a/contracts/row?row=${northwind}`)).html).toBe('<div id="panel"></div>');
    expect((await maya.part(address, `/a/contracts/row/history?row=${northwind}`)).status).toBe(400);
  });
});
