import { asApp } from "../../../test/app-role.ts";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";
import { hasArt } from "./blog-art.ts";
import { allPosts, banner, parsePost, publishedPosts, socialCard, today } from "./blog.tsx";

// The blog: every post reads (a date, a series, a title, a lead), its screenshots are real files of the site, and a
// post shows from its day on, India's date.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const get = (path: string) => app.request(path, { headers: { host: ROOT } });

describe("the blog", () => {
  it("every post has its title, its lead and only real screenshots", () => {
    expect(allPosts().length).toBeGreaterThan(0);
    for (const p of allPosts()) {
      expect(p.title, p.slug).not.toBe("");
      expect(p.lead, p.slug).not.toBe("");
      for (const part of p.parts) if (part.kind === "shot") expect(existsSync(fileURLToPath(new URL(`./files/${part.src}`, import.meta.url))), part.src).toBe(true);
    }
  });

  it("every post has its own banner and social card, drawn for it, and its figures say where they come from", () => {
    const file = (f: string) => existsSync(fileURLToPath(new URL(`./files/${f}`, import.meta.url)));
    for (const p of allPosts()) {
      expect(hasArt(p.slug), `${p.slug}: no drawing in blog-art.ts`).toBe(true);
      expect(file(banner(p.slug)), banner(p.slug)).toBe(true);
      expect(file(socialCard(p.slug)), socialCard(p.slug)).toBe(true);
      const shots = p.parts.filter((x) => x.kind === "shot");
      expect(shots.length, `${p.slug}: at least two pictures`).toBeGreaterThanOrEqual(2);
      for (const f of shots) if (f.kind === "shot" && f.src.startsWith("blog-")) expect(f.source, f.src).toBeTruthy();
    }
  });

  it("a post's page has its card, its article facts, what's on the page and numbered figures", async () => {
    const p = publishedPosts().find((x) => x.slug === "history-of-erp-1-from-ledgers-to-mrp") ?? publishedPosts()[0]!;
    const html = await (await get(`/blog/${p.slug}`)).text();
    expect(html).toContain(`<meta property="og:image" content="https://bikeapp.si/site/${socialCard(p.slug)}"`);
    expect(html).toContain('<meta property="og:type" content="article"');
    expect(html).toContain('"@type":"BlogPosting"');
    expect(html).toContain(`/site/${banner(p.slug)}`);
    expect(html).toContain('aria-label="On this page"');
    expect(html).toContain("Figure 1.");
  });

  it("a post shows from the start of its day in India, not before", () => {
    expect(today(new Date("2026-12-08T18:29:00Z"))).toBe("2026-12-08");
    expect(today(new Date("2026-12-08T18:31:00Z"))).toBe("2026-12-09");
    const first = allPosts().at(-1)!;
    const dayStart = new Date(`${first.date}T00:00:00+05:30`).getTime();
    expect(publishedPosts(new Date(dayStart)).map((p) => p.slug)).toContain(first.slug);
    expect(publishedPosts(new Date(dayStart - 1000)).map((p) => p.slug)).not.toContain(first.slug);
  });

  it("reads a post's lines on top, its screenshots and its Markdown", () => {
    const p = parsePost("x", "date: 2026-12-09\nseries: stack\n\n# Why Hono\n\nThe lead.\n\n## A part\n\nWords.\n\n![A shot](app-home.jpg)\n\n> Something typed\n\nMore words.");
    expect([p.date, p.series, p.title, p.lead]).toEqual(["2026-12-09", "stack", "Why Hono", "The lead."]);
    expect(p.parts.map((x) => x.kind)).toEqual(["h2", "p", "shot", "quote", "p"]);
    expect(() => parsePost("y", "series: stack\n\n# No date")).toThrow();
  });

  it("every link in a post leads somewhere, and only to posts already out on its day", async () => {
    for (const p of allPosts()) {
      const text = JSON.stringify(p.parts);
      for (const [, href] of text.matchAll(/\]\((\/[^)#]*)/g)) {
        const post = /^\/blog\/(.+)$/.exec(href!)?.[1];
        if (post) {
          const to = allPosts().find((x) => x.slug === post);
          expect(to, `${p.slug} → ${href}`).toBeDefined();
          expect(to!.date <= p.date, `${p.slug} → ${href} isn't out yet on ${p.date}`).toBe(true);
        } else expect((await get(href!)).status, `${p.slug} → ${href}`).toBeLessThan(400);
      }
    }
  });

  it("lists the published posts, opens each, and a post not yet out isn't there", async () => {
    const index = await (await get("/blog")).text();
    for (const p of publishedPosts()) {
      expect(index).toContain(`href="/blog/${p.slug}"`);
      const res = await get(`/blog/${p.slug}`);
      expect(res.status, p.slug).toBe(200);
    }
    expect((await get("/blog/not-a-post")).status).toBe(404);
  });
});
