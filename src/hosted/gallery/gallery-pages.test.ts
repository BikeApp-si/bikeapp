// Bike 1's hosted/tests/gallery-pages.test.ts: which sets the gallery shows, a set's text before a company adds it,
// and the gallery's pages. The plan and the add page need the kernel's set-adding (Bike 1's server/kernel/gallery/add.ts
// and server/gallery/page.ts), which Freewheel hasn't built yet: those tests are skipped under their own names.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { GalleryIndex, GallerySet } from "../site/gallery.tsx";
import { loadSet } from "./format.ts";
import { listedSet, listedSets } from "./list.ts";
import { setText } from "./text.ts";

// G2: which sets the gallery shows, a set's text before a company adds it, the plan an admin reads before Add,
// and what the add page offers.

const SAMPLE = fileURLToPath(new URL("./sample", import.meta.url));
const sample = () => loadSet(SAMPLE);
const lines = (sections: { heading: string; lines: string[] }[], heading: string) => sections.find((s) => s.heading === heading)?.lines ?? [];
const render = (el: unknown) => String(el);

describe("the listed sets", () => {
  // A gallery folder with the sample listed, the sample again unlisted, and a folder that isn't a set.
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "gallery-"));
    cpSync(SAMPLE, path.join(dir, "office"), { recursive: true });
    cpSync(SAMPLE, path.join(dir, "draft"), { recursive: true });
    const manifest = path.join(dir, "draft", "set.json");
    writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), listed: false, name: "Draft office" }));
    cpSync(path.join(SAMPLE, "apps"), path.join(dir, "notes"), { recursive: true });
  });

  it("shows only the sets marked listed, each by its folder's name", () => {
    expect(listedSets(dir).map((s) => s.key)).toEqual(["office"]);
    expect(listedSet("office", dir)?.name).toBe("Sample office");
  });

  it("reads an unlisted set, an unknown one and an odd name as no set", () => {
    expect(listedSet("draft", dir)).toBeUndefined();
    expect(listedSet("nothing", dir)).toBeUndefined();
    expect(listedSet("../office", dir)).toBeUndefined();
  });

  it("is empty with no gallery folder, so there's no gallery", () => {
    expect(listedSets(path.join(dir, "none"))).toEqual([]);
  });

  it("isn't listed unless set.json says so", () => {
    const { listed: _, ...rest } = JSON.parse(readFileSync(path.join(SAMPLE, "set.json"), "utf8"));
    const d = mkdtempSync(path.join(tmpdir(), "gallery-"));
    cpSync(SAMPLE, path.join(d, "office"), { recursive: true });
    writeFileSync(path.join(d, "office", "set.json"), JSON.stringify(rest));
    expect(listedSets(d)).toEqual([]);
  });
});

describe("a set's text, before a company adds it", () => {
  it("reads as Customize's text, with each role slot named and a group as a group", () => {
    const apps = setText(sample());
    expect(apps.map((a) => a.name)).toEqual(["Categories", "Requests", "Allowances"]);
    const requests = apps.find((a) => a.key === "requests")!;
    expect(lines(requests.sections, "Who can see and do what")).toEqual(["Everyone sees their own requests and can add them.", "Approver sees every request, edit and move them."]);
    expect(lines(requests.sections, "Company rules that apply here")[0]).toBe("Requests over $1,000 are sent to the team leads.");
    expect(lines(apps[0]!.sections, "Who can see and do what")[0]).toBe("Team leads see every category, add and edit them.");
  });

  it("gives each app the colour a company would give it, after its last app", () => {
    expect(setText(sample()).map((a) => a.color)).toEqual(["violet", "sky", "green"]);
    expect(setText(sample(), undefined, "violet").map((a) => a.color)).toEqual(["sky", "green", "amber"]);
  });

  it("is the same every time", () => {
    expect(setText(sample())).toEqual(setText(sample()));
  });
});

describe("the plan and the add page", () => {
  // Needs the kernel's set-adding (previewSet, addPage), not built in Freewheel yet.
  it.skip("shows each app's text with the company's people, the admin as You, and what else it changes", () => {});
  // Needs the kernel's set-adding (previewSet), not built in Freewheel yet.
  it.skip("has no plan when something is refused", () => {});
  // Needs the kernel's set-adding (addPage), not built in Freewheel yet.
  it.skip("offers the apps with what each needs, the slots and people suggested by job title; admins only", () => {});
});

const GALLERY = fileURLToPath(new URL("../../../gallery", import.meta.url));

// G3: the CBSE school set is listed, marked Beta, and its pages say so.
describe("the CBSE school set in the gallery", () => {
  it("is listed and in beta", () => {
    const set = listedSet("cbse-school", GALLERY);
    expect(set).toMatchObject({ name: "K-12 school (CBSE)", listed: true, beta: true });
  });

  it("shows Beta on the gallery and on its page", () => {
    const set = listedSet("cbse-school", GALLERY)!;
    const apps = setText(set);
    const list = render(GalleryIndex({ sets: [{ set, apps }] }));
    expect(list).toMatch(/K-12 school \(CBSE\)<span[^>]*>Beta<\/span>/);
    const page = render(GallerySet({ set, apps }));
    expect(page).toContain("App set · K-12 school (CBSE) · Beta");
    expect(page).toContain("It’s in beta: it’s new, so expect it to change as schools use it, and tell us what’s missing.");
  });
});

// G4: the professional services set is listed beside the school's, marked Beta for firms, and the plan an admin reads
// before Add is its page's text with the company's people in the roles.
describe("the professional services set in the gallery", () => {
  it("is listed with the school's, and in beta", () => {
    expect(listedSets(GALLERY).map((s) => s.key)).toEqual(["cbse-school", "services-firm"]);
    expect(listedSet("services-firm", GALLERY)).toMatchObject({ name: "Professional services firm", listed: true, beta: true, usedBy: "firms" });
  });

  it("says Beta for firms on its page", () => {
    const set = listedSet("services-firm", GALLERY)!;
    const page = render(GallerySet({ set, apps: setText(set) }));
    expect(page).toContain("App set · Professional services firm · Beta");
    expect(page).toContain("It’s in beta: it’s new, so expect it to change as firms use it, and tell us what’s missing.");
  });

  // Needs the kernel's set-adding (previewSet) and a company's people, not built in Freewheel yet.
  it.skip("reads in the plan as on its page: the same parts and the same rules, with the company's people in the roles", () => {});
});
