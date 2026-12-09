import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../../test/fixtures.ts";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { installApp } from "../../kernel/company.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../test-browser.ts";

// Settings › Practice through the service (Bike 1's tests/e2e/practice.spec.ts, as page tests; G6): Wade makes a
// practice copy from Settings and lands in it, signed in, at its own address; his apps are there, and the copy offers
// no copy of itself. The company's Settings lists it; Wade removes it from the copy's Settings and is back in the
// company, with the copy gone.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ sql, rootHost: ROOT });
const RITA = "00000000-0000-4000-8000-0000000000f2";
let address = "";
let copy = "";
let wade: Browser;
let rita: Browser;

beforeAll(async () => {
  await resetAuth(sql, "tprac");
  for (const { s } of await sql.unsafe<{ s: string }[]>(`select nspname as s from pg_namespace where nspname like 'removed_tprac%'`)) await sql.unsafe(`drop schema "${s}" cascade`);
  const co = await freshCompany(sql, "tprac", "wade@fernwood.dev");
  address = co.address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values ($1, 'Rita Gomez', 'rita@fernwood.dev')`, [RITA]);
  await installApp(sql, address, { key: "contracts", id: "contracts", file: contractsFile([co.personId]) });
  wade = new Browser(app, "10.72.0.1");
  rita = new Browser(app, "10.72.0.2");
  await wade.signIn(address, "wade@fernwood.dev");
  await rita.signIn(address, "rita@fernwood.dev");
});

describe("Settings › Practice", () => {
  it("Wade makes a practice copy and lands in it", async () => {
    const page = await wade.go(hostOf(address), "/settings/practice");
    for (const t of ['href="/settings/practice"', `A copy of ${address} Labs to try changes in`, "Make a practice copy"]) expect(page.html).toContain(t);
    const made = await wade.part(address, "/settings/practice/make", {});
    const url = new URL(made.res.headers.get("hx-redirect")!);
    copy = url.hostname.split(".")[0]!;
    expect(copy).toBe(`${address}-practice`);
    expect(url.pathname).toBe("/handoff");
    // The hand-off signs him in there.
    const landed = await wade.go(hostOf(copy), `${url.pathname}${url.search}`);
    expect(landed.location).toBe("/home");
    const home = await wade.go(hostOf(copy), "/home");
    expect(home.html).toContain("Customer contracts");
    const inCopy = await wade.go(hostOf(copy), "/settings/practice");
    expect(inCopy.html).toMatch(new RegExp(`A practice copy of ${address} Labs, removed on \\w{3} \\d{1,2}, \\d{4}`));
    expect(inCopy.html).not.toContain("Make a practice copy");
    const listed = await wade.go(hostOf(address), "/settings/practice");
    expect(listed.html).toContain(`${address} Labs (practice)`);
    expect(listed.html).toContain(`href="http://${copy}.${ROOT}/home"`);
  });

  it("is for admins", async () => {
    expect((await rita.go(hostOf(address), "/settings/practice")).status).not.toBe(200);
    expect((await rita.part(address, "/settings/practice/make", {})).status).not.toBe(200);
  });

  it("Wade removes it from the copy and is back in the company, with the copy gone", async () => {
    const out = await wade.part(copy, "/settings/practice/remove", {});
    expect(out.res.headers.get("hx-redirect")).toBe(`http://${address}.${ROOT}/home`);
    expect((await wade.go(hostOf(address), "/settings/practice")).html).not.toContain(`${address} Labs (practice)`);
    expect((await wade.go(hostOf(copy), "/home")).status).toBe(404);
    const audit = await sql.unsafe<{ event: string }[]>(`select event from "${schemaFor(address)}".events where event like 'practice.%' order by seq`);
    expect(audit.map((e) => e.event)).toEqual(["practice.copied", "practice.removed"]);
  });
});
