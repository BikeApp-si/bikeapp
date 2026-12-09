// The Bike a company runs on its own server (BIKE_MODE=single, F20): first run makes its one company and first admin,
// and from then on every address is that company's, with no subdomains and no root pages. In a database of its own,
// since "the one company" means the only one there.
import type postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { connect } from "../db.ts";
import { createApp } from "../app.tsx";
import { appRoleSql } from "../tables/security.ts";
import { Browser } from "../web/test-browser.ts";
import { rootUrl, workspaceUrl } from "../web/host.ts";
import { secureCookies } from "../web/request.ts";
import { addressFor, firstRun, FirstRunError } from "./first-run.ts";
import { lastCode } from "../auth/test-helpers.ts";
import { appUrl } from "../../test/app-role.ts";

const base = process.env.FREEWHEEL_TEST_DATABASE_URL!;
// Its own name per run, so two runs at once (two working copies) never share or drop each other's.
const DB = `freewheel_single_test_${process.pid}`;
const urlOf = (u: string) => Object.assign(new URL(u), { pathname: `/${DB}` }).toString();
let owner: postgres.Sql;
let app: postgres.Sql;

beforeAll(async () => {
  const admin = connect(base);
  await admin.unsafe(`drop database if exists ${DB} with (force)`);
  await admin.unsafe(`create database ${DB}`);
  await admin.end();
  owner = connect(urlOf(base));
  await owner.unsafe(appRoleSql);
  app = connect(urlOf(appUrl()), { idle_timeout: 1 });
  vi.stubEnv("BIKE_MODE", "single");
  vi.stubEnv("INSTANCE_URL", "https://bike.acme.example/");
}, 60_000); // making a database waits on Postgres's template lock, slow while the whole suite runs

afterAll(async () => {
  vi.unstubAllEnvs();
  await app.end();
  await owner.end();
  const admin = connect(base);
  await admin.unsafe(`drop database if exists ${DB} with (force)`);
  await admin.end();
}, 60_000); // dropping it waits on a checkpoint, as slow as making it while the whole suite runs

const ANA = { company: "Acme Ltd", name: "Ana Ruiz", email: "Ana@Acme.example", timeZone: "Asia/Kolkata" };

describe("first run", () => {
  it("names the company's schema from its name, never a reserved or short one", () => {
    expect(addressFor("Acme Ltd")).toBe("acme");
    expect(addressFor("Admin")).toBe("admin-co");
    expect(addressFor("株式会社")).toBe("company");
    expect(addressFor("AB")).toBe("company");
  });

  it("refuses what it can't use, in words", async () => {
    await expect(firstRun(owner, { ...ANA, company: " " })).rejects.toThrow(new FirstRunError("Give the company's name (--company)."));
    await expect(firstRun(owner, { ...ANA, email: "ana" })).rejects.toThrow(/email address/);
    await expect(firstRun(owner, { ...ANA, timeZone: "Mars/Olympus" })).rejects.toThrow(/Mars\/Olympus isn't a time zone/);
  });

  it("before it, every address says Bike isn't set up yet", async () => {
    const web = new Browser(createApp({ sql: app, owner, rootHost: "bike.acme.example" }));
    for (const host of ["bike.acme.example", "10.0.0.5:3000"]) {
      const { status, html } = await web.go(host, "/login");
      expect(status).toBe(404);
      expect(html).toContain("Bike isn’t set up yet");
    }
  });

  it("makes the one company and its first admin, once", async () => {
    const { address } = await firstRun(owner, ANA);
    expect(address).toBe("acme");
    await expect(firstRun(owner, { ...ANA, company: "Other Co" })).rejects.toThrow(new FirstRunError("Bike already holds Acme Ltd. It holds one company, so first run is done."));
  });
});

describe("one company at one address", () => {
  it("links go to INSTANCE_URL, and cookies are Secure only for https", () => {
    expect(workspaceUrl("acme", "/home")).toBe("https://bike.acme.example/home");
    expect(rootUrl("/email-logo.png")).toBe("https://bike.acme.example/email-logo.png");
    expect(secureCookies({ rootHost: "bike.acme.example" })).toBe(true);
    vi.stubEnv("INSTANCE_URL", "http://bike.internal:3000");
    expect(secureCookies({ rootHost: "bike.internal:3000" })).toBe(false);
    vi.stubEnv("INSTANCE_URL", "https://bike.acme.example/");
  });

  it("the first admin signs in at the instance's address and lands in the company", async () => {
    const web = new Browser(createApp({ sql: app, owner, rootHost: "bike.acme.example" }));
    const host = "bike.acme.example";
    expect((await web.go(host, "/login", { email: "ana@acme.example" })).location).toBe("/code");
    const done = await web.go(host, "/code", { intent: "verify", code: lastCode("ana@acme.example") });
    expect(done.status).toBe(303);
    let page = await web.go(host, done.location!);
    for (let hops = 0; page.location && hops < 3; hops++) page = await web.go(host, page.location);
    expect(page.status).toBe(200);
    expect(page.html).toContain("Acme");
  });

  it("there is no root address: the website's paths are the company's", async () => {
    const web = new Browser(createApp({ sql: app, owner, rootHost: "bike.acme.example" }));
    const { html } = await web.go("bike.acme.example", "/signup");
    expect(html).not.toContain("Start your company");
    expect(html).toContain("Go to Home");
  });

  it("MCP answers for the one company at the instance's address", async () => {
    const res = await createApp({ sql: app, owner, rootHost: "bike.acme.example" }).request("/mcp", {
      method: "POST",
      headers: { host: "bike.acme.example", "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    // The company is there, so it asks for an agent's key rather than saying nothing is at this address.
    expect(res.status).toBe(401);
  });
});
