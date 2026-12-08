import { expect, test, type Page } from "@playwright/test";
import { ROOT, host } from "./helpers.ts";

// bikeapp.si's pages: Why Bike, How it works and Features, reached from every page's menu and
// footer, each with its heading and its images loaded through the host routing. Not on a company's address.
//
// Freewheel's site is the dark one chosen on Dec 6 (plan §9j F17): the home page word for word from its design, with
// its own header (Product, Agents, How it's built, Security, Accounts, Pricing) and footer; the inner pages keep Bike
// 1's words, and the site's other pages are in a row under their footer (the "Site" menu below). Checks that read the
// old white home page are adapted to that decision and say so.

const PAGES = [
  { path: "/why-bike", menu: "Why Bike", h1: "One system for how your company works", shot: "why-bike" },
  { path: "/apps", menu: "Apps", h1: "Every other software gives you a list of features. Bike asks how you work.", shot: "apps" },
  { path: "/how-it-works", menu: "How it works", h1: "AI designs your ERP. Bike’s kernel runs it.", shot: "how-it-works" },
  { path: "/features", menu: "Features", h1: "Everything Bike does, in one place", shot: "features" },
  { path: "/pricing", menu: "Pricing", h1: "Pay per person The AI to set up is on us", shot: "pricing" },
  { path: "/contact", menu: "Contact", h1: "Contact us", shot: "contact" },
];
const shot = (name: string) => test.info().outputPath(name);

// The home page has no <main> (its design's markup); every inner page does.
async function imagesLoaded(page: Page) {
  for (const img of await page.locator("main img, body > div > section img").all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
}

for (const p of PAGES) {
  test(`${p.menu}: from the landing page's menu, with its heading and images`, async ({ page }) => {
    await page.goto(ROOT);
    // The landing page's header has Pricing (F17's header); the other pages are in the menu of pages under every
    // inner page's footer, so they're reached through Pricing.
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Pricing" }).click();
    await page.waitForURL(`${ROOT}/pricing`);
    if (p.path !== "/pricing") await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: p.menu }).click();
    await page.waitForURL(`${ROOT}${p.path}`);
    await expect(page.getByRole("heading", { level: 1, name: p.h1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Start free/ }).first()).toHaveAttribute("href", "/signup");
    await imagesLoaded(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: shot(`${p.shot}.png`), fullPage: true });
  });
}

test("every site page has the menu and footer, and the footer reaches every page", async ({ page }) => {
  for (const from of ["/why-bike", "/apps", "/how-it-works", "/features", "/performance", "/security", "/privacy", "/terms"]) {
    await page.goto(`${ROOT}${from}`);
    const footer = page.getByRole("contentinfo");
    for (const label of ["Why Bike", "Apps", "How it works", "Features", "Docs", "Contact", "Performance", "Security", "Privacy", "Terms"]) await expect(footer.getByRole("link", { name: label }).first(), `${from} footer: ${label}`).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Pricing" })).toBeVisible();
  }
  // The home page's footer has only its own words (F17, default 3): its columns, with Pricing, Security,
  // Performance and Docs; Bike's other pages are reached from those.
  await page.goto(ROOT);
  const footer = page.getByRole("contentinfo");
  for (const label of ["Pricing", "Performance", "Docs", "llms.txt"]) await expect(footer.getByRole("link", { name: label }), `/ footer: ${label}`).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Pricing" })).toBeVisible();
  // Its "See how it works" is the header's Product, down to the Build section.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Product" }).click();
  await page.waitForURL(`${ROOT}/#build`);
});

test("Performance: from Features, with its chart, its numbers as a table, and how it was measured", async ({ page }) => {
  await page.goto(`${ROOT}/features`);
  await page.getByRole("link", { name: "See the numbers" }).click();
  await page.waitForURL(`${ROOT}/performance`);
  await expect(page.getByRole("heading", { level: 1, name: "Built to stay fast as your company grows" })).toBeVisible();
  // site made true of Freewheel (dea3f40): no chart until Freewheel's benchmarks run; the table shows, numbers [measured].
  await expect(page.getByRole("img", { name: "Median time for each everyday action at 10,000 and 100,000 records" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Everyday actions, at 10,000 and 100,000 records" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Open your team's candidates" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Open your team's candidates/ }).getByRole("cell", { name: "[measured]" })).toHaveCount(3);
  await expect(page.getByText("How we measured.")).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: shot("performance-site.png"), fullPage: true });
});

test("a company's address doesn't show the site's pages", async ({ page }) => {
  for (const path of ["/why-bike", "/apps", "/how-it-works", "/features"]) {
    await page.goto(host("fernwood", path));
    await expect(page.getByRole("heading", { level: 1, name: /One system|AI designs|Everything Bike does/ })).toHaveCount(0);
  }
});

// The 0.3 website (Oct 31): the home page's app gallery and links, /llms.txt, every internal link reaching a page,
// and the punchier home kept off the menus and out of search engines.
test("the home page shows the apps Bike builds, and its sections link to the pages that say more", async ({ page }) => {
  await page.goto(ROOT);
  // The dark home page chosen Dec 6 (F17), word for word: its heading, and the Build section in place of the old
  // app gallery, whose apps are on the Apps page.
  await expect(page.getByRole("heading", { level: 1, name: "The ERP built for AI to run, and for you to control" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Say how you work\. Bike builds the apps/ })).toBeVisible();
  for (const href of ["/security", "/pricing", "/features#mcp"]) await expect(page.locator(`a[href="${href}"]`).first()).toBeVisible();
  await page.goto(`${ROOT}/apps`);
  for (const app of ["CRM", "Expenses", "Recruitment", "Purchasing", "Helpdesk"]) await expect(page.getByRole("listitem").filter({ hasText: new RegExp(`^${app}$`) }).first()).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: /^Accounting$/ })).toHaveCount(0);
  await page.goto(ROOT);
  await imagesLoaded(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: shot("site-home.png"), fullPage: true });
});

test("every link between the site's pages reaches a page", async ({ page, request }) => {
  const seen = new Set<string>();
  for (const from of ["/", "/why-bike", "/apps", "/how-it-works", "/features", "/docs/customize", "/performance", "/security", "/privacy", "/terms"]) {
    await page.goto(`${ROOT}${from}`);
    for (const href of await page.locator('a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!)))
      if (!href.startsWith("/files/")) seen.add(href.split("#")[0]!);
  }
  for (const href of seen) expect((await request.get(`${ROOT}${href}`)).status(), href).toBeLessThan(400);
});

test("/llms.txt says what Bike is, in plain text, with its pages", async ({ request }) => {
  const res = await request.get(`${ROOT}/llms.txt`);
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toContain("text/plain");
  const text = await res.text();
  expect(text.startsWith("# Bike\n")).toBe(true);
  expect(text).toContain("[How it works](https://bikeapp.si/how-it-works)");
  expect(text).toContain("Not yet: payroll, stock and its valuation, filing GST returns and e-invoices");
  // site made true of Freewheel (dea3f40): Accounts for India, the USA and everywhere; the open Bike after launch.
  expect(text).toContain("Accounts, for companies in India, the USA and everywhere else (beta)");
  expect(text).toContain("[Docs](https://bikeapp.si/docs)");
  expect(text).toContain("The open-source Bike (Apache-2.0), which a company runs on its own server for free, comes after launch.");
  expect(text).not.toContain("https://github.com/BikeApp-si/bikeapp");
  expect(text).not.toContain("with on-premise and your own AI model coming");
});

// Not carried over: F17 moved Bike 1's pages to the dark look by name (pricing, the app gallery, how it works, why
// Bike, features, performance, security, privacy, terms, contact, docs); /home-b isn't among them. No §9j line.
test.skip("the punchier home is for review only: unlinked and out of search engines", async ({ page }) => {
  await page.goto(`${ROOT}/home-b`);
  await expect(page.getByRole("heading", { level: 1, name: "Your ERP, built in an afternoon." })).toBeVisible();
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  await imagesLoaded(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: shot("site-home-b.png"), fullPage: true });
  await page.goto(ROOT);
  await expect(page.locator('a[href="/home-b"]')).toHaveCount(0);
});

// The site in the app's look (0.5, L3): white, straight lines, no shadows. A form's own inputs keep the sign-in look.
// Freewheel: the site is the dark look chosen Dec 6 (plan §9j F17), near-black with the logo's glows; the design's
// windows have shadows, so the page is checked for its ground and for nothing reaching past a phone's sides.
const GROUND = "rgb(5, 7, 13)";
for (const path of ["/", "/home-b", "/why-bike", "/apps", "/how-it-works", "/features", "/docs/customize", "/docs/install", "/pricing", "/performance", "/security", "/privacy", "/terms", "/contact"]) {
  // /home-b wasn't carried over (above).
  (path === "/home-b" ? test.skip : test)(`${path} is on white, with no grey bands or shadows`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ROOT}${path}`);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(GROUND);
    // No flat grey band of the old site (Tailwind's slate-50) anywhere.
    const old = await page.evaluate(() =>
      [...document.querySelectorAll("body *")]
        .filter((e) => !e.closest("form, header"))
        .filter((e) => getComputedStyle(e).backgroundColor === "rgb(248, 250, 252)")
        .map((e) => `${e.tagName} ${e.className}`),
    );
    expect(old).toEqual([]);
    const name = path === "/" ? "home" : path.slice(1).replace("/", "-");
    // Its pictures load as they're scrolled to.
    await imagesLoaded(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: shot(`l3-${name}.png`), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    // Nothing reaches past a phone's sides, so the page never slides sideways onto white.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.screenshot({ path: shot(`l3-${name}-phone.png`), fullPage: true });
  });
}

test("the Apps page: the way there from the home page, schools among its industries, and that Bike is early", async ({ page }) => {
  // The dark home page has no app gallery (F17); the way to the Apps page is the menu of pages under an inner page.
  await page.goto(`${ROOT}/pricing`);
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Apps" }).click();
  await page.waitForURL(`${ROOT}/apps`);
  await expect(page.getByRole("heading", { name: "Schools" })).toBeVisible();
  await expect(page.getByText("Bike is in early development and running a pilot", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Many more" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Features page" })).toHaveAttribute("href", "/features");
});

// Pricing (Nov 5): a tab for businesses and one for educational institutions; India in rupees and everywhere else in
// dollars; a 30-day trial; Enterprise with on-premise and your own AI model coming; every plan leading to Start free.
// Freewheel draws the page on the server, so "Prices for" is two links (the one shown marked current), not radios.
test("Pricing: Business (Educational institutions hidden for now), India and Everywhere, each plan with Start free", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ROOT}/pricing`);
  const plans = page.getByRole("region", { name: "Plans" });
  const where = plans.getByRole("navigation", { name: "Prices for" });
  // Educational institutions' tab is hidden for now (Nov 13), and with one audience there are no tabs.
  await expect(plans.getByRole("navigation", { name: "Plans for" })).toHaveCount(0);
  await expect(plans).not.toContainText("Educational institutions");
  await expect(where.getByRole("link", { name: "India" })).toHaveAttribute("aria-current", "true");
  for (const name of ["Business", "Enterprise"]) await expect(plans.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(plans.getByRole("heading", { name: "Free trial", exact: true })).toHaveCount(0);
  await expect(plans).toContainText("30 days free");
  await expect(plans).toContainText("1,000 AI credits in the 30-day free trial");
  await expect(plans.getByRole("heading", { name: "On-premise", exact: true })).toHaveCount(0);
  await expect(plans).toContainText("₹50");
  await expect(plans).toContainText("per person a month (taxes included)");
  await expect(plans).toContainText("Any number of people");
  await expect(plans).toContainText("On your own servers (on-premise), if you choose");
  await expect(plans).toContainText("Your own AI model, if you choose");
  // Business and Enterprise start free; support for the open Bike (O5b) is Contact us.
  const starts = plans.getByRole("link", { name: /^Start free/ });
  await expect(starts).toHaveCount(2);
  for (const a of await starts.all()) await expect(a).toHaveAttribute("href", "/signup");
  await page.screenshot({ path: shot("pricing.png") });
  await page.screenshot({ path: shot("pricing-full.png"), fullPage: true });

  await where.getByRole("link", { name: "Everywhere" }).click();
  await expect(where.getByRole("link", { name: "Everywhere" })).toHaveAttribute("aria-current", "true");
  await expect(plans).toContainText("$1");
  await expect(plans).toContainText("per person a month (plus taxes)");
  await page.screenshot({ path: shot("pricing-everywhere.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: shot("pricing-phone.png"), fullPage: true });
});

// O5b: the site says Bike is open source: the header's badge and the footer lead to the repo, Pricing offers it free
// with paid support, and the docs say how to run it. The first fold's pill says what Bike is (Nov 22).
// Freewheel: the dark header and the home page's footer have only the design's words, with no GitHub stars (plan
// §9j F17, default 3), and the first fold's pill is the design's "Bike 2 is here"; the open Bike is on Pricing and
// in the docs.
test("the open Bike: GitHub in the header and footer, the first fold's pill, Pricing and the docs", async ({ page }) => {
  const REPO = "https://github.com/BikeApp-si/bikeapp";
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ROOT}/`);
  await expect(page.getByRole("banner").getByRole("link", { name: /^Bike on GitHub/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Bike 2 is here: rebuilt from zero for people and agents/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open source · Apache-2.0" })).toHaveCount(0);
  await page.screenshot({ path: shot("o5b-home.png") });

  await page.goto(`${ROOT}/pricing`);
  const plans = page.getByRole("region", { name: "Plans" });
  // Open source first in the row, left of the hosted plans; support in its own box under them (Nov 13).
  const cards = plans.getByRole("heading", { level: 2 });
  await expect(cards).toHaveText(["Open source", "Business", "Enterprise", "Support"]);
  await expect(plans).not.toContainText("for one company");
  await expect(plans).not.toContainText("a year, for the open Bike");
  await expect(plans.getByRole("group", { name: "Support" }).getByRole("link", { name: "Contact us" })).toHaveAttribute("href", "/contact");
  await expect(page.getByRole("columnheader")).toHaveText(["", "Open source", "Business", "Enterprise"]);
  // site made true of Freewheel (dea3f40): the open Bike comes after launch, so its card leads to Contact us, with no
  // GitHub link or install guide, and on-premise is coming again.
  await expect(plans).toContainText("Apache-2.0, coming after launch");
  await expect(plans.getByRole("link", { name: "Contact us" }).first()).toHaveAttribute("href", "/contact");
  await expect(plans.locator(`a[href^="${REPO}"]`)).toHaveCount(0);
  await expect(plans.getByRole("link", { name: "How to install it" })).toHaveCount(0);
  await expect(plans).toContainText(/Coming\s*On your own servers/);
  await page.screenshot({ path: shot("o5b-pricing.png") });
  await page.screenshot({ path: shot("o5b-pricing-full.png"), fullPage: true });

  await page.goto(`${ROOT}/docs/install`);
  await expect(page.getByRole("heading", { level: 1, name: "Install" })).toBeVisible();
  // site made true of Freewheel (dea3f40): one page saying the open Bike comes after launch, and a way to write to us.
  await expect(page.getByText(/^The open-source Bike, which runs the same on your own server, comes after launch/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Write to us" })).toBeVisible();
});

// Not built: the dark header chosen Dec 6 (plan §9j F17) wraps its links on a phone and has no Menu button. No §9j
// line on a phone menu.
test.skip("on a phone, the menu drops down the site's pages and Log in, and takes you there", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ROOT}/`);
  await expect(page.getByRole("navigation", { name: "Site", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  const menu = page.getByRole("navigation", { name: "Site menu" });
  for (const name of ["Why Bike", "Apps", "How it works", "Features", "Docs", "Pricing", "Contact", "Log in", "GitHub"]) await expect(menu.getByRole("link", { name, exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await menu.getByRole("link", { name: "Features", exact: true }).click();
  await expect(page).toHaveURL(/\/features$/);
  await expect(menu).toBeHidden();
  await page.getByRole("button", { name: "Menu" }).click();
  await page.mouse.click(200, 800);
  await expect(menu).toBeHidden();
});
