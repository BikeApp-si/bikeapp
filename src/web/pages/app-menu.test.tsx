import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { write } from "../../kernel/write.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// The app's ⋯ menu and Delete through the service (Bike 1's capability-menu.tsx, 9c, 9d, X7): admins only; the
// dialog says what goes; Delete needs the app's name typed, then Home, and the app is gone.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ sql, rootHost: ROOT });
const RITA = "00000000-0000-4000-8000-0000000000d2";
let address = "";
let wade: Browser;
let rita: Browser;

beforeAll(async () => {
  await resetAuth(sql, "tdel");
  const co = await freshCompany(sql, "tdel", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev')`, [RITA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
  await write(sql, { company: address, person: co.personId, way: "screen", today: "2026-12-07" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: RITA } }]);
  wade = new Browser(app, "10.70.0.1");
  rita = new Browser(app, "10.70.0.2");
  await wade.signIn(address, "wade@fernwood.dev");
  await rita.signIn(address, "rita@fernwood.dev");
});

describe("the app's ⋯ menu", () => {
  it("is for admins: Export data as CSV and Delete", async () => {
    const page = await wade.go(hostOf(address), "/a/contracts");
    for (const t of ['aria-label="More"', "Export data as CSV", "Delete Customer contracts", "Removes it and its data for everyone"]) expect(page.html).toContain(t);
    expect((await rita.go(hostOf(address), "/a/contracts")).html).not.toContain('aria-label="More"');
  });

  it("says what goes, and refuses Delete until the name is typed", async () => {
    const ask = await wade.part(address, "/a/contracts/delete-app/ask", {});
    for (const t of ["Delete Customer contracts?", "This removes it for everyone: 1 row, 0 files. Rita loses access.", "People fills Owner", "Type <b class=\"font-semibold\">Customer contracts</b> to confirm"]) expect(ask.html).toContain(t);
    const wrong = await wade.part(address, "/a/contracts/delete-app", { typed: "contracts" });
    expect(wrong.html).toContain("Type Customer contracts to confirm.");
    expect((await rita.part(address, "/a/contracts/delete-app/ask", {})).html).toContain("Only admins can do that.");
  });

  it("deletes it once the name is typed, then goes Home, and the app is gone", async () => {
    const done = await wade.part(address, "/a/contracts/delete-app", { typed: "Customer contracts" });
    expect(done.res.headers.get("hx-redirect")).toBe("/home");
    expect((await wade.go(hostOf(address), "/a/contracts")).html).not.toContain("Northwind");
    expect((await wade.go(hostOf(address), "/home")).html).not.toContain("Customer contracts");
  });
});
