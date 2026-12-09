// Renders the blog's pictures from blog-art.ts into site/files (pnpm blog:images): for each post its banner
// (blog-<slug>.jpg, 1600 × 600 at twice the pixels) and its social card (blog-<slug>-og.png, 1200 × 630), and the
// figures drawn for posts (720 wide, at twice the pixels). Run it after adding or changing a post, then commit the files.
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { bannerPage, FIGURES, figurePage, ogPage } from "./blog-art.ts";
import { allPosts, SERIES } from "./blog.tsx";

const FILES = fileURLToPath(new URL("./files/", import.meta.url));
// The fonts go in as data, so the page needs nothing from outside.
const font = (f: string) => `data:font/woff2;base64,${readFileSync(FILES + f).toString("base64")}`;
const fonts = { sans: font("Geist-Variable.woff2"), mono: font("GeistMono-Variable.woff2") };
const only = process.argv[2];

const browser = await chromium.launch();
const shoot = async (html: string, w: number, h: number, scale: number, path: string, type: "png" | "jpeg") => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  await page.setContent(html, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path, type, ...(type === "jpeg" ? { quality: 84 } : {}) });
  await page.close();
};

for (const p of allPosts()) {
  if (only && p.slug !== only) continue;
  await shoot(bannerPage(p.slug, fonts), 1600, 600, 2, `${FILES}blog-${p.slug}.jpg`, "jpeg");
  await shoot(ogPage(p.slug, SERIES[p.series], p.title, fonts), 1200, 630, 1, `${FILES}blog-${p.slug}-og.png`, "png");
  for (const f of FIGURES[p.slug] ?? []) await shoot(figurePage(f, fonts), 760, f.height + 40, 2, `${FILES}${f.file}`, "png");
  console.log(p.slug);
}
await browser.close();
