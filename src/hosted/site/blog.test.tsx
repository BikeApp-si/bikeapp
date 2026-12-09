import { asApp } from "../../../test/app-role.ts";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";
import { allPosts, parsePost, publishedPosts, today } from "./blog.tsx";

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
