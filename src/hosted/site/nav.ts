// The site's map: every page on bikeapp.si by group, once. The footer, the sitemap, the
// llms.txt page list and the link tests are all read from here, so a page added here is everywhere at once. The home
// page keeps its own header and footer, word for word (home.test.tsx).
import { PRODUCT } from "./content/product.ts";
import { SOLUTIONS } from "./content/solutions.ts";

export type NavLink = { label: string; href: string; text?: string };
export type NavGroup = { label: string; href: string; links: NavLink[] };

const topic = (t: { path: string; nav: string; summary: string }): NavLink => ({ label: t.nav, href: t.path, text: t.summary });

export const NAV: NavGroup[] = [
  { label: "Product", href: "/product", links: [{ label: "Overview", href: "/product", text: "What Bike is and how its parts fit" }, ...PRODUCT.map(topic), { label: "Every feature", href: "/features", text: "The full list, in one place" }] },
  { label: "Solutions", href: "/solutions", links: [{ label: "Overview", href: "/solutions", text: "By team and by kind of company" }, ...SOLUTIONS.map(topic), { label: "App sets", href: "/apps", text: "Where Bike is heading, for any kind of organization" }] },
  {
    label: "Resources",
    href: "/docs",
    links: [
      { label: "Docs", href: "/docs", text: "How Bike works, page by page" },
      { label: "Videos", href: "/videos", text: "Bike at work, in short videos" },
      { label: "Blog", href: "/blog", text: "A feature, ERP's history, our stack, an industry: every day" },
      { label: "How it works", href: "/how-it-works", text: "AI designs the apps, the kernel runs them" },
      { label: "Why Bike", href: "/why-bike", text: "One system for how a company works" },
      { label: "Minimum AI", href: "/minimum-ai", text: "Everyday work without AI; a small AI bill" },
      { label: "Compare", href: "/compare", text: "Bike beside spreadsheets and a traditional ERP" },
      { label: "Open source", href: "/open-source", text: "Run Bike on your own server, free" },
      { label: "Changelog", href: "/changelog", text: "What changed, release by release" },
      { label: "Roadmap", href: "/roadmap", text: "What comes next, and what doesn’t yet" },
      { label: "FAQ", href: "/faq", text: "Short answers to common questions" },
      { label: "Performance", href: "/performance", text: "Speed at 10 million rows" },
    ],
  },
  {
    label: "Company",
    href: "/about",
    links: [
      { label: "About", href: "/about", text: "Why we build Bike, and how" },
      { label: "Security", href: "/security", text: "How your data is kept safe" },
      { label: "Pricing", href: "/pricing", text: "Per person, any number of people" },
      { label: "Contact", href: "/contact", text: "Write to us" },
      { label: "Privacy", href: "/privacy" },
      { label: "Terms", href: "/terms" },
    ],
  },
];

// The header's few links, the most visited and most asked-for pages, with no menus: the footer has every page.
export const TOP: NavLink[] = [
  { label: "Product", href: "/product" },
  { label: "Solutions", href: "/solutions" },
  { label: "Videos", href: "/videos" },
  { label: "Docs", href: "/docs" },
  { label: "Blog", href: "/blog" },
  { label: "Pricing", href: "/pricing" },
  { label: "Contact", href: "/contact" },
];

// Every page the map names, once, in its order: the sitemap's pages (with the home page first).
export function navPaths(): string[] {
  return [...new Set(NAV.flatMap((g) => [g.href, ...g.links.map((l) => l.href)]))];
}
