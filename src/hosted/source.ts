// Where a company first heard of Bike (Dec 10): a page of the site opened with ?ref=<word> (or utm_source=<word>)
// remembers that word for 30 days in one cookie on the root address; with no word, the host of the site that linked
// there. Nothing else is kept: no tracking scripts, no full addresses. Sign-up saves it with the sign-up and the
// company (signup.ts); the start-of-day check lists it (new-companies.ts).
import { getCookie, setCookie } from "hono/cookie";
import { PUBLIC_DOMAIN } from "../web/host.ts";
import { secureCookies } from "../web/request.ts";
import type { Ctx, Deps } from "../web/routes.ts";

export const SOURCE_COOKIE = "bike_source";
const DAYS = 30;
const WORD = /^[a-z0-9_-]{1,40}$/;
const HOST = /^(?=.{1,100}$)[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// A ref word as given, lower case; anything longer or with other characters is ignored.
export function sourceWord(raw: string | null | undefined): string | null {
  const w = (raw ?? "").trim().toLowerCase();
  return WORD.test(w) ? w : null;
}

// The linking site's host, not Bike's own addresses.
export function referrerHost(referer: string | null | undefined, rootHost: string): string | null {
  let host: string;
  try {
    host = new URL(referer ?? "").hostname.toLowerCase();
  } catch {
    return null;
  }
  const own = [rootHost.split(":")[0]!.toLowerCase(), PUBLIC_DOMAIN];
  if (!HOST.test(host) || own.some((h) => host === h || host.endsWith(`.${h}`))) return null;
  return host;
}

// A word or a host, as the cookie may hold it.
export const isSource = (v: string | null | undefined): v is string => !!v && (WORD.test(v) || HOST.test(v));

export function sourceOfVisit(q: { ref?: string | undefined; utmSource?: string | undefined; referer?: string | undefined }, rootHost: string): string | null {
  return sourceWord(q.ref) ?? sourceWord(q.utmSource) ?? referrerHost(q.referer, rootHost);
}

// The first source only: once remembered, later visits leave it.
export function rememberSource(c: Ctx, d: Deps): void {
  if (isSource(getCookie(c, SOURCE_COOKIE))) return;
  const source = sourceOfVisit({ ref: c.req.query("ref"), utmSource: c.req.query("utm_source"), referer: c.req.header("referer") }, d.rootHost);
  if (source) setCookie(c, SOURCE_COOKIE, source, { httpOnly: true, sameSite: "Lax", secure: secureCookies(d), path: "/", maxAge: DAYS * 86_400 });
}

export function sourceOf(c: Ctx): string | null {
  const v = getCookie(c, SOURCE_COOKIE);
  return isSource(v) ? v : null;
}
