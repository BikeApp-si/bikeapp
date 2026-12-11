import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { Browser, ROOT } from "../test-browser.ts";

// A table fits the window (Dec 11: Owner tasks was 10,259 px wide for one long note): each column's text stops at a
// width and ends in "…", the name column takes the room left.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
let b: Browser;
const LONG = "A note that runs on and on ".repeat(40);

beforeAll(async () => {
  await resetAuth(sql, "twidths");
  const co = await freshCompany(sql, "twidths", "wade@fernwood.dev");
  address = co.address;
  const file = contractsFile([co.personId]);
  file.sheets[0]!.columns.push(
    { id: "notes", name: "Notes", type: "long_text" },
    { id: "region", name: "Region", type: "text" },
    { id: "website", name: "Website", type: "url" },
  );
  await installApp(sql, address, { key: "contracts", id: "contracts", file });
  const ctx = { company: address, person: co.personId, way: "screen" as const, today: "2026-12-11" };
  await write(sql, ctx, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 1_000, notes: LONG } }]);
  b = new Browser(app, "10.31.0.9");
  await b.signIn(address, "wade@fernwood.dev");
});

const heads = (html: string) => [...html.slice(html.indexOf("<thead>"), html.indexOf("</thead>")).matchAll(/<th[^>]*>[\s\S]*?<\/th>/g)].map((m) => m[0]);

describe("a table that fits the window", () => {
  it("holds long text to a width with …, the name to 360 px, and lets the name column take the room left", async () => {
    const page = (await b.part(address, "/a/contracts/table?sheet=contracts")).html;
    expect(page).toMatch(/<table[^>]*style="[^"]*--cap-customer:360px;[^"]*--cap-notes:320px/);
    expect(page).toContain('<div class="truncate" style="max-width:var(--cap-notes,none)">');
    const th = heads(page);
    expect(th.find((h) => h.includes(">Customer<"))).not.toContain("w-px");
    expect(th.find((h) => h.includes(">Value a year<"))).toContain("w-px");
  });

  it("a width the person dragged wins over the column's own", async () => {
    expect((await b.part(address, "/a/contracts/width?sheet=contracts&col=notes&px=600", {})).status).toBe(204);
    const page = (await b.part(address, "/a/contracts/table?sheet=contracts")).html;
    expect(page).toContain("--cap-notes:580px");
    expect(heads(page).find((h) => h.includes(">Notes<"))).toContain("width:600px");
  });
});
