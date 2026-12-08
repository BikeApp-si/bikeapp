// A browser for the page tests, as far as the pages need one: cookies kept per address, redirects not followed, and
// HTMX's requests marked as HTMX sends them.
import type { Hono } from "hono";
import { expect } from "vitest";
import { lastCode } from "../auth/test-helpers.ts";
import type { Env } from "./routes.ts";

export const ROOT = "localhost:3200";
export const hostOf = (address: string) => `${address}.${ROOT}`;

export class Browser {
  jar = new Map<string, Map<string, string>>();
  constructor(
    private app: Hono<Env>,
    private ip = "10.20.0.1",
  ) {}
  async go(host: string, path: string, form?: Record<string, string> | URLSearchParams | FormData, headers: Record<string, string> = {}) {
    const cookies = [...(this.jar.get(host) ?? new Map())].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await this.app.request(path, {
      method: form ? "POST" : "GET",
      headers: { host, "x-forwarded-for": this.ip, "user-agent": "Mozilla/5.0 (Macintosh) Chrome/130.0", ...(cookies ? { cookie: cookies } : {}), ...headers },
      ...(form ? { body: form instanceof URLSearchParams || form instanceof FormData ? form : new URLSearchParams(form) } : {}),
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
  // A part, as HTMX asks for it: a GET, or a POST from the page's own address.
  part(address: string, path: string, form?: Record<string, string> | URLSearchParams | FormData) {
    const host = hostOf(address);
    return this.go(host, path, form ?? (undefined as never), { "hx-request": "true", ...(form ? { origin: `http://${host}` } : {}) });
  }
  async signIn(address: string, email: string) {
    const host = hostOf(address);
    expect((await this.go(host, "/login", { email })).location).toBe("/code");
    return this.go(host, "/code", { intent: "verify", code: lastCode(email) });
  }
}
