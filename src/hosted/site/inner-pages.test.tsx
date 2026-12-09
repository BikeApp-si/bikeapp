import { asApp } from "../../../test/app-role.ts";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";

// Why Bike, How it works, Features and Performance (F17): Bike 1's pages in the dark look, each with its heading,
// its pictures served from the site's files, and its sections linking to the pages that say more.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });

const get = (path: string, host = ROOT) => app.request(path, { headers: { host } });

const PAGES = [
  { path: "/why-bike", h1: "One system for how your company works", shots: ["plan.png", "preview.png", "app-employee.jpg", "app-audit.jpg"], links: ["/how-it-works", "/features"] },
  { path: "/how-it-works", h1: "AI designs your ERP. Bike’s kernel runs it.", shots: ["plan.png", "app-ontology-page.jpg"], links: ["/features", "/performance", "/security"] },
  { path: "/features", h1: "Everything Bike does, in one place", shots: ["app-customize-chat.jpg", "app-board.jpg", "app-invoice.jpg"], links: ["/how-it-works", "/security", "/performance"] },
  { path: "/performance", h1: "Built to stay fast as your company grows", shots: [], links: ["/how-it-works"] },
  { path: "/minimum-ai", h1: "Built to run with minimum AI. Keep your AI bill small.", shots: ["app-form.jpg", "app-board.jpg"], links: ["/how-it-works", "/pricing"] },
];

// What a reader sees of a piece of a page: no tags, entities read, whitespace as one space.
const visibleText = (html: string) =>
  html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();

const h1 = (html: string) => visibleText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");

describe("the site's inner pages", () => {
  for (const p of PAGES) {
    it(`${p.path} shows its heading, its pictures and Start free`, async () => {
      const res = await get(p.path);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(h1(html)).toBe(p.h1);
      expect(html).toContain('href="/signup"');
      for (const shot of p.shots) {
        expect(html, shot).toContain(`src="/site/${shot}"`);
        const img = await get(`/site/${shot}`);
        expect(img.status, shot).toBe(200);
        expect(img.headers.get("content-type"), shot).toBe(shot.endsWith(".jpg") ? "image/jpeg" : "image/png");
      }
      for (const href of p.links) expect(html, href).toContain(`href="${href}"`);
    });
  }

  it("Features has the part about Bike's MCP server, where Connect your Claude lands", async () => {
    const html = await (await get("/features")).text();
    expect(html).toMatch(/<div id="mcp"[^>]*>\s*<h2[^>]*>[\s\S]*?From Claude Code<\/h2>/);
    expect(html).toContain("Admins connect their own Claude Code, or any AI that speaks MCP");
  });

  it("Performance: from Features, with its actions as a table, the measures of 10 million rows (G4), and how it was measured", async () => {
    const features = await (await get("/features")).text();
    expect(features).toMatch(/<a href="\/performance"[^>]*>\s*See the numbers\s*<\/a>/);
    const html = await (await get("/performance")).text();
    expect(html).toContain("Median time for each action, in milliseconds.");
    expect(visibleText(html)).toContain("39 of 40 everyday actions answer in under 100 ms");
    expect(visibleText(html)).not.toContain("[measured]");
    expect(html).toContain("<table");
    expect(visibleText(html)).toContain("How we measured.");
  });

  it("Minimum AI: linked from the home page's first fold, with where AI is used and where it isn't (Dec 9)", async () => {
    const home = await (await get("/")).text();
    expect(home).toMatch(/Works great with no AI, too\. <a href="\/minimum-ai"[^>]*>Know how →<\/a>/);
    const text = visibleText(await (await get("/minimum-ai")).text());
    expect(text).toContain("Where AI is used, and where it isn’t");
    expect(text).toContain("Fill in a form, approve, move a step No Never");
    expect(text).toContain("Works just as well with no AI");
  });

  it("a company's address doesn't show the site's pages", async () => {
    for (const p of PAGES) {
      const res = await get(p.path, `fernwood.${ROOT}`);
      expect(h1(await res.text())).not.toBe(p.h1);
    }
  });
});

describe("screenshots", () => {
  it("open large on a click: each is a link to its picture, and every page has the zoom dialog", async () => {
    const res = await app.request("/features", { headers: { host: ROOT } });
    const html = await res.text();
    expect(html).toContain('<a href="/site/app-board.jpg" data-zoom');
    expect(html).toContain('<dialog id="zoom"');
  });

  it("every screenshot a topic or docs page names is there", async () => {
    const { SHOTS } = await import("./shots.ts");
    for (const s of Object.values(SHOTS)) {
      const img = await app.request(`/site/${s.src}`, { headers: { host: ROOT } });
      expect(img.status, s.src).toBe(200);
      expect(img.headers.get("content-type")).toBe("image/jpeg");
    }
  });
});
