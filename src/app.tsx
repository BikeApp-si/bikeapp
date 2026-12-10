// Freewheel's one service: every page, the kernel's ways in and the health check answer here. Pages are drawn on the
// server with Hono's JSX as a template language; nothing renders in the browser. Every page and part is declared in a
// route list and mounted behind its access (web/routes.ts).
import { Hono } from "hono";
import type { Child } from "hono/jsx";
import type postgres from "postgres";
import type { Live } from "./live.ts";
import { mcpRoute } from "./mcp/http.ts";
import { oauthRoutes } from "./mcp/oauth.tsx";
import { serveAsset } from "./web/assets.ts";
import { galleryRoutes } from "./web/pages/gallery.tsx";
import { KernelError } from "./kernel/company.ts";
import { appRoutes } from "./web/pages/app.tsx";
import { tidyRoutes } from "./web/pages/tidy.tsx";
import { fileRoutes } from "./web/pages/files.tsx";
import { customizeRoutes } from "./web/pages/customize.tsx";
import { commandRoutes } from "./web/pages/commands.tsx";
import { homeRoutes } from "./web/pages/home.tsx";
import { statementRoutes } from "./web/accounts/statements.tsx";
import { accountsRoutes } from "./web/pages/accounts.tsx";
import { auditRoutes } from "./web/pages/audit.tsx";
import { inboxRoutes } from "./web/pages/inbox.tsx";
import { ontologyRoutes } from "./web/pages/ontology.tsx";
import { peopleRoutes } from "./web/pages/people.tsx";
import { settingsRoutes } from "./web/pages/settings.tsx";
import { ErrorCard, frameRoutes, NoCompanyCard, NotFoundCard, NotSetUpCard } from "./web/pages/frame.tsx";
import { singleMode } from "./web/host.ts";
import { signInRoutes } from "./web/pages/signin.tsx";
import { emailRoutes, mountInbound } from "./web/pages/email.tsx";
import { emailInRoutes } from "./web/pages/email-in.tsx";
import type { EmailInReader } from "./kernel/email-in.ts";
import type { Reader } from "./kernel/replies.ts";
import { mountRoutes, placeOf, type Ctx, type Env, type RouteDef } from "./web/routes.ts";
import { guard, inCompany, SYSTEM, withOwner } from "./tenancy.ts";

export function Page({ title, children }: { title: string; children?: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
      </head>
      <body>{children}</body>
    </html>
  );
}

// sql: the database, for everything past the health check; rootHost: the address companies are under (bikeapp.si,
// or localhost:3200 in development); now: the clock, for tests; readSql: the read-only copy (F7); live: the change
// notices for open pages (F7); hosted: the hosted service's own pages on the root address (sign-up, the website),
// kept out of the open Bike; production: hides the component gallery.
// owner: the database's owner, which alone builds and changes tables (installing an app); sql builds them itself
// without it.
export type AppOptions = {
  sql?: postgres.Sql;
  owner?: postgres.Sql;
  readSql?: postgres.Sql;
  rootHost?: string;
  now?: () => Date;
  live?: Live;
  // notFound: the root address's own "Page not found" (the website's), in place of the card.
  hosted?: { routes: RouteDef[]; notFound?: (c: Ctx) => Response | Promise<Response> };
  production?: boolean;
  // Reads an email reply into planned changes (the AI's, F16); none until then.
  reader?: Reader;
  // Reads an email to an app's address into a proposed row (the AI's, H2); without one, only its files are filled in.
  emailReader?: EmailInReader;
};

// The pages of the open Bike; the hosted service adds its own.
export const openRoutes: RouteDef[] = [...signInRoutes, ...homeRoutes, ...inboxRoutes, ...auditRoutes, ...ontologyRoutes, ...peopleRoutes, ...accountsRoutes, ...statementRoutes, ...settingsRoutes, ...commandRoutes, ...frameRoutes, ...customizeRoutes, ...appRoutes, ...tidyRoutes, ...fileRoutes, ...galleryRoutes, ...emailRoutes, ...emailInRoutes, ...oauthRoutes];

// F16 · reports asked in plain words: the Reports page, and a report's panel, Save and schedule, Run again, CSV and PDF.
import { reportsRoutes } from "./web/pages/reports.tsx";
openRoutes.push(...reportsRoutes);
// G3 · dashboards from a prompt: the list, a dashboard, and for admins making and changing one.
import { dashboardsRoutes } from "./web/pages/dashboards.tsx";
openRoutes.push(...dashboardsRoutes);

// F16 setup: the setup chat, 2b–2f, and the team CSV template (2g).
import { setupRoutes } from "./setup/page.tsx";
openRoutes.push(...setupRoutes);

// F16 · filter words: the Filter menu's words box, turned into the sheet's filters.
import { filterWordsRoutes } from "./web/pages/filter-words.tsx";
openRoutes.push(...filterWordsRoutes);

// Bike's B as the browser's icons, on every address.
import { brandRoutes } from "./web/brand-routes.ts";
openRoutes.push(...brandRoutes);

// Playwright's way to see the error page (Bike 1's e2e-error): it fails on purpose, only in the flows' own service
// (e2e/env.ts sets E2E_MAIL_PORT), and isn't there anywhere else.
if (process.env.E2E_MAIL_PORT) {
  for (const access of ["root", "company"] as const)
    openRoutes.push({ method: "get", path: "/e2e-error", access, handle: () => { throw new Error("A failure on purpose, for the error page's test"); } });
}

export function createApp(opts: AppOptions = {}) {
  const app = new Hono<Env>();
  const rootHost = (opts.rootHost ?? "localhost:3200").toLowerCase();
  app.get("/healthz", (c) => c.text("ok"));
  app.get("/assets/:file", serveAsset);
  // The uptime monitor's deeper check, as Bike 1's: the database answers, on any address; nothing else said.
  app.get("/healthz/full", async (c) => {
    c.header("cache-control", "no-store");
    const up = opts.sql ? await opts.sql`select 1`.then(() => true, () => false) : false;
    return up ? c.text("ok") : c.text("The database isn’t answering.", 503);
  });
  if (!opts.sql) return app;
  const sql = guard(opts.sql);
  if (opts.owner) withOwner(sql, guard(opts.owner));
  // Caddy asks before it gets a certificate for an address (on_demand_tls, ?domain=): yes for the root address and a
  // company that exists, no for anything else. Caddy's addresses carry no port.
  app.get("/healthz/tls", async (c) => {
    const domain = (c.req.query("domain") ?? "").toLowerCase();
    const place = domain ? await placeOf(sql, domain, rootHost.replace(/:\d+$/, "")) : null;
    return place?.kind === "root" || place?.kind === "company" ? c.text("ok") : c.text("Not here.", 404);
  });
  const deps = { sql, rootHost, now: opts.now ?? (() => new Date()), production: opts.production ?? false, ...(opts.live ? { live: opts.live } : {}) };

  app.post("/mcp", mcpRoute(sql, { rootHost, ...(opts.readSql ? { read: opts.readSql } : {}), ...(opts.now ? { now: opts.now } : {}) }));
  mountInbound(app, sql, opts.reader, deps.now, opts.emailReader);
  app.on(["GET", "DELETE"], "/mcp", (c) => c.body(null, 405, { Allow: "POST" }));

  // The address picks the place; a form posted from another site is refused.
  app.use("*", async (c, next) => {
    // The apps' own server-to-server calls (registering, trading a code) carry no cookie to steal.
    if (c.req.method === "POST" && !["/mcp", "/oauth/register", "/oauth/token"].includes(c.req.path)) {
      const origin = c.req.header("origin");
      if (origin && URL.parse(origin)?.host !== c.req.header("host")) return c.body("Not from this address.", 403);
    }
    const place = await placeOf(sql, c.req.header("host"), rootHost);
    c.set("place", place);
    c.set("person", null);
    // Everything the request does is for the company its address names (none on the root address), as the system
    // until it knows who is signed in (routes.ts).
    await inCompany(place.kind === "company" ? place.co.address : null, SYSTEM, next);
  });

  const notFound = (c: Ctx) => {
    const place = c.get("place");
    if (place?.kind === "nowhere" && singleMode()) return c.html(<NotSetUpCard />, 404);
    if (place?.kind === "nowhere" || place?.kind === "unknown") return c.html(<NoCompanyCard />, 404);
    if (place?.kind === "company") return c.html(<NotFoundCard home={{ href: "/home", label: "Go to Home" }} />, 404);
    if (opts.hosted?.notFound) return opts.hosted.notFound(c);
    return c.html(<NotFoundCard home={opts.hosted ? { href: "https://bikeapp.si/", label: "Go to bikeapp.si" } : { href: "/", label: "Go to Home" }} />, 404);
  };
  mountRoutes(app, deps, [...openRoutes, ...(opts.hosted?.routes ?? [])], { notFound });
  app.notFound((c) => notFound(c as Ctx));
  app.onError((e, c) => {
    // A part the kernel refused (a row that isn't there, or a change the person can't make): its reason, in words.
    if (e instanceof KernelError && c.req.header("hx-request") === "true") return c.text(e.message, 400);
    console.error(e);
    return c.html(<ErrorCard signIn={(c as Ctx).get("place")?.kind === "company"} />, 500);
  });
  return app;
}
