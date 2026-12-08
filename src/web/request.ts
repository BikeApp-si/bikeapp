// What a request says about where it came from, for sign-in limits and the code email.
import type { Context } from "hono";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { RequestMeta } from "../auth/signin.ts";
import type { Deps } from "./routes.ts";
import { instanceUrl, singleMode } from "./host.ts";

// Behind the proxy (Caddy), the last X-Forwarded-For entry is the one the proxy added; earlier ones can be made up.
export function clientIp(c: Context): string {
  const forwarded = c.req.header("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean).at(-1);
  if (forwarded) return forwarded;
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

export const requestMeta = (c: Context): RequestMeta => ({ ip: clientIp(c), userAgent: c.req.header("user-agent") ?? null, city: null });

// Cookies are Secure everywhere but local development, and on a company's own server whenever its address is https.
export const secureCookies = (d: Pick<Deps, "rootHost">) => singleMode() ? instanceUrl().startsWith("https:") : !/^localhost(:\d+)?$|\.localhost(:\d+)?$/.test(d.rootHost);
