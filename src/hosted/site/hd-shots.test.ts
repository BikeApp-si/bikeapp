import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DASHLETS } from "./hero-dashlets.tsx";

// Only HD screenshots on the site (Dec 9; the site only, not test captures): every screenshot is at least 1,280 pixels wide, so it stays sharp at
// its widest place on a page (about 760 points) on a 2x screen, give or take. Icons and the share card aren't screenshots.
const DIR = fileURLToPath(new URL("./files/", import.meta.url));
const NOT_SHOTS = new Set(["apple-icon.png", "og.png", "run-bike-from-claude-code-poster.jpg"]);
const MIN_WIDTH = 1280;

// An image's width from its header: PNG's IHDR, or a JPEG's first frame (SOF) marker.
function widthOf(b: Buffer): number {
  if (b.readUInt32BE(0) === 0x89504e47) return b.readUInt32BE(16);
  for (let i = 2; i < b.length; ) {
    const marker = b[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return b.readUInt16BE(i + 7);
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error("No frame in this JPEG");
}

describe("the site's screenshots", () => {
  it("are all HD", () => {
    const shots = readdirSync(DIR).filter((f) => /\.(png|jpe?g)$/i.test(f) && !NOT_SHOTS.has(f) && !f.endsWith("-og.png"));
    expect(shots.length).toBeGreaterThan(0);
    const low = shots.map((f) => [f, widthOf(readFileSync(DIR + f))] as const).filter(([, w]) => w < MIN_WIDTH);
    expect(low, "screenshots under 1,280 px wide").toEqual([]);
  });
  it("and the home page's close-up cuts are HD too: two pixels of the file per point shown", () => {
    for (const d of DASHLETS) expect(widthOf(readFileSync(DIR + d.src)), d.src).toBeGreaterThanOrEqual(2 * d.width * d.zoom);
  });
});
