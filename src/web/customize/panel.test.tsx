import { describe, expect, it } from "vitest";
import { fernwoodFiles, fernwoodNames } from "../../../test/fernwood.ts";
import type { CapabilityFile } from "../../appfile/file.ts";
import { applyChanges } from "../../kernel/customize/changes.ts";
import { renderCapabilityPicture } from "../../kernel/customize/picture.ts";
import { renderCapabilityText, versionLine, type TextCtx } from "../../kernel/customize/text.ts";
import { HowItWorks } from "./panel.tsx";

// The right side of Customize (V1): Customer contracts as its text and its picture, and a waiting change marked.
const files = fernwoodFiles();
const names = fernwoodNames();
const [capId, saved] = [...files].find(([, f]) => f.name === "Customer contracts")!;
const ctx: TextCtx = { capId, files, personName: (id) => names.get(id), viewerId: null };

async function panel(file: CapabilityFile, before: CapabilityFile | null, line: string) {
  const text = renderCapabilityText(file, { ...ctx, files: new Map([...files, [capId, file]]) });
  const picture = renderCapabilityPicture(file, ctx, before);
  return { text, html: await (<HowItWorks appName={file.name} versionLine={line} text={text} picture={picture} preview={!!before} />).toString() };
}

describe("How Customer contracts works", () => {
  const line = versionLine({ version: 4, at: new Date("2026-10-21T10:00:00Z"), by: "Wade" }, new Date("2026-12-07T10:00:00Z"), "UTC");

  it("draws the heading, the version line and the switch kept in this browser", async () => {
    const { html } = await panel(saved, null, line);
    expect(html).toContain("How Customer contracts works");
    expect(line).toMatch(/^Version 4 · /);
    expect(html).toContain(line);
    expect(html).toContain(">Picture</button>");
    expect(html).toContain(">Text</button>");
    expect(html).toContain("localStorage");
    expect(html).not.toContain("This preview adds");
  });

  it("shows every section's heading, as text and pictured", async () => {
    const { text, html } = await panel(saved, null, line);
    const textPart = html.slice(html.indexOf('data-view="text"'));
    for (const s of text) expect(textPart).toContain(`>${s.heading}</div>`);
    expect(text.map((s) => s.heading)).toContain("Who can see and do what");
    expect(html).toContain('aria-label="Who can see and do what"');
  });

  it("draws the steps as a flow", async () => {
    const { html } = await panel(saved, null, line);
    const pictured = html.slice(html.indexOf('data-view="picture"'), html.indexOf('data-view="text"'));
    expect(pictured).toContain("<ol");
    for (const step of saved.sheets.find((s) => s.id === "contracts")!.steps!.filter((s) => !s.end)) expect(pictured).toContain(`aria-label="${step.name}"`);
    expect(pictured).toContain("then");
  });

  it("marks what a waiting change adds", async () => {
    const after = applyChanges(saved, [{ kind: "add_step", sheet: "contracts", step: { id: "legal_review", name: "Legal review" }, after: "draft" }]);
    const { html } = await panel(after, saved, "Preview of version 5");
    expect(html).toContain("Preview of version 5");
    expect(html).toContain("This preview adds");
    expect(html).toContain("1 new");
    expect(html).toContain('aria-label="Legal review"');
    expect(html).toContain(">New</span>");
    expect(html).toContain("#DDF6E2");
  });
});
