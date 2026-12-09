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

// The polish set aside until after switch-over (G5), as the page sends it: checks as you type, columns moved, frozen
// and widened, grouping by a person's team, a person picked from a list with titles, money formatted as typed, and the
// admin's + for a sheet. The flows (e2e/) check the same in a browser.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
let wade = "";
const KRISHNA = "00000000-0000-4000-8000-0000000000c2";
const ids: Record<string, string> = {};

beforeAll(async () => {
  await resetAuth(sql, "tpolish");
  const co = await freshCompany(sql, "tpolish", "wade@fernwood.dev");
  address = co.address;
  wade = co.personId;
  const s = schemaFor(address);
  await sql.unsafe(`insert into "${s}".people (id, name, email, title, team) values ($1, 'Krishna', 'krishna@fernwood.dev', 'Engineering lead', 'Engineering')`, [KRISHNA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([wade]) });
  const ctx = { company: address, person: wade, way: "screen" as const, today: "2026-12-07" };
  for (const [customer, value, owner] of [["Northwind", 3_840_000, KRISHNA], ["Acme Health", 2_880_000, wade]] as const) {
    const w = await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer, value, start: "2026-01-15", owner } }]);
    ids[customer] = w.rows[0]!;
  }
});

let wadeB: Browser | null = null;
const asWade = async () => {
  if (!wadeB) {
    wadeB = new Browser(app, "10.31.0.2");
    await wadeB.signIn(address, "wade@fernwood.dev");
  }
  return wadeB;
};
const head = (html: string) => html.slice(html.indexOf("<thead>"), html.indexOf("</thead>"));

describe("the polish (G5)", () => {
  it("checks an answer as it is typed, in the words a save would refuse it with", async () => {
    const b = await asWade();
    const check = (col: string, text: string) => b.part(address, `/a/contracts/check?sheet=contracts&col=${col}`, { [`v.${col}`]: text });
    expect((await check("value", "lots")).html).toBe("Value a year must be an amount, like 41,000.");
    expect((await check("value", "12,000")).html).toBe("");
    expect((await check("customer", "")).html).toBe("Customer is needed.");
    expect((await check("start", "Nov 1, 2026")).html).toBe("");
  });

  it("moves, freezes and widens columns, for this person only", async () => {
    const b = await asWade();
    const form = new URLSearchParams([...["owner", "value", "start", "renews", "notice", "days_left"].map((id) => ["order", id]), ...["owner", "value", "start", "renews", "days_left"].map((id) => ["show", id]), ["frozen", "1"]]);
    expect((await b.part(address, "/a/contracts/columns?sheet=contracts", form)).status).toBe(204);
    expect((await b.part(address, "/a/contracts/width?sheet=contracts&col=customer&px=260", {})).status).toBe(204);
    const table = (await b.part(address, "/a/contracts/table?sheet=contracts")).html;
    const heads = [...head(table).matchAll(/<th[^>]*>[\s\S]*?<\/th>/g)].map((m) => m[0]);
    const at = (name: string) => heads.findIndex((h) => h.includes(`>${name}<`));
    expect(at("Customer")).toBeLessThan(at("Owner"));
    expect(at("Owner")).toBeLessThan(at("Value a year"));
    expect(at("Notice")).toBe(-1);
    expect(heads[at("Customer")]).toContain("width:260px");
    expect(table).toContain("[&amp;_tr&gt;:nth-child(2)]:left-10");
    expect(table).toContain('data-resize="/a/contracts/width?sheet=contracts&amp;col=customer"');
  });

  it("saves the columns at once, with no Save button (decided Dec 9)", async () => {
    const b = await asWade();
    const saved = await b.part(address, "/a/contracts/columns?sheet=contracts", new URLSearchParams([["show", "value"], ["show", "owner"]]));
    expect(saved.status).toBe(204);
    expect(saved.res.headers.get("hx-trigger")).toBe("bike:table");
    const html = (await b.go(`${address}.${ROOT}`, "/a/contracts")).html;
    expect(html).toContain('hx-trigger="change, bike:moved"');
    expect(html).not.toContain("Save columns");
  });

  it("puts the record's related tabs before History (decided Dec 9)", async () => {
    const b = await asWade();
    const html = (await b.part(address, `/a/contracts/row?sheet=contracts&row=${ids.Northwind}`)).html;
    const nav = html.slice(html.indexOf('aria-label="Record"'), html.indexOf("</nav>"));
    const tabs = [...nav.matchAll(/<button[^>]*>([^<]+)/g)].map((m) => m[1]!.trim());
    expect(tabs[0]).toBe("Details");
    expect(tabs.at(-1)).toBe("History");
  });

  it("groups rows by their person's team", async () => {
    const b = await asWade();
    const html = (await b.part(address, "/a/contracts/table?sheet=contracts&group=owner&by=team")).html;
    expect(html).toContain('data-group="Engineering"');
    expect(html).toContain("No team");
  });

  it("asks in Edit: a person from a list with their title, an amount formatted as typed, a calendar beside a date", async () => {
    const b = await asWade();
    const html = (await b.part(address, `/a/contracts/row?sheet=contracts&row=${ids.Northwind}&edit=1`)).html;
    expect(html).toMatch(/role="listbox" aria-label="Owner"/);
    expect(html).toContain("Engineering lead");
    expect(html).toMatch(/data-money="standard"/);
    expect(html).toMatch(/aria-label="Calendar"/);
    expect(html).toContain('data-was="$38,400"');
  });

  it("gives an admin a + for a sheet, which opens Customize with the words typed in", async () => {
    const b = await asWade();
    const html = (await b.go(`${address}.${ROOT}`, "/a/contracts")).html;
    expect(html).toContain(`aria-label="Add a sheet"`);
    expect(html).toContain(`/a/contracts/customize?say=${encodeURIComponent("Add a sheet to Customer contracts: ")}`);
  });
});
