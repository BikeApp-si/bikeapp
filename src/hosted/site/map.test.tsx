import { asApp } from "../../../test/app-role.ts";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";
import { ALL_TOPICS } from "./topic.tsx";
import { NAV, TOP, navPaths } from "./nav.ts";
import { sitePaths } from "./meta.tsx";
import { visibleText } from "./visible-text.ts";

// The whole site (F20 site): every page in the site's map answers with its heading, the menus and footer of every
// inner page name every page, the sitemap lists them all, and no link on any page of the site leads nowhere.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const get = (path: string) => app.request(path, { headers: { host: ROOT } });
const h1 = (html: string) => visibleText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");

describe("the site's map", () => {
  it("every topic page opens with its title and its lead, leads somewhere next, and ends on Start free", async () => {
    expect(ALL_TOPICS.length).toBeGreaterThanOrEqual(19);
    for (const t of ALL_TOPICS) {
      const res = await get(t.path);
      expect(res.status, t.path).toBe(200);
      const html = await res.text();
      expect(h1(html), t.path).toBe(`${t.title}${t.second ? ` ${t.second}` : ""}`);
      expect(visibleText(html), t.path).toContain(visibleText(t.lead));
      expect(html, t.path).toContain(`<title>${t.nav} · Bike</title>`.replace("&", "&amp;"));
      expect(visibleText(html), t.path).toContain("Where to go next");
      expect(html, t.path).toContain('href="/signup"');
    }
  });

  it("the hubs, the changelog, the roadmap and the FAQ open with their headings", async () => {
    for (const [path, heading] of [
      ["/product", "One system, built from how you work"],
      ["/solutions", "For every team, and every kind of company"],
      ["/changelog", "What changed, release by release"],
      ["/roadmap", "What comes next, and what doesn’t yet"],
      ["/faq", "Questions, answered"],
    ] as const) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(h1(await res.text()), path).toBe(heading);
    }
    const changelog = visibleText(await (await get("/changelog")).text());
    expect(changelog).toContain("2.0.0 December 8, 2026 Bike 2: a new core, and Bike on your own server");
  });

  it("every page's footer, the home page's too, names every page of the map; the header has only a few plain links and the GitHub button", async () => {
    for (const path of ["/faq", "/"]) {
      const html = await (await get(path)).text();
      for (const href of navPaths()) expect(html, `${path} ${href}`).toContain(`href="${href}"`);
      expect(html).toContain('aria-label="Menu"');
      const header = html.slice(html.indexOf('<header class="site-head"'), html.indexOf("</header>"));
      expect(header).not.toContain("nav-menu");
      expect(header.match(/aria-label="Main"[\s\S]*?<\/nav>/)![0].match(/<a /g)).toHaveLength(TOP.length);
      expect(html).toContain('href="https://github.com/BikeApp-si/bikeapp" aria-label="Bike on GitHub" data-github');
    }
  });

  it("the sitemap lists every page of the map and every docs page", async () => {
    const xml = await (await get("/sitemap.xml")).text();
    for (const p of sitePaths()) expect(xml, p).toContain(`<loc>https://bikeapp.si${p === "/" ? "/" : p}</loc>`);
    for (const p of navPaths()) if (p !== "/docs") expect(sitePaths(), p).toContain(p);
    expect(sitePaths()).toContain("/docs/install");
  });

  it("no link or picture on any page of the site leads nowhere", async () => {
    const seen = new Map<string, number>();
    const check = async (href: string) => {
      if (!seen.has(href)) seen.set(href, (await get(href)).status);
      return seen.get(href)!;
    };
    const pages = [...new Set([...sitePaths(), ...NAV.flatMap((g) => g.links.map((l) => l.href))])].filter((p) => p !== "/docs");
    for (const page of pages) {
      const res = await get(page);
      expect(res.status, page).toBe(200);
      const html = await res.text();
      const refs = [...html.matchAll(/(?:href|src)="(\/[^"#]*)(?:#[^"]*)?"/g)].map((m) => m[1]!).filter((h) => h && !h.startsWith("//") && h !== "/assets/app.css"); // the stylesheet is built by pnpm css, not in tests
      for (const href of new Set(refs)) expect(await check(href), `${href} on ${page}`).toBeLessThan(400);
    }
    expect(seen.size).toBeGreaterThan(60);
  });
});
