import { expect, test, type Page } from "@playwright/test";
import { ROOT, host } from "./helpers.ts";

// bikeapp.si's pages: Why Bike, How it works and Features, reached from every page's menu and
// footer, each with its heading and its images loaded through the host routing. Not on a company's address.
//
// The header's "Main" menu is a few plain links, no menus (nav.ts TOP); every page, the home page too, has the same large
// footer with every page by group (nav.ts), so a page not in the header is reached from the footer.

const PAGES = [
  { path: "/why-bike", group: "Resources", menu: "Why Bike", h1: "One system for how your company works", shot: "why-bike" },
  { path: "/apps", group: "Solutions", menu: "App sets", h1: "Every other software gives you a list of features. Bike asks how you work.", shot: "apps" },
  { path: "/how-it-works", group: "Resources", menu: "How it works", h1: "AI designs your ERP. Bike’s kernel runs it.", shot: "how-it-works" },
  { path: "/features", group: "Product", menu: "Every feature", h1: "Everything Bike does, in one place", shot: "features" },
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

// A page in the header's few links, or else in the footer's "Every page", by its group.
async function fromMenu(page: Page, menu: string, group?: string) {
  const where = group ? page.getByRole("navigation", { name: "Every page" }) : page.getByRole("navigation", { name: "Main" });
  await where.getByRole("link", { name: menu, exact: true }).click();
}

for (const p of PAGES) {
  test(`${p.menu}: from the landing page's menu, with its heading and images`, async ({ page }) => {
    await page.goto(ROOT);
    await fromMenu(page, p.menu, p.group);
    await page.waitForURL(`${ROOT}${p.path}`);
    await expect(page.getByRole("heading", { level: 1, name: p.h1 })).toBeVisible();
    await expect(page.getByRole("link", { name: /^Start free/ }).first()).toHaveAttribute("href", "/signup");
    await imagesLoaded(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: shot(`${p.shot}.png`), fullPage: true });
  });
}

test("every site page has the menu and footer, and the footer reaches every page", async ({ page }) => {
  const LABELS = ["Why Bike", "App sets", "How it works", "Every feature", "Docs", "Pricing", "Contact", "Performance", "Security", "Privacy", "Terms", "llms.txt"];
  for (const from of ["/", "/why-bike", "/apps", "/how-it-works", "/features", "/performance", "/security", "/privacy", "/terms"]) {
    await page.goto(`${ROOT}${from}`);
    const footer = page.getByRole("contentinfo");
    for (const label of LABELS) await expect(footer.getByRole("link", { name: label, exact: true }).first(), `${from} footer: ${label}`).toBeVisible();
    const main = page.getByRole("navigation", { name: "Main" });
    await expect(main.getByRole("link")).toHaveText(["Product", "Solutions", "Videos", "Docs", "Blog", "Pricing", "Contact"]);
    await expect(page.locator(".nav-menu")).toHaveCount(0);
  }
  // The header's Product opens the product overview.
  await page.goto(ROOT);
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Product", exact: true }).click();
  await page.waitForURL(`${ROOT}/product`);
});

test("Performance: from Features, with its numbers as a table, and how it was measured", async ({ page }) => {
  await page.goto(`${ROOT}/features`);
  await page.getByRole("link", { name: "See the numbers" }).click();
  await page.waitForURL(`${ROOT}/performance`);
  await expect(page.getByRole("heading", { level: 1, name: "Built to stay fast as your company grows" })).toBeVisible();
  // Measured on one sheet of 10 million rows: each action's time for a manager and for someone who sees their own.
  await expect(page.getByRole("heading", { name: "Everyday actions, on 10 million rows" })).toBeVisible();
  await expect(page.getByRole("columnheader")).toHaveText(["Action", "Sees every row", "Sees only their own"]);
  const open = page.getByRole("row", { name: /^Open the table: the first 100 rows/ });
  await expect(open.getByRole("cell", { name: /^\d+(\.\d+)? ms$/ })).toHaveCount(2);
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
  // Its heading, the apps section, and its sections' links onward (home-words.txt).
  await expect(page.getByRole("heading", { level: 1, name: "The first ERP built for AI to run. And for you to control." })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Every app your company runs on, built your way/ })).toBeVisible();
  for (const href of ["/minimum-ai", "/product/agents", "/product/build-from-documents", "/features", "/product/customize", "/product/accounts", "/why-bike", "/security", "/open-source"])
    await expect(page.locator(`a[href="${href}"]:not(header a):not(footer a)`).first(), href).toBeVisible();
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
  expect(text).toContain("Accounts, for companies in India, the USA and everywhere else (beta)");
  expect(text).toContain("[Docs](https://bikeapp.si/docs)");
  // The open Bike is out (Apache-2.0), with its repo and install guide.
  expect(text).toContain("The open-source Bike (Apache-2.0), which a company runs on its own server for free, is out: Bike 2.0.0, at https://github.com/BikeApp-si/bikeapp");
  expect(text).toContain("[Open source](https://bikeapp.si/open-source)");
  expect(text).not.toContain("comes after launch");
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
  // The Apps page is App sets under the header's Solutions.
  await page.goto(ROOT);
  await fromMenu(page, "App sets", "Solutions");
  await page.waitForURL(`${ROOT}/apps`);
  await expect(page.getByRole("heading", { name: "Schools" })).toBeVisible();
  await expect(page.getByText("Bike is in early development and running a pilot", { exact: false })).toBeVisible();
  await expect(page.getByRole("link", { name: "Many more" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Features page" })).toHaveAttribute("href", "/features");
});

// Pricing: per person a month in dollars (since Dec 8 the India prices are gone, and an old ?region= link still
// opens the page); a 30-day trial; Business and Enterprise each leading to Start free.
test("Pricing: Business (Educational institutions hidden for now), in dollars, each plan with Start free", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ROOT}/pricing`);
  const plans = page.getByRole("region", { name: "Plans" });
  // Educational institutions' tab is hidden for now (Nov 13), and with one audience there are no tabs.
  await expect(plans.getByRole("navigation", { name: "Plans for" })).toHaveCount(0);
  await expect(plans).not.toContainText("Educational institutions");
  await expect(plans.getByRole("navigation", { name: "Prices for" })).toHaveCount(0);
  for (const name of ["Business", "Enterprise"]) await expect(plans.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(plans.getByRole("heading", { name: "Free trial", exact: true })).toHaveCount(0);
  await expect(plans).toContainText("30 days free");
  await expect(plans).toContainText("1,000 AI credits in the 30-day free trial");
  await expect(plans.getByRole("heading", { name: "On-premise", exact: true })).toHaveCount(0);
  await expect(plans).toContainText("$1");
  await expect(plans).toContainText("per person a month (plus taxes)");
  await expect(plans).not.toContainText("₹");
  await expect(plans).toContainText("Any number of people");
  await expect(plans).toContainText("On your own servers (on-premise), if you choose");
  await expect(plans).toContainText("Your own AI model, if you choose");
  // Business and Enterprise start free; support for the open Bike is Contact us.
  const starts = plans.getByRole("link", { name: /^Start free/ });
  await expect(starts).toHaveCount(2);
  for (const a of await starts.all()) await expect(a).toHaveAttribute("href", "/signup");
  await page.screenshot({ path: shot("pricing.png") });
  await page.screenshot({ path: shot("pricing-full.png"), fullPage: true });

  await page.goto(`${ROOT}/pricing?region=india`);
  await expect(plans).toContainText("per person a month (plus taxes)");
  await expect(plans).not.toContainText("₹");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: shot("pricing-phone.png"), fullPage: true });
});

// The open Bike (Bike 2.0.0, Apache-2.0): GitHub in the header, the first fold and the footer; Pricing offers it free
// with paid support; the docs say how to install it.
test("the open Bike: GitHub in the header and footer, the first fold's pill, Pricing and the docs", async ({ page }) => {
  const REPO = "https://github.com/BikeApp-si/bikeapp";
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ROOT}/`);
  await expect(page.getByRole("banner").getByRole("link", { name: /^Bike on GitHub/ })).toHaveAttribute("href", REPO);
  await expect(page.getByRole("link", { name: /^Open source: Bike on GitHub/ })).toHaveAttribute("href", REPO);
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "Bike on GitHub" })).toHaveAttribute("href", REPO);
  await page.screenshot({ path: shot("o5b-home.png") });

  await page.goto(`${ROOT}/pricing`);
  const plans = page.getByRole("region", { name: "Plans" });
  // Open source first in the row, left of the hosted plans; support in its own box under them (Nov 13).
  const cards = plans.getByRole("heading", { level: 2 });
  await expect(cards).toHaveText(["Open source", "Business", "Enterprise", "Support"]);
  await expect(plans).toContainText("Apache-2.0, Bike 2.0.0");
  await expect(plans.getByRole("link", { name: "Get it on GitHub" })).toHaveAttribute("href", REPO);
  await expect(plans.getByRole("group", { name: "Support" }).getByRole("link", { name: "Contact us" })).toHaveAttribute("href", "/contact");
  await expect(page.getByRole("columnheader")).toHaveText(["", "Open source", "Business", "Enterprise"]);
  await page.screenshot({ path: shot("o5b-pricing.png") });
  await page.screenshot({ path: shot("o5b-pricing-full.png"), fullPage: true });

  await page.goto(`${ROOT}/docs/install`);
  await expect(page.getByRole("heading", { level: 1, name: "Install" })).toBeVisible();
  await expect(page.getByText(`git clone --branch v2.0.0 ${REPO}.git`)).toBeVisible();
});

// Home's first fold: two buttons only, and its four videos, each opening large in a popup (Dec 31).
test("the home page's videos: Bike on the left, any AI agent on the right, and each opens in a popup", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
    await page.goto(`${ROOT}/`);
    await expect(page.locator("[data-cta]").getByRole("link")).toHaveText([/^Start free/, /Watch videos$/]);
    const open = page.getByRole("button", { name: /^Open the video larger/ });
    await expect(open).toHaveCount(4);
    const paused = () => page.locator("[data-one] video").evaluateAll((all) => all.map((v) => (v as HTMLVideoElement).paused));
    await page.getByRole("button", { name: "Pause the video" }).nth(1).click();
    await open.nth(2).click();
    const popup = page.getByRole("dialog", { name: "Bike · Customer contracts" });
    await expect(popup).toBeVisible();
    await expect.poll(() => popup.locator("video").evaluate((v) => (v as HTMLVideoElement).currentTime)).toBeGreaterThan(0);
    expect(await paused()).toEqual([true, true, true, true]);
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
    // The others go on; the one the visitor paused stays paused.
    await expect.poll(paused).toEqual([false, true, false, false]);
    await open.nth(3).click();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await open.nth(0).click();
    await page.mouse.click(4, 4);
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

// "Book a 30-minute setup" beside Start free on Pricing's plans, at 1440 and on a phone: the contact form with the
// message filled in.
test("Book a 30-minute setup: beside Start free on Pricing, to the contact form ready to send", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
    await page.goto(`${ROOT}/pricing`);
    const plans = page.getByRole("region", { name: "Plans" });
    const links = plans.getByRole("link", { name: "Book a 30-minute setup" });
    await expect(links).toHaveCount(2);
    for (const a of await links.all()) await expect(a).toHaveAttribute("href", "/contact?topic=setup");
    await links.first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: shot(`setup-pricing-${width}.png`) });
  }
  await page.getByRole("region", { name: "Plans" }).getByRole("link", { name: "Book a 30-minute setup" }).first().click();
  await page.waitForURL(`${ROOT}/contact?topic=setup`);
  await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("I’d like a 30-minute setup call for my company.");
});

// On a phone the header's links fold into Menu: the same few links, GitHub, Log in and Start free.
test("on a phone, Menu shows the header's links and Log in, and takes you there", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ROOT}/`);
  await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  const menu = page.getByRole("navigation", { name: "Menu", exact: true });
  await expect(menu).toBeHidden();
  await page.getByText("Menu", { exact: true }).click();
  for (const name of ["Product", "Solutions", "Videos", "Docs", "Blog", "Pricing", "Contact", "Log in", "Start free"]) await expect(menu.getByRole("link", { name, exact: true }).first(), name).toBeVisible();
  await menu.getByRole("link", { name: "Videos", exact: true }).click();
  await expect(page).toHaveURL(/\/videos$/);
  await expect(page.getByRole("navigation", { name: "Menu", exact: true })).toBeHidden();
});

test("Videos: every video in the list plays, with its poster and captions, at 1440 and on a phone", async ({ page }) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
    await page.goto(`${ROOT}/videos`);
    const picks = page.getByRole("complementary", { name: "Videos" }).getByRole("link");
    const count = await picks.count();
    expect(count).toBe(7);
    for (let i = 0; i < count; i++) {
      await picks.nth(i).click();
      const video = page.locator(".v-panel:not([hidden]) video");
      await expect(video).toBeVisible();
      await expect.poll(() => video.evaluate((v: HTMLVideoElement) => { v.preload = "metadata"; v.load(); return new Promise<number>((r) => { v.onloadedmetadata = () => r(v.duration); setTimeout(() => r(0), 5000); }); })).toBeGreaterThan(20);
      const poster = await video.getAttribute("poster");
      expect((await page.request.get(`${ROOT}${poster}`)).ok()).toBe(true);
      const vtt = await video.locator("track").getAttribute("src");
      expect(await (await page.request.get(`${ROOT}${vtt}`)).text()).toMatch(/^WEBVTT/);
    }
    await page.screenshot({ path: shot(`videos-${width}.png`), fullPage: true });
  }
});
