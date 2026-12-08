// Every page and every part of a page is declared here, with who may open it, and mounted through one guard: a part
// (what HTMX swaps in) names its page and must carry exactly its page's access, so a part can't be reached past the
// checks of the page it belongs to (routes.test checks every route Hono serves is one of these).
//
// The address picks the place: the root address (sign-up, the website from F17), a company's address, or an address
// with no company. A session belongs to its company's address only.
import type { Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import type postgres from "postgres";
import { personForSession, SESSION_COOKIE, type SignedIn } from "../auth/session.ts";
import { companyAt, onlyCompany, type Company } from "../kernel/directory.ts";
import type { Live } from "../live.ts";
import { parseHost, singleMode } from "./host.ts";
import { askingAs } from "../tenancy.ts";

// root: a page of the root address; company: a company's address, anyone (the sign-in pages); person: signed in at
// this company; admin: signed in, and an admin.
export type Access = "root" | "company" | "person" | "admin";

export type Place = { kind: "root" } | { kind: "company"; co: Company } | { kind: "nowhere"; address: string } | { kind: "unknown" };

export type Deps = { sql: postgres.Sql; rootHost: string; live?: Live; now: () => Date; production: boolean };

export type Env = { Variables: { place: Place; person: SignedIn | null } };
export type Ctx = Context<Env>;

export type RouteDef = {
  method: "get" | "post";
  path: string;
  access: Access;
  // A part names the page it belongs to (its path); it takes that page's access.
  partOf?: string;
  handle: (c: Ctx, d: Deps) => Response | Promise<Response>;
};

export const company = (c: Ctx): Company => {
  const p = c.get("place");
  if (p.kind !== "company") throw new Error("Not at a company's address.");
  return p.co;
};
export const person = (c: Ctx): SignedIn => {
  const p = c.get("person");
  if (!p) throw new Error("Nobody is signed in.");
  return p;
};

export async function placeOf(sql: postgres.Sql, host: string | undefined, rootHost: string): Promise<Place> {
  // The Bike on a company's own server: its one company at every address, or none before first run.
  if (singleMode()) {
    const address = await onlyCompany(sql);
    const co = address ? await companyAt(sql, address) : null;
    return co ? { kind: "company", co } : { kind: "nowhere", address: "" };
  }
  const h = parseHost(host, rootHost);
  if (h.kind === "root") return { kind: "root" };
  if (h.kind === "unknown") return { kind: "unknown" };
  const co = await companyAt(sql, h.subdomain);
  return co ? { kind: "company", co } : { kind: "nowhere", address: h.subdomain };
}

// A part asked for by HTMX gets a 401 that sends the whole window to sign in; a page is redirected.
const isPart = (c: Ctx) => c.req.header("hx-request") === "true";

export type Fallbacks = { notFound: (c: Ctx) => Response | Promise<Response> };

// Checks that each part carries its page's access, then mounts every route behind its guard. Routes on the same
// path for the root address and for a company's address are told apart by the place.
export function mountRoutes(app: Hono<Env>, deps: Deps, routes: RouteDef[], fallbacks: Fallbacks): void {
  const pages = new Map(routes.filter((r) => !r.partOf).map((r) => [`${r.access === "root" ? "root" : "company"} ${r.path}`, r]));
  for (const r of routes) {
    if (!r.partOf) continue;
    const page = pages.get(`${r.access === "root" ? "root" : "company"} ${r.partOf}`) ?? [...pages.values()].find((p) => p.path === r.partOf);
    if (!page) throw new Error(`The part ${r.method.toUpperCase()} ${r.path} names no page ${r.partOf}.`);
    if (page.access !== r.access) throw new Error(`The part ${r.method.toUpperCase()} ${r.path} must have its page's access (${page.access}), not ${r.access}.`);
  }
  const byKey = new Map<string, RouteDef[]>();
  for (const r of routes) byKey.set(`${r.method} ${r.path}`, [...(byKey.get(`${r.method} ${r.path}`) ?? []), r]);
  for (const [key, list] of byKey) {
    const [method, path] = key.split(" ") as ["get" | "post", string];
    app.on(method.toUpperCase(), path, async (c) => {
      const place = c.get("place");
      const route = list.find((r) => (r.access === "root") === (place.kind === "root"));
      if (!route || place.kind === "unknown") return fallbacks.notFound(c);
      if (place.kind === "nowhere") return fallbacks.notFound(c);
      if (route.access === "person" || route.access === "admin") {
        const co = company(c);
        const who = await personForSession(deps.sql, co.address, getCookie(c, SESSION_COOKIE), deps.now());
        if (!who) {
          if (isPart(c)) return c.body(null, 401, { "HX-Redirect": "/login" });
          return c.redirect("/login", 303);
        }
        // Not an admin: the page isn't there for them.
        if (route.access === "admin" && !who.admin) return fallbacks.notFound(c);
        c.set("person", who);
        askingAs(who.id);
      }
      return route.handle(c, deps);
    });
  }
}
