import { asApp } from "../../test/app-role.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, openRoutes } from "../app.tsx";
import { connect } from "../db.ts";
import { lastCode, resetAuth } from "../auth/test-helpers.ts";
import { outbox } from "../mail/send.ts";
import { hostedRoutes } from "./web.tsx";

// The hosted service's pages on the root address (F8), from Bike 1's sign-up flow and pages: plain forms and redirects.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
beforeAll(async () => {
  await resetAuth(sql, "thosted");
  await resetAuth(sql, "twebnewco"); // the sign-up test's new company, left by an earlier run
});
beforeEach(() => void outbox().splice(0));

const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const hostOf = (address: string) => `${address}.${ROOT}`;
// The sign-up form's bot check: drawn a minute ago, its hidden field empty.
const drawn = () => ({ started: String(Date.now() - 60_000), website: "" });

class Browser {
  jar = new Map<string, Map<string, string>>();
  constructor(private ip = "10.21.0.1") {}
  async go(host: string, path: string, form?: Record<string, string>, headers: Record<string, string> = {}) {
    const cookies = [...(this.jar.get(host) ?? new Map())].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await app.request(path, {
      method: form ? "POST" : "GET",
      headers: { host, "x-forwarded-for": this.ip, ...(cookies ? { cookie: cookies } : {}), ...headers },
      ...(form ? { body: new URLSearchParams(form) } : {}),
    });
    const mine = this.jar.get(host) ?? new Map<string, string>();
    for (const line of res.headers.getSetCookie()) {
      const [k, ...v] = line.split(";")[0]!.split("=");
      if (/max-age=0/i.test(line)) mine.delete(k!.trim());
      else mine.set(k!.trim(), v.join("="));
    }
    this.jar.set(host, mine);
    return { res, status: res.status, location: res.headers.get("location"), html: await res.text() };
  }
}

describe("the hosted pages are declared with their access", () => {
  it("every part names a page with its access", () => {
    for (const r of [...openRoutes, ...hostedRoutes].filter((x) => x.partOf)) {
      const page = [...openRoutes, ...hostedRoutes].find((p) => !p.partOf && p.path === r.partOf);
      expect(page?.access, r.path).toBe(r.access);
    }
  });

  it("serves only declared routes", () => {
    const declared = new Set([...openRoutes, ...hostedRoutes].map((r) => `${r.method.toUpperCase()} ${r.path}`));
    const infra = new Set(["GET /healthz", "GET /healthz/full", "GET /healthz/tls", "GET /assets/:file", "POST /mcp", "GET /mcp", "DELETE /mcp", "POST /email/inbound"]);
    expect(app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`).filter((r) => !declared.has(r) && !infra.has(r))).toEqual([]);
  });

  it("an address with no page on the root: the card, with Go to bikeapp.si", async () => {
    const root = await new Browser().go(ROOT, "/no-such-page");
    expect(root.status).toBe(404);
    expect(root.html).toContain("Page not found");
    expect(root.html).toContain("Go to bikeapp.si");
  });
});

describe("sign up on the root address", () => {
  it("refuses a form sent faster than a person fills it, or with the hidden field filled, and sends no email", async () => {
    const b = new Browser("10.21.0.9");
    expect((await b.go(ROOT, "/signup")).html).toContain('name="started"');
    for (const bot of [{ started: String(Date.now()) }, { started: "" }, { ...drawn(), website: "https://t.ly/x" }]) {
      const r = await b.go(ROOT, "/signup", { name: "Bo Bot", email: "bo@bot.dev", company: "Bots", timeZone: "UTC", ...bot });
      expect(r.status).toBe(400);
      expect(r.html).toContain("Please check your details and press Create company again.");
    }
    const spam = await b.go(ROOT, "/signup", { name: "🚀100k TL bonus https://t.ly/AsSs6 🚀", email: "bo@bot.dev", company: "Bots", timeZone: "UTC", ...drawn() });
    expect(spam.status).toBe(400);
    expect(spam.html).toContain("Please enter just your name, without links or symbols.");
    expect(outbox()).toEqual([]);
  });

  it("1b → 1c → 2a → the new address, signed in as its admin", async () => {
    const b = new Browser("10.20.1.1");
    const signup = await b.go(ROOT, "/signup");
    expect(signup.html).toContain("Create your company");
    const email = "nia@newco.dev";
    expect((await b.go(ROOT, "/signup", { name: "Nia Founder", email, company: "Tweb Newco Labs", timeZone: "Europe/Ljubljana", ...drawn() })).location).toBe("/signup/code");
    expect((await b.go(ROOT, "/signup/code")).html).toContain("Check your email");
    expect((await b.go(ROOT, "/signup/code", { intent: "verify", code: lastCode(email) })).location).toBe("/signup/address");
    const pick = await b.go(ROOT, "/signup/address");
    expect(pick.html).toContain("Pick your company’s address");
    expect(pick.html).toContain('value="tweb-newco"');
    expect(pick.html).toContain("Available");
    expect((await b.go(ROOT, "/signup/address/check?address=www", undefined, { "hx-request": "true" })).html).toContain("That address is reserved.");
    const made = await b.go(ROOT, "/signup/address", { address: "twebnewco", timeZone: "Europe/Ljubljana" });
    const url = new URL(made.location!);
    expect(url.host).toBe(hostOf("twebnewco"));
    expect((await b.go(url.host, `${url.pathname}${url.search}`)).location).toBe("/home");
    // As Bike 1: Home sends an admin to setup until setup is done.
    expect((await b.go(url.host, "/home")).location).toBe("/setup");
    const setup = await b.go(url.host, "/setup");
    expect(setup.html).toContain("Tweb Newco Labs");
    expect((await b.go(url.host, "/people")).html).toContain("Nia Founder");
  });

  it("remembers where a visitor first came from, and keeps it with the company they create", async () => {
    const b = new Browser("10.20.1.2");
    await b.go(ROOT, "/pricing?ref=LinkedIn");
    expect(b.jar.get(ROOT)?.get("bike_source")).toBe("linkedin");
    // The first source stays; a later ref changes nothing.
    await b.go(ROOT, "/?ref=newsletter");
    await b.go(ROOT, "/?utm_source=x");
    expect(b.jar.get(ROOT)?.get("bike_source")).toBe("linkedin");
    const email = "rafa@newco.dev";
    await b.go(ROOT, "/signup", { name: "Rafa Founder", email, company: "Tweb Newco Ref", timeZone: "UTC", ...drawn() });
    await b.go(ROOT, "/signup/code", { intent: "verify", code: lastCode(email) });
    await b.go(ROOT, "/signup/address", { address: "twebnewcoref", timeZone: "UTC" });
    const [co] = await sql.unsafe<{ source: string | null }[]>(`select source from bike.companies where address = 'twebnewcoref'`);
    expect(co?.source).toBe("linkedin");

    // No ref: the linking site's host only; Bike's own addresses and words that aren't short and plain don't count.
    const c = new Browser("10.20.1.3");
    await c.go(ROOT, `/?ref=${"x".repeat(41)}`, undefined, { referer: `http://${hostOf("fernwood")}/home` });
    expect(c.jar.get(ROOT)?.get("bike_source")).toBeUndefined();
    await c.go(ROOT, "/contact?ref=bad%20word", undefined, { referer: "https://News.YCombinator.com/item?id=1" });
    expect(c.jar.get(ROOT)?.get("bike_source")).toBe("news.ycombinator.com");
    // utm_source when there is no ref, on the sign-up page too.
    const u = new Browser("10.20.1.4");
    await u.go(ROOT, "/signup?utm_source=Partner_1");
    expect(u.jar.get(ROOT)?.get("bike_source")).toBe("partner_1");
  });

  it("the live check and the address step belong to a sign-up waiting for its address", async () => {
    const r = await new Browser().go(ROOT, "/signup/address/check?address=abc", undefined, { "hx-request": "true" });
    expect(r.status).toBe(401);
    expect((await new Browser().go(ROOT, "/signup/address")).location).toBe("/signup");
  });

  it("the root's sign-in asks for the company's address", async () => {
    const b = new Browser();
    expect((await b.go(ROOT, "/login")).html).toContain("Company address");
    expect((await b.go(ROOT, "/login", { address: "fernwood" })).location).toBe(`http://${hostOf("fernwood")}/login`);
  });
});

