import { asApp } from "../../../test/app-role.ts";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { connect } from "../../db.ts";
import { hostedRoutes } from "../web.tsx";

// The root address's small files and the pricing page (F17).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const ROOT = "localhost:3200";
const app = createApp({ ...asApp(sql), rootHost: ROOT, hosted: { routes: hostedRoutes } });
const get = (path: string) => app.request(path, { headers: { host: ROOT } });

describe("the root address's files", () => {
  it("/llms.txt says what Bike is, in plain text, with its pages", async () => {
    const res = await get("/llms.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text.startsWith("# Bike\n")).toBe(true);
    expect(text).toContain("[How it works](https://bikeapp.si/how-it-works)");
    expect(text).toContain("Not yet: payroll, stock and its valuation, filing GST returns and e-invoices");
    expect(text).toContain("Accounts, for companies in India, the USA and everywhere else (beta)");
    expect(text).toContain("[Docs](https://bikeapp.si/docs)");
    expect(text).toContain("The open-source Bike (Apache-2.0), which a company runs on its own server for free, is out: Bike 2.0.0, at https://github.com/BikeApp-si/bikeapp");
    // Every page of the site's map, by group.
    for (const href of ["/product/customize", "/solutions/finance", "/open-source", "/changelog", "/roadmap", "/faq", "/about", "/compare"]) expect(text, href).toContain(`(https://bikeapp.si${href})`);
    expect(text).toContain("## Solutions\n");
    expect(text).toContain("businesses ₹50 per person a month in India (taxes included) or $1 elsewhere");
    expect(text).not.toContain("with on-premise and your own AI model coming");
  });

  it("robots.txt lets search engines in and names the sitemap", async () => {
    const res = await get("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("User-agent: *");
    expect(text).toContain("Sitemap: https://bikeapp.si/sitemap.xml");
  });

  it("the sitemap lists the site's pages", async () => {
    const res = await get("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/xml");
    const xml = await res.text();
    for (const p of ["/", "/why-bike", "/apps", "/how-it-works", "/features", "/docs/what-bike-is", "/pricing", "/contact", "/performance", "/security", "/privacy", "/terms"])
      expect(xml).toContain(`<loc>https://bikeapp.si${p}</loc>`);
  });

  it("serves the favicon, the icons and the preview image, each as its type", async () => {
    for (const [path, type] of [
      ["/favicon.ico", "image/x-icon"],
      ["/icon.svg", "image/svg+xml"],
      ["/apple-icon.png", "image/png"],
      ["/og.png", "image/png"],
    ] as const) {
      const res = await get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("content-type"), path).toContain(type);
    }
  });

  it("names the icons and the preview image in every page's head", async () => {
    const html = await (await get("/pricing")).text();
    expect(html).toContain('<link rel="icon" href="/icon.svg" type="image/svg+xml"/>');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('<meta property="og:image" content="https://bikeapp.si/og.png"/>');
  });
});

describe("the pricing page", () => {
  it("shows the Everywhere prices only, in dollars plus taxes, each plan leading to Start free, support to Contact us", async () => {
    const res = await get("/pricing");
    expect(res.status).toBe(200);
    const html = await res.text();
    for (const words of ["Pay per person", "The AI to set up is on us", "Open source", "Business", "Enterprise", "Support", "$1", "per person a month", "plus taxes", "AI to get started, then almost none", "What each plan includes", "Taxes are added where they apply.", "Accounts for the USA (sales tax) and everywhere else (a tax you set) (beta)", "Coming"])
      expect(html, words).toContain(words);
    const page = html.replace(/<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/g, ""); // the menus name every page
    for (const gone of ["₹", "India", "region="]) expect(page, gone).not.toContain(gone);
    expect(html).toContain('href="/signup"');
    expect(html).toContain('href="/contact"');
    expect(html).toContain("Apache-2.0, Bike 2.0.0");
    expect(html).toContain('href="https://github.com/BikeApp-si/bikeapp"');
    expect(html).not.toContain("Educational institutions");
    expect(await (await get("/pricing?region=india")).text()).toBe(html);
  });
});

describe("the GitHub stars", () => {
  it("are answered as JSON", async () => {
    const real = globalThis.fetch;
    globalThis.fetch = (async () => Response.json({ stargazers_count: 42 })) as unknown as typeof fetch;
    try {
      const res = await get("/github-stars");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ stars: 42 });
    } finally {
      globalThis.fetch = real;
    }
  });
});
