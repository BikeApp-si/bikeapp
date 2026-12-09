import { asApp } from "../../../test/app-role.ts";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { docPages } from "../docs/pages.ts";
import { hostedRoutes } from "../web.tsx";
import { visibleText } from "./visible-text.ts";

// Privacy, Terms, Security, Contact and the docs on bikeapp.si (F17): each opens with its own heading, and the docs
// walk from the first page to the last by Next (Bike 1's tests/e2e/docs.spec.ts).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const get = (path: string) => app.request(path, { headers: { host: ROOT } });
const h1 = (html: string) => visibleText(/<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? "");

describe("the site's plain pages", () => {
  for (const [path, heading, first] of [
    ["/privacy", "Privacy", "What we keep"],
    ["/terms", "Terms", "Bike is in a pilot"],
    ["/security", "Security", "Each company’s data is kept apart"],
    ["/contact", "Contact us", "Questions about Bike, pricing or running your own Bike?"],
  ] as const) {
    it(`${path} opens with its heading`, async () => {
      const res = await get(path);
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(h1(html)).toBe(heading);
      expect(visibleText(html)).toContain(first);
    });
  }

  it("aren't on a company's address", async () => {
    expect((await app.request("/privacy", { headers: { host: `nowhere-co.${ROOT}` } })).status).toBe(404);
  });
});

describe("the docs", () => {
  const pages = docPages();

  it("/docs opens the first page", async () => {
    const res = await get("/docs");
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get("location")).toBe("/docs/what-bike-is");
  });

  it("every page opens with its title, lists every group, marks itself, and leads by Next to the following one", async () => {
    expect(pages).toHaveLength(43);
    for (const [i, page] of pages.entries()) {
      const res = await get(`/docs/${page.slug}`);
      expect(res.status, page.slug).toBe(200);
      const html = await res.text();
      expect(h1(html), page.slug).toBe(page.title);
      for (const g of ["Getting started", "Working in Bike", "Building and changing apps", "Agents and AI", "Accounts", "Run Bike yourself", "Reference"]) expect(html, g).toContain(`>${g}</p>`);
      expect(html).toContain(`href="/docs/${page.slug}" aria-current="page"`);
      const next = pages[i + 1];
      const nextLink = /<a href="([^"]+)" class="card docs-next"[\s\S]*?<\/a>/.exec(html);
      if (next) {
        expect(nextLink?.[1], page.slug).toBe(`/docs/${next.slug}`);
        expect(visibleText(nextLink![0])).toBe(`${next.title} Next ›`);
      } else expect(nextLink, page.slug).toBeNull();
    }
    expect(pages.at(-1)!.title).toBe("Not in Bike yet");
  });

  it("Customize reads as approved: eyebrow, lead, a quote, the guide's changes and the callout (e1-a)", async () => {
    const html = await (await get("/docs/customize")).text();
    const text = visibleText(html);
    expect(text).toContain("Building and changing apps");
    expect(text).toContain("Change an app by writing what you want in plain words");
    expect(visibleText(/<blockquote[^>]*>([\s\S]*?)<\/blockquote>/.exec(html)![1]!)).toBe("Add a Legal review step before Signed, only for contracts over $50,000.");
    expect(text).toContain("Nothing is live until the admin clicks Apply");
    expect(text).toContain("What Customize can't change Next ›");
    expect((await get("/docs/no-such-page")).status).toBe(404);
  });

  it("on a phone, the page list folds into one line that opens to every page (e1-b)", async () => {
    const html = await (await get("/docs/customize")).text();
    const fold = /<details class="docs-fold"[\s\S]*?<\/details>/.exec(html)![0];
    expect(visibleText(/<summary[\s\S]*?<\/summary>/.exec(fold)![0])).toBe("Building and changing apps · Customize");
    for (const p of pages) expect(fold).toContain(`href="/docs/${p.slug}"`);
  });
});
