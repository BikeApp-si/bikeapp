import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { db, host, ROOT, signIn } from "./helpers.ts";

// Every route, over HTTP, as the wrong person, workspace or host: an employee, an admin who didn't write the
// chat, Acme's admin with Fernwood's ids, Wade's session at Acme's address, and no session. Each answers
// 404 or sends to log in, with nothing of the file in it. A route left out of ROUTES fails the first test.
// Freewheel: on fernwood-access, Fernwood with a report of Wade's (e2e/seeds/access.ts), as Bike 1's seed gives
// Fernwood his reports. Every page and part is declared in one list with its access (src/web/routes.ts), so besides
// the files below, every signed-in route is also swept here: none opens with no session, and no admin route opens for
// an employee.
const FW = "fernwood-access";

// The routes that answer with a file rather than a page (Bike 1's route.ts files), by Freewheel's paths.
const ROUTES = [
  "/audit.csv",
  "/a/:app/export",
  "/ontology/download",
  "/reports/:id/csv",
  "/reports/:id/pdf",
  "/handoff",
  "/setup/template.csv",
  "/accounts/sales/:id/pdf",
  "/accounts/purchases/:id/pdf",
  "/accounts/statements/:which/csv",
  // The company's logo as Settings shows it, for admins (Bike 1 drew it from the open logo route).
  "/settings/logo.img",
];
// Open to everyone on purpose, holding nothing of any company: the company's logo (in its emails), Bike's mark in
// emails, and, on the root address when the hosted service is in this copy, the website's files: /llms.txt, robots,
// the sitemap, the icons and preview image, the site's own files and /github-stars (the header's GitHub badge).
const PUBLIC = ["/logo.png", "/email-logo.png"];
const SITE = ["/llms.txt", "/robots.txt", "/sitemap.xml", "/favicon.ico", "/icon.svg", "/apple-icon.png", "/og.png", "/site/:file", "/github-stars"];
// Opened by an admin's key, not a session (M36): tested here below, and in src/mcp's tests. Not in the route list:
// the service mounts it beside the pages (src/app.tsx).
// const BY_KEY = ["mcp"];

type Route = { method: "get" | "post"; path: string; access: "root" | "company" | "person" | "admin"; partOf: string | null };
let listed: Route[] | undefined;
const routes = (): Route[] => {
  const file = path.join(tmpdir(), `freewheel-routes-${process.pid}.json`);
  if (!listed) execFileSync("pnpm", ["exec", "tsx", "e2e/lib/access-routes.ts", file], { stdio: "ignore" });
  return (listed ??= JSON.parse(readFileSync(file, "utf8")) as Route[]);
};
const isFile = (p: string) => /\.[a-z]+$|\/(csv|pdf|download|export|:file)$/.test(p) || p === "/handoff" || p === "/github-stars";

const id: Record<string, string> = {};
test.beforeAll(async () => {
  const sql = db();
  const one = async (q: Promise<readonly Record<string, unknown>[]>) => String((await q)[0]!.id);
  // Apps are opened by their key in Freewheel (/a/<key>).
  id.contracts = await one(sql.unsafe(`select a.key as id from co_fernwood_access.apps a join co_fernwood_access.app_versions v on v.app = a.id and v.version = a.version where v.file ->> 'name' = 'Customer contracts'`));
  id.timeOff = await one(sql.unsafe(`select a.key as id from co_fernwood_access.apps a join co_fernwood_access.app_versions v on v.app = a.id and v.version = a.version where v.file ->> 'name' = 'Time off'`));
  // Freewheel has no uploads on rows yet (plan §9j F18, decided Dec 7: built before switch-over), so there is no
  // contract's file to open; its route is not served.
  id.report = await one(sql.unsafe(`select r.id from co_fernwood_access.reports r join co_fernwood_access.people p on p.id = r.author where p.email = 'wade@fernwood.dev' and r.first_id is null limit 1`));
  // The books (A3–A5), on fernwood-books: Northwind's invoice and Rao's bill.
  id.invoice = await one(sql.unsafe(`select id from co_fernwood_books.book_documents where kind = 'invoice'`));
  id.bill = await one(sql.unsafe(`select id from co_fernwood_books.book_documents where kind = 'bill'`));
  await sql.end();
});

// Not opened: a 404, or a redirect to log in. And nothing of what was asked for in the body.
async function shut(request: APIRequestContext, url: string, not: string[] = []) {
  const res = await request.get(url, { maxRedirects: 0 });
  const where = res.headers()["location"] ?? "";
  expect([404, 307, 303].includes(res.status()) && (res.status() === 404 || where.endsWith("/login")), `${url} → ${res.status()} ${where}`).toBe(true);
  const body = await res.text();
  for (const s of ["Northwind", "Spend by team", "%PDF", ...not]) expect(body, `${url} said ${s}`).not.toContain(s);
}
const signedIn = async (page: Page, sub: string, email: string) => (await signIn(page, sub, email), page.request);
// A route's path with its parts filled: an app, a made-up id, a statement.
const filled = (p: string) => p.replace(":app", id.contracts!).replace(":which", "tax").replace(/:[a-z]+/gi, "00000000-0000-4000-8000-000000000000");

test("every route is in this file", () => {
  const all = routes();
  const found = [...new Set(all.filter((r) => r.method === "get" && isFile(r.path)).map((r) => r.path))];
  const site = all.some((r) => r.path === "/og.png") ? SITE : [];
  expect(found.sort()).toEqual([...ROUTES, ...PUBLIC, ...site].sort());
  // And every signed-in route is one of the four kinds of access the guard knows.
  for (const r of all) expect(["root", "company", "person", "admin"], r.path).toContain(r.access);
});

test("Bike's MCP server: an admin's session is no key, and nothing opens by GET", async ({ page }) => {
  const request = await signedIn(page, FW, "wade@fernwood.dev");
  const res = await request.post(host(FW, "/mcp"), { data: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_apps", arguments: {} } } });
  expect(res.status()).toBe(401);
  expect(await res.text()).not.toContain("Customer contracts");
  expect((await request.get(host(FW, "/mcp"), { maxRedirects: 0 })).status()).toBe(405);
});

test("Maya, an employee: no admin download, no hidden capability, no one else's report or file", async ({ page }) => {
  const r = await signedIn(page, FW, "maya@fernwood.dev");
  for (const p of ["/audit.csv", "/ontology/download", "/ontology/download?version=1", `/a/${id.contracts}/export`, `/reports/${id.report}/csv`, `/reports/${id.report}/pdf`]) await shut(r, host(FW, p));
  // Every admin page and part, the same.
  for (const route of routes().filter((x) => x.method === "get" && x.access === "admin")) await shut(r, host(FW, filled(route.path)));
  // What she may open still opens.
  expect((await r.get(host(FW, `/a/${id.timeOff}/export`))).status()).toBe(200);
});

test("Lena, an admin: not Wade's report", async ({ page }) => {
  const r = await signedIn(page, FW, "lena@fernwood.dev");
  for (const p of [`/reports/${id.report}/csv`, `/reports/${id.report}/pdf`]) await shut(r, host(FW, p));
  expect((await r.get(host(FW, "/audit.csv"))).status()).toBe(200);
});

test("Acme's admin, with Fernwood's ids at Acme's address", async ({ page }) => {
  const r = await signedIn(page, "acme", "sam@acme.test");
  for (const p of [`/a/${id.contracts}/export`, `/reports/${id.report}/csv`, `/reports/${id.report}/pdf`]) await shut(r, host("acme", p), ["fernwood"]);
  // Acme's own log and Ontology say nothing of Fernwood.
  for (const p of ["/audit.csv", "/ontology/download"]) {
    const res = await r.get(host("acme", p));
    expect(res.status()).toBe(200);
    expect((await res.text()).toLowerCase()).not.toContain("fernwood");
  }
});

test("Wade's session at Acme's address, and no session at all", async ({ page, request }) => {
  const r = await signedIn(page, FW, "wade@fernwood.dev");
  for (const p of ["/audit.csv", `/reports/${id.report}/csv`]) await shut(r, host("acme", p));
  for (const p of ["/audit.csv", "/ontology/download", "/ontology/download?version=1", `/a/${id.contracts}/export`, `/reports/${id.report}/csv`, `/reports/${id.report}/pdf`]) await shut(request, host(FW, p));
  // Every signed-in page and part, read or written, with no session: to log in, or (a part) a 401 that says so.
  for (const route of routes().filter((x) => x.access === "person" || x.access === "admin")) {
    const url = host(FW, filled(route.path));
    if (route.method === "get") await shut(request, url);
    else {
      const res = await request.post(url, { maxRedirects: 0, form: { x: "1" } });
      expect([303, 401].includes(res.status()) && (res.headers()["location"] ?? res.headers()["hx-redirect"] ?? "").endsWith("/login") || res.status() === 401, `POST ${route.path} → ${res.status()}`).toBe(true);
    }
  }
});

// The books' files: none for an employee with no part in the books, for Acme's admin with Fernwood's ids, for Wade's
// session at Acme's address, or for no session; Wade, an admin, gets them.
// Freewheel: the GST return is the "tax" statement (its pack names it), and statements download as CSV only; Bike 1's
// statement PDF isn't built (no §9j line).
test("the books' PDFs and statements open only for the books' people of their own company", async ({ page, browser, request }) => {
  const books = [`/accounts/sales/${id.invoice}/pdf`, `/accounts/purchases/${id.bill}/pdf`, "/accounts/statements/tax/csv?from=2026-11-01&to=2026-11-30", "/accounts/statements/balance-sheet/csv?from=2026-11-01&to=2026-11-30"];
  const maya = await signedIn(page, "fernwood-books", "maya@fernwood.dev");
  for (const p of books) await shut(maya, host("fernwood-books", p), ["Northwind Traders", "Rao Associates"]);
  for (const p of books) await shut(request, host("fernwood-books", p), ["Northwind Traders", "Rao Associates"]);
  const acme = await signedIn(await (await browser.newContext()).newPage(), "acme", "sam@acme.test");
  for (const p of books.slice(0, 2)) await shut(acme, host("acme", p), ["Northwind Traders", "Rao Associates"]);
  expect(await (await acme.get(host("acme", "/accounts/statements/tax/csv?from=2026-11-01&to=2026-11-30"))).text()).not.toContain("Northwind");
  const wade = await signedIn(await (await browser.newContext()).newPage(), "fernwood-books", "wade@fernwood.dev");
  for (const p of books.slice(0, 2)) await shut(wade, host("acme", p), ["Northwind Traders", "Rao Associates"]);
  expect((await wade.get(host("fernwood-books", books[0]!))).headers()["content-type"]).toBe("application/pdf");
  expect(await (await wade.get(host("fernwood-books", books[2]!))).text()).toContain("3.1(a) Outward taxable supplies,25000.00");
});

test("a forged hand-off token gives no session; the template holds no workspace data", async ({ page, browser, request }) => {
  const res = await request.get(host(FW, "/handoff?t=forged-token"), { maxRedirects: 0 });
  expect(res.headers()["location"]).toMatch(/\/login$/);
  expect(res.headers()["set-cookie"] ?? "").not.toContain("bike_session");
  // The brief's example file, the same at every address: nothing of the workspace asking.
  // Freewheel: the template is part of setup, for admins (src/setup/page.tsx), so each company's admin fetches it;
  // with no session it isn't given.
  const fw = await signedIn(page, FW, "wade@fernwood.dev");
  const acme = await signedIn(await (await browser.newContext()).newPage(), "acme", "sam@acme.test");
  const fwText = await (await fw.get(host(FW, "/setup/template.csv"))).text();
  expect(fwText).toContain(",");
  expect(await (await acme.get(host("acme", "/setup/template.csv"))).text()).toBe(fwText);
  await shut(request, host(FW, "/setup/template.csv"));
  expect((await request.get(`${ROOT}/setup/template.csv`, { maxRedirects: 0 })).status()).not.toBe(200);
});
