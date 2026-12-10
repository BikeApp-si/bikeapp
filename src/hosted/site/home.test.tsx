import { asApp } from "../../../test/app-role.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";

// The home page goes live with the chosen page's exact words: the F home page (Dec 8), reworked in site round S1b and
// chosen on Dec 9. Its visible text equals home-words.txt, so a change to its words is a change to that file too. Its header and footer are the site's own (the home page's menu and links must lead to every page),
// so they are left out of the comparison on both sides, as are the first fold's buttons (Start free, Watch videos, Book a 30-minute setup).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });

const WORDS = fileURLToPath(new URL("./home-words.txt", import.meta.url));

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", "#x27": "'", nbsp: " " };

// What a reader sees: no head, scripts, styles or tags; entities read; whitespace as one space.
export function visibleText(html: string): string {
  return html
    .replace(/<header[\s\S]*?<\/header>/gi, " ")
    .replace(/<a[^>]*data-github[\s\S]*?<\/a>/gi, " ")
    .replace(/<form[\s\S]*?<\/form>/gi, " ")
    .replace(/<div data-cta[\s\S]*?<\/div>/gi, " ")
    .replace(/<dialog[\s\S]*?<\/dialog>/gi, " ")
    .replace(/<section data-shots[\s\S]*?<\/section>/gi, " ")
    .replace(/\{\/\* The app itself[^}]*\*\/\}/g, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " ")
    .replace(/<head[\s\S]*?<\/head>/gi, " ")
    .replace(/<helmet[\s\S]*?<\/helmet>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(#?[a-z0-9]+);/gi, (m, e: string) => ENTITIES[e.toLowerCase()] ?? m)
    .replace(/\s+/g, " ")
    .trim();
}

describe("the home page", () => {
  it("reads exactly as the chosen page, word for word", async () => {
    const res = await app.request("/", { headers: { host: ROOT } });
    expect(res.status).toBe(200);
    expect(visibleText(await res.text())).toBe(readFileSync(WORDS, "utf8").trim());
  });

  it("leads to pages that exist: the first fold's two buttons, log in, pricing, security, docs, videos", async () => {
    const html = await (await app.request("/", { headers: { host: ROOT } })).text();
    const cta = html.match(/<div data-cta[\s\S]*?<\/div>/)![0];
    expect(cta.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()).toBe("Start free → ▶ Watch videos Book a 30-minute setup");
    expect(cta).toContain('href="/contact?topic=setup"');
    expect(cta).toContain('href="/signup"');
    expect(cta).toContain('href="/videos"');
    expect(html).not.toContain('name="email"');
    for (const href of ["/login", "/signup", "/pricing", "/security", "/docs", "/llms.txt", "/performance", "/videos", "https://github.com/BikeApp-si/bikeapp"]) expect(html, href).toContain(`href="${href}"`);
    expect(html).not.toMatch(/href="#(signin|signup|pricing|security|docs|llms|perf)"/);
  });

  it("serves Geist from the site's own files, and nothing outside them", async () => {
    const font = await app.request("/site/Geist-Variable.woff2", { headers: { host: ROOT } });
    expect(font.status).toBe(200);
    expect(font.headers.get("content-type")).toBe("font/woff2");
    expect((await app.request("/site/..%2Froutes.tsx", { headers: { host: ROOT } })).status).toBe(404);
  });

  it("isn't on a company's address", async () => {
    const res = await app.request("/site/Geist-Variable.woff2", { headers: { host: `nowhere-co.${ROOT}` } });
    expect(res.status).toBe(404);
  });
});
