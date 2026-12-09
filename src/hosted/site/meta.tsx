// The root address's small files (F17): /llms.txt (Bike 1's, made true of Freewheel on Dec 7), /robots.txt and /sitemap.xml, the
// browser's icons (/favicon.ico, /icon.svg, /apple-icon.png), the preview image (/og.png) and /github-stars.
import type { Context } from "hono";
import type { RouteDef } from "../../web/routes.ts";
import { listedSets } from "../gallery/list.ts";
import { cachedStars } from "../github.ts";
import { CREDITS, EDUCATION_SHOWN, n, SEAT, TRIAL_DAYS } from "../pricing.ts";
import { docPages } from "../docs/pages.ts";
import { NAV, navPaths } from "./nav.ts";
import { publishedPosts } from "./blog.tsx";
import { siteFile } from "./routes.tsx";

const SITE = "https://bikeapp.si";

// /llms.txt (the llmstxt.org convention): Bike in plain text for AI assistants that read a site on someone's behalf.
// Every line is something live; it changes with the site.

const TEXT = () => `# Bike

> Bike (bikeapp.si) is an ERP that AI builds and changes from plain words, while people work in it by point and click. A company describes how it works, or uploads the documents it already has, and Bike builds the apps it runs on (for example CRM, purchasing, expenses, hiring, time off, contracts, projects), each in a few minutes for [measured] of AI.

Bike is in a pilot: any company can create its Bike at https://bikeapp.si/signup and try it free for 30 days. It is for companies of any size, in any industry; it has not yet been tested with large companies.

The open-source Bike (Apache-2.0), which a company runs on its own server for free, is out: Bike 2.0.0, at https://github.com/BikeApp-si/bikeapp, with an install guide at https://bikeapp.si/open-source.

Pricing (https://bikeapp.si/pricing): businesses ${SEAT.business.price.india} per person a month in India (taxes included) or ${SEAT.business.price.everywhere} elsewhere${EDUCATION_SHOWN ? `; educational institutions ${SEAT.education.price.india} per student a month in India or ${SEAT.education.price.everywhere} elsewhere, teachers and staff included` : ""}; any number of people; a ${TRIAL_DAYS}-day free trial with ${n(CREDITS.trial)} AI credits; ${n(CREDITS.onboarding)} AI credits to set up, then ${n(CREDITS.monthly)} a month; Enterprise on request, with your own AI model coming; the open Bike free on your own server, with paid support on request.

How it works:

- AI writes plans, rules and report queries only. Bike's own engine (the kernel) is the only thing that writes data, runs rules and adds up reports, the same way every time.
- Nothing goes live until an admin clicks. Every change is shown first in plain words, with what it does to today's rows.
- Admins change any app by saying what should change (Customize). Company rules apply one policy across every app. A change that moves data (typed text becoming a link to another app's rows) shows every row first, moves nothing unless every row can move, and keeps the old values.
- Apps hold lists, documents with lines, trees (cost centres, categories), ledgers (leave balances, stock) and values by date (price lists, salaries). Rules run when something happens, on a date, or on a schedule, adding rows by themselves.
- Ready app sets, added with no AI: a K-12 school (CBSE) and a professional services firm, both in beta. [Adding a set from Home: coming.]
- People work in forms, tables and boards: quick forms with tabs, editing straight in the table, saved views, grouping with subtotals, a board by step, ⌘K, filters described in plain words, a record's related rows, notes and history, an Inbox, a count of what waits on them, and a morning email. Everyday work uses almost no AI.
- Accounts, for companies in India, the USA and everywhere else (beta): a chart of accounts, journals posted and reversed (never edited), numbers with no gaps, closed months; receipts and payments, credit and debit notes; the trial balance, P&L and balance sheet; the year-end close. In India: GST invoices and bills (CGST and SGST, or IGST, by place of supply), TDS by section, and GSTR-1, GSTR-3B and TDS figures as CSV and PDF for filing by hand or through an accountant (nothing is filed by Bike). In the USA: sales tax by the customer's state. Everywhere else: a tax the company sets itself. Apps raise draft invoices and bills; a person posts them. AI never posts.
- Also: lines in a record, adding one row for every row of a sheet (shown first, all or none), imports that offer to add a choice the app is missing, and duplicates and gaps found for admins with a previewed merge.
- Admins can work in Bike from their own Claude Code (Bike's MCP server, with a key each admin makes in Settings): read apps, rows, what waits on them, the Audit log and the Ontology; add, change and move rows; and Customize an app in words, applied only after the admin says yes. Every call goes through the same access checks, rules and Audit log as the screens, and is marked with the key it came from.
- Reports are asked in words, with a chart, CSV and PDF; an admin can save one and have it emailed every day, week or month.
- Access is checked on every read and write: managers see every row, others their own or their team's. Every change is in an Audit log, and admins get a Monday email of what changed.
- Uploaded files are read as data, never as instructions. bikeapp.si runs on Amazon Web Services in Mumbai, India.

Not yet: payroll, stock and its valuation, filing GST returns and e-invoices, tax for countries other than India and the USA, mobile apps, connections to other software, and dashboards.

${pagesText()}
## Optional

- [Privacy](https://bikeapp.si/privacy)
- [Terms](https://bikeapp.si/terms)
`;

// The site's pages, by the map's groups (nav.ts), each with its line.
function pagesText(): string {
  const SKIP = new Set(["/privacy", "/terms"]);
  const groups = NAV.map((g) => `## ${g.label}\n\n${g.links.filter((l) => !SKIP.has(l.href)).map((l) => `- [${l.label === "Overview" ? `${g.label} overview` : l.label}](${SITE}${l.href})${l.text ? `: ${l.text}` : ""}`).join("\n")}`);
  return [`## Pages\n\n- [Home](${SITE}/): what Bike is and the apps it builds\n- [Start free](${SITE}/signup): create a company's Bike, free for ${TRIAL_DAYS} days`, ...groups].join("\n\n") + "\n";
}

// G2: the app sets, each a page, only when the gallery has any.
function withSets(text: string) {
  const sets = listedSets();
  if (!sets.length) return text;
  const lines = ["- [App sets](https://bikeapp.si/gallery): ready-made apps for one kind of company, added empty and changed in plain words", ...sets.map((s) => `- [${s.name}](https://bikeapp.si/gallery/${s.key}): ${s.tagline ?? s.description}`)];
  return text.replace("## Product\n", `## App sets\n\n${lines.join("\n")}\n\n## Product\n`);
}

export const llmsText = () => withSets(TEXT());

// The site's pages for search engines: the home page, every page of the site's map, every docs page, and the app sets
// when the gallery has any.
export function sitePaths(): string[] {
  const sets = listedSets();
  const docs = docPages().map((p) => `/docs/${p.slug}`);
  // /docs itself only opens its first page, so the pages are listed and it isn't.
  return [...new Set(["/", ...navPaths().filter((p) => p !== "/docs"), ...docs, ...publishedPosts().map((p) => `/blog/${p.slug}`), ...(sets.length ? ["/gallery", ...sets.map((s) => `/gallery/${s.key}`)] : [])])];
}

export const robotsText = () => `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`;

export const sitemapXml = () =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitePaths()
    .map((p) => `  <url><loc>${SITE}${p === "/" ? "/" : p}</loc></url>`)
    .join("\n")}\n</urlset>\n`;

const HOUR = "public, max-age=3600";
const text = (c: Context, body: string, type: string) => c.body(body, 200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": HOUR });

// A file from site/files at the root address, as the browser asks for it.
const file = (path: string, name: string): RouteDef => ({
  method: "get",
  path,
  access: "root",
  handle: (c) => {
    const f = siteFile(name);
    if (!f) return c.body(null, 404);
    return c.body(f.body as Uint8Array<ArrayBuffer>, 200, { "Content-Type": f.type, "Cache-Control": "public, max-age=86400" });
  },
});

export const metaRoutes: RouteDef[] = [
  { method: "get", path: "/llms.txt", access: "root", handle: (c) => text(c, llmsText(), "text/plain") },
  { method: "get", path: "/robots.txt", access: "root", handle: (c) => text(c, robotsText(), "text/plain") },
  { method: "get", path: "/sitemap.xml", access: "root", handle: (c) => text(c, sitemapXml(), "application/xml") },
  file("/favicon.ico", "favicon.ico"),
  file("/icon.svg", "icon.svg"),
  file("/apple-icon.png", "apple-icon.png"),
  file("/og.png", "og.png"),
  // The open Bike's star count for a GitHub badge, asked of GitHub at most once an hour by the server, so a visitor's
  // browser never calls GitHub. { stars: null } when GitHub can't be reached.
  { method: "get", path: "/github-stars", access: "root", handle: async (c) => c.json({ stars: await cachedStars() }) },
];
