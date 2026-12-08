import { asApp } from "../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.tsx";
import { freshCompany, resetAuth } from "../auth/test-helpers.ts";
import { connect } from "../db.ts";
import { TEAM_TEMPLATE } from "../lib/team-template.ts";
import { schemaFor } from "../tables/apply.ts";
import { Browser, hostOf, ROOT } from "../web/test-browser.ts";

// The setup page through the service: admins only; the start boxes, a skip, a team file alone, Finish, then 2f once.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });
let address = "";

beforeAll(async () => {
  await resetAuth(sql, "tsetuppage");
  address = (await freshCompany(sql, "tsetuppage", "wade@fernwood.dev", { setup: false })).address;
  await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values (gen_random_uuid(), 'Maya Chen', 'maya@fernwood.dev')`);
});

describe("the setup page", () => {
  it("takes an admin from 2b through a team file to 2f, then Home", async () => {
    const b = new Browser(app, "10.41.0.1");
    await b.signIn(address, "wade@fernwood.dev");
    const host = hostOf(address);
    const origin = { origin: `http://${host}` };
    const start = await b.go(host, "/setup");
    expect(start.html).toContain("Tell us about your organization");
    expect(start.html).toContain("Skip for now");

    expect((await b.go(host, "/setup/skip?step=organization", {}, origin)).location).toBe("/setup");
    const team = await b.go(host, "/setup");
    expect(team.html).toContain("Drop your team spreadsheet");
    expect(team.html).toContain("Download CSV template");
    expect((await b.go(host, "/setup/template.csv")).html).toBe(TEAM_TEMPLATE);

    const form = new FormData();
    form.set("text", "");
    form.set("file", new File([TEAM_TEMPLATE], "team.csv", { type: "text/csv" }));
    const cookie = [...(b.jar.get(host) ?? new Map())].map(([k, v]) => `${k}=${v}`).join("; ");
    const sent = await app.request("/setup/send?step=team", { method: "POST", body: form, headers: { host, cookie, "x-forwarded-for": "10.41.0.1", ...origin } });
    expect(sent.status).toBe(303);
    let page = await b.go(host, "/setup");
    for (let i = 0; i < 50 && page.html.includes("Bike is reading"); i++) {
      await new Promise((r) => setTimeout(r, 50));
      page = await b.go(host, "/setup");
    }
    expect(page.html).toContain("I found 14 people in team.csv. These are the leads; the other 9 report to them.");
    expect(page.html).toContain("Finish setup");

    expect((await b.go(host, "/setup/finish", {}, origin)).location).toBe("/setup/done");
    const done = await b.go(host, "/setup/done");
    expect(done.html).toContain("is set up.");
    expect(done.html).toContain("Your 14 people are in People.");
    expect((await b.go(host, "/setup")).location).toBe("/home");
  });

  it("is for admins only", async () => {
    const b = new Browser(app, "10.41.0.2");
    await b.signIn(address, "maya@fernwood.dev");
    const r = await b.go(hostOf(address), "/setup");
    expect(r.status).not.toBe(200);
  });
});
