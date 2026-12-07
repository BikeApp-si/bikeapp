import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { createApp, openRoutes } from "../app.tsx";
import { connect } from "../db.ts";
import { freshCompany, lastCode, resetAuth } from "../auth/test-helpers.ts";
import type { Live } from "../live.ts";
import { outbox } from "../mail/send.ts";
import { schemaFor } from "../tables/apply.ts";
import { mountRoutes, type Env, type RouteDef } from "./routes.ts";

// The pages through the service (F8), from Bike 1's sign-in, sign-up, tenancy, access, pages and logout flows: plain
// forms and redirects, so each step is a request with its address and cookies.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
beforeAll(() => resetAuth(sql, "tweb"));
beforeEach(() => void outbox().splice(0));

const ROOT = "localhost:3200";
const boom: RouteDef = { method: "get", path: "/e2e-error", access: "company", handle: () => { throw new Error("boom"); } };
const adminOnly: RouteDef = { method: "get", path: "/e2e-admin", access: "admin", handle: (c) => c.text("admins only") };
const adminPart: RouteDef = { method: "get", path: "/e2e-admin/part", access: "admin", partOf: "/e2e-admin", handle: (c) => c.text("part") };
let notices: ((c: { company: string; changeSet: string; sheets: string[] }) => void)[] = [];
const live = { on: (_company: string, fn: (typeof notices)[number]) => (notices.push(fn), () => void (notices = notices.filter((f) => f !== fn))) } as unknown as Live;
const app = createApp({ sql, rootHost: ROOT, live, hosted: { routes: [boom, adminOnly, adminPart] } });

// A browser, as far as these pages need one: cookies kept per address, redirects not followed.
export class Browser {
  jar = new Map<string, Map<string, string>>();
  constructor(private ip = "10.20.0.1") {}
  async go(host: string, path: string, form?: Record<string, string>, headers: Record<string, string> = {}) {
    const cookies = [...(this.jar.get(host) ?? new Map())].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await app.request(path, {
      method: form ? "POST" : "GET",
      headers: { host, "x-forwarded-for": this.ip, "user-agent": "Mozilla/5.0 (Macintosh) Chrome/130.0", ...(cookies ? { cookie: cookies } : {}), ...headers },
      ...(form ? { body: new URLSearchParams(form) } : {}),
    });
    const set = res.headers.getSetCookie();
    const mine = this.jar.get(host) ?? new Map<string, string>();
    for (const line of set) {
      const [pair] = line.split(";");
      const [k, ...v] = pair!.split("=");
      if (/max-age=0/i.test(line) || /expires=Thu, 01 Jan 1970/i.test(line)) mine.delete(k!.trim());
      else mine.set(k!.trim(), v.join("="));
    }
    this.jar.set(host, mine);
    return { res, status: res.status, location: res.headers.get("location"), html: await res.text() };
  }
}

const hostOf = (address: string) => `${address}.${ROOT}`;
const signIn = async (b: Browser, address: string, email: string) => {
  const host = hostOf(address);
  expect((await b.go(host, "/login", { email })).location).toBe("/code");
  return b.go(host, "/code", { intent: "verify", code: lastCode(email) });
};

describe("every page and part is declared with its access", () => {
  it("serves only the routes in the lists, besides the health check, the files, MCP and the server-sent events", () => {
    const declared = new Set([...openRoutes, boom, adminOnly, adminPart].map((r) => `${r.method.toUpperCase()} ${r.path}`));
    const infra = new Set(["GET /healthz", "GET /assets/:file", "POST /mcp", "GET /mcp", "DELETE /mcp"]);
    const served = app.routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path}`);
    expect(served.filter((r) => !declared.has(r) && !infra.has(r))).toEqual([]);
  });

  it("refuses a part whose access differs from its page's, or that names no page", () => {
    const deps = { sql, rootHost: ROOT, now: () => new Date(), production: false };
    const page: RouteDef = { method: "get", path: "/p", access: "admin", handle: (c) => c.text("") };
    expect(() => mountRoutes(new Hono<Env>(), deps, [page, { ...page, path: "/p/part", partOf: "/p", access: "person" }], { notFound: (c) => c.text("") })).toThrow(
      "The part GET /p/part must have its page's access (admin), not person.",
    );
    expect(() => mountRoutes(new Hono<Env>(), deps, [{ ...page, path: "/q/part", partOf: "/q" }], { notFound: (c) => c.text("") })).toThrow("names no page /q");
  });

  it("every part of the open Bike names a page with its access", () => {
    for (const r of openRoutes.filter((x) => x.partOf)) {
      const page = openRoutes.find((p) => !p.partOf && p.path === r.partOf);
      expect(page?.access, r.path).toBe(r.access);
    }
  });
});

describe("1a → 1c → Home at a company's address", () => {
  it("signs Ada in with an email code and shows Home in the frame", async () => {
    const { address, email } = await freshCompany(sql, "tweb");
    const b = new Browser();
    expect((await b.go(hostOf(address), "/home")).location).toBe("/login");
    const login = await b.go(hostOf(address), "/login");
    expect(login.html).toContain("Welcome back");
    expect(login.html).toContain("Continue with email");
    expect((await b.go(hostOf(address), "/login", { email })).location).toBe("/code");
    const code = await b.go(hostOf(address), "/code");
    expect(code.html).toContain("Check your email");
    expect(code.html).toContain(`We sent a 6-character code to <b class="font-medium text-[#09090B]">${email}</b>`);
    const done = await b.go(hostOf(address), "/code", { intent: "verify", code: lastCode(email) });
    expect(done.location).toBe("/home");
    const home = await b.go(hostOf(address), "/home");
    expect(home.status).toBe(200);
    expect(home.html).toContain(`${address} Labs`);
    expect(home.html).toContain("Ada Admin");
    expect(home.html).toContain("Audit log"); // an admin's sidebar
  });

  it("1d: a wrong code says how many tries are left, and an expired one offers a new code", async () => {
    const { address, email } = await freshCompany(sql, "tweb");
    const b = new Browser("10.20.0.2");
    await b.go(hostOf(address), "/login", { email });
    const wrong = await b.go(hostOf(address), "/code", { intent: "verify", code: "AAAAAA" === lastCode(email).replace("-", "") ? "BBBBBB" : "AAAAAA" });
    expect(wrong.status).toBe(400);
    expect(wrong.html).toContain("That code doesn’t match. 4 tries left before we send a new one.");
    await sql.unsafe(`update "${schemaFor(address)}".auth_codes set expires_at = now() - interval '1 minute'`);
    const expired = await b.go(hostOf(address), "/code", { intent: "verify", code: lastCode(email) });
    expect(expired.html).toContain("That code has expired.");
    expect(expired.html).toContain("Send a new code");
    const resent = await b.go(hostOf(address), "/code", { intent: "resend" });
    expect(resent.html).toContain("We sent a 6-character code");
    expect((await b.go(hostOf(address), "/code", { intent: "verify", code: lastCode(email) })).location).toBe("/home");
  });

  it("an employee gets no admin items and no admin page", async () => {
    const { address } = await freshCompany(sql, "tweb");
    await sql.unsafe(`insert into "${schemaFor(address)}".people (id, name, email) values (gen_random_uuid(), 'Maya Chen', 'maya@here.dev')`);
    const b = new Browser("10.20.0.3");
    await signIn(b, address, "maya@here.dev");
    const home = await b.go(hostOf(address), "/home");
    expect(home.html).toContain("Maya Chen");
    expect(home.html).not.toContain("Audit log");
    expect((await b.go(hostOf(address), "/e2e-admin")).status).toBe(404);
    expect((await b.go(hostOf(address), "/e2e-admin/part", undefined, { "hx-request": "true" })).status).toBe(404);
  });

  it("a part asked for without a session sends the window to sign in", async () => {
    const { address } = await freshCompany(sql, "tweb");
    const r = await new Browser().go(hostOf(address), "/e2e-admin/part", undefined, { "hx-request": "true" });
    expect(r.status).toBe(401);
    expect(r.res.headers.get("hx-redirect")).toBe("/login");
  });

  it("the name's menu has the email, then Log out, which ends this address's session only", async () => {
    const a = await freshCompany(sql, "tweb");
    const other = await freshCompany(sql, "tweb", a.email);
    const b = new Browser("10.20.0.4");
    await signIn(b, a.address, a.email);
    await signIn(b, other.address, a.email);
    const home = await b.go(hostOf(a.address), "/home");
    expect(home.html.indexOf(a.email)).toBeLessThan(home.html.indexOf("Log out"));
    expect((await b.go(hostOf(a.address), "/logout", {})).location).toBe("/login");
    expect((await b.go(hostOf(a.address), "/home")).location).toBe("/login");
    expect((await b.go(hostOf(other.address), "/home")).status).toBe(200);
  });
});

describe("tenancy by address", () => {
  it("a session doesn't reach another company, even with its cookie copied over", async () => {
    const fern = await freshCompany(sql, "tweb");
    const acme = await freshCompany(sql, "tweb");
    const b = new Browser("10.20.0.5");
    await signIn(b, fern.address, fern.email);
    expect(b.jar.get(hostOf(acme.address))).toBeUndefined();
    b.jar.set(hostOf(acme.address), new Map(b.jar.get(hostOf(fern.address))));
    expect((await b.go(hostOf(acme.address), "/home")).location).toBe("/login");
  });

  it("a form posted from another site is refused", async () => {
    const { address, email } = await freshCompany(sql, "tweb");
    const r = await new Browser().go(hostOf(address), "/login", { email }, { origin: "https://evil.test" });
    expect(r.status).toBe(403);
  });

  it("a forged hand-off token gives no session", async () => {
    const { address } = await freshCompany(sql, "tweb");
    const b = new Browser();
    expect((await b.go(hostOf(address), "/handoff?t=forged")).location).toBe("/login");
    expect(b.jar.get(hostOf(address))?.has("bike_session")).toBeFalsy();
  });

  it("the health check answers on any address", async () => {
    for (const host of [ROOT, hostOf("nobody-here"), "elsewhere.test"]) expect((await new Browser().go(host, "/healthz")).status).toBe(200);
  });
});

describe("the ways in that aren't pages", () => {
  it("Bike's MCP server: a session is no key, and nothing opens by GET", async () => {
    const { address, email } = await freshCompany(sql, "tweb");
    const b = new Browser("10.20.3.1");
    await signIn(b, address, email);
    const cookies = [...b.jar.get(hostOf(address))!].map(([k, v]) => `${k}=${v}`).join("; ");
    const post = await app.request("/mcp", { method: "POST", headers: { host: hostOf(address), cookie: cookies, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
    expect(post.status).toBe(401);
    expect((await app.request("/mcp", { headers: { host: hostOf(address), cookie: cookies } })).status).toBe(405);
  });

  it("internal paths can't be reached by URL on any address", async () => {
    const { address } = await freshCompany(sql, "tweb");
    for (const [host, path] of [[ROOT, "/ws/acme/home"], [hostOf(address), "/ws/acme/home"], [hostOf(address), "/site/signup"], [hostOf(address), "/signup"]] as const)
      expect((await new Browser().go(host, path)).status, `${host}${path}`).toBe(404);
  });

  it("the health check says ok and nothing else", async () => {
    expect((await new Browser().go(hostOf("nobody-here"), "/healthz")).html).toBe("ok");
  });

  it("the sign-in page is a box with a line on white, with no shadow", async () => {
    const { address } = await freshCompany(sql, "tweb");
    const html = (await new Browser().go(hostOf(address), "/login")).html;
    expect(html).toMatch(/<main class="[^"]*\bbg-white\b/);
    const section = html.match(/<section [^>]*class="([^"]*)"/)![1]!;
    expect(section).toContain("border border-line");
    expect(section).not.toMatch(/shadow/);
  });
});

describe("pages for what isn't there or goes wrong", () => {
  it("X4: an address with no company is answered as not found with its card", async () => {
    const r = await new Browser().go(hostOf("fernwod"), "/home");
    expect(r.status).toBe(404);
    expect(r.html).toContain("No workspace at this address");
    expect(r.html).toContain("Check the address, or ask your admin for your company’s Bike address.");
  });

  it("an address with no page: the card on a company's address, with Go to Home", async () => {
    const { address } = await freshCompany(sql, "tweb");
    const r = await new Browser().go(hostOf(address), "/no-such-page");
    expect(r.status).toBe(404);
    expect(r.html).toContain("Page not found");
    expect(r.html).toContain("There’s nothing at this address.");
    expect(r.html).toContain("Go to Home");
  });

  it("something going wrong says so plainly, with Try again and Sign in again", async () => {
    const { address } = await freshCompany(sql, "tweb");
    const quiet = console.error;
    console.error = () => {};
    try {
      const r = await new Browser().go(hostOf(address), "/e2e-error");
      expect(r.status).toBe(500);
      expect(r.html).toContain("Something went wrong");
      expect(r.html).toContain("Please try again.");
      expect(r.html).toContain("Try again");
      expect(r.html).toContain('href="/login"');
    } finally {
      console.error = quiet;
    }
  });
});

describe("the page kit", () => {
  it("shows every part live in the gallery, but not in production", async () => {
    const r = await new Browser().go(ROOT, "/gallery");
    expect(r.status).toBe(200);
    for (const part of ["Buttons", "Fields", "The code", "The sign-in card", "The frame", "Log out"]) expect(r.html).toContain(part);
    const prod = createApp({ sql, rootHost: ROOT, production: true });
    expect((await prod.request("/gallery", { headers: { host: ROOT } })).status).toBe(404);
  });

  it("serves its stylesheet's build, HTMX, Alpine and the feature scripts", async () => {
    for (const f of ["htmx.min.js", "alpine.min.js", "code-boxes.js", "live.js", "favicon.svg"]) expect((await app.request(`/assets/${f}`)).status, f).toBe(200);
    expect((await app.request("/assets/../package.json")).status).toBe(404);
  });

  it("passes a company's change notices to its open pages, which sheets only", async () => {
    const { address, email } = await freshCompany(sql, "tweb");
    const b = new Browser("10.20.2.1");
    await signIn(b, address, email);
    const cookies = [...b.jar.get(hostOf(address))!].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await app.request("/events", { headers: { host: hostOf(address), cookie: cookies } });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    await new Promise((r) => setTimeout(r, 20));
    for (const n of notices) n({ company: address, changeSet: "x", sheets: ["spend/purchases"] });
    const { value } = await reader.read();
    expect(new TextDecoder().decode(value)).toContain('event: change\ndata: {"sheets":["spend/purchases"]}');
    await reader.cancel();
  });
});
