import { BIKE_GUIDE } from "../../ai/guide/bike-guide.ts";

// The Bike guide read as parts, for the docs (E1): its sections by heading, each with its paragraphs and its bullets
// by their label ("Reports (admins)", "The Data tab"). The docs say only what the guide says, so a missing part is
// an error, never a quiet gap: a test builds every page.

// line: the bullet as written, for a section read as a plain list.
export type GuideSection = { paragraphs: string[]; bullets: { label: string | null; text: string; line: string }[] };

// In Elsewhere in Bike, a bullet that runs on into another ("People: … Settings (admins): …") is two.
const NEXT_LABEL = /\.\s(?=[A-Z][\w ]*(?: \([a-z ]+\))?: )/;
// "Reports (admins): asked in words…" → label "Reports (admins)", text "asked in words…"
const LABELLED = /^([A-Z⌘][\w ⌘,]*(?: \([a-z ]+\))?): (.*)$/s;

export function readGuide(guide = BIKE_GUIDE): Map<string, GuideSection> {
  const sections = new Map<string, GuideSection>();
  const [intro, ...rest] = guide.split(/^## /m);
  sections.set("", { paragraphs: paragraphsOf(intro!.replace(/^# .*\n/, "")), bullets: [] });
  for (const part of rest) {
    const nl = part.indexOf("\n");
    const heading = part.slice(0, nl).trim();
    const body = part.slice(nl + 1);
    const bullets = body
      .split("\n")
      .filter((l) => l.startsWith("- "))
      .flatMap((l) => (heading === "Elsewhere in Bike" ? l.slice(2).split(NEXT_LABEL) : [l.slice(2)]))
      .map((b) => {
        const m = LABELLED.exec(b);
        return m ? { label: m[1]!, text: m[2]!, line: b } : { label: null, text: b, line: b };
      });
    sections.set(heading, { paragraphs: paragraphsOf(body.split("\n").filter((l) => !l.startsWith("- ")).join("\n")), bullets });
  }
  return sections;
}

const paragraphsOf = (s: string) =>
  s
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

// One part, or an error naming what the docs expected to find.
export function section(g: Map<string, GuideSection>, heading: string): GuideSection {
  const s = g.get(heading);
  if (!s) throw new Error(`The Bike guide has no section “${heading}” (it has ${[...g.keys()].map((k) => `“${k}”`).join(", ")}).`);
  return s;
}

export function bullet(g: Map<string, GuideSection>, heading: string, label: string): string {
  const b = section(g, heading).bullets.find((x) => x.label === label);
  if (!b) throw new Error(`The Bike guide's “${heading}” has no “${label}”.`);
  return sentence(b.text);
}

export function paragraph(g: Map<string, GuideSection>, heading: string, startsWith: string): string {
  const p = section(g, heading).paragraphs.find((x) => x.startsWith(startsWith));
  if (!p) throw new Error(`The Bike guide's “${heading}” has no paragraph starting “${startsWith}”.`);
  return p;
}

// A guide line starts in lower case after its label ("asked in words…"); on a page it starts a sentence.
export const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
