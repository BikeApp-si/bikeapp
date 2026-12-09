import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BIKE_GUIDE } from "../../ai/guide/bike-guide.ts";
import { docPages, GROUPS, type Block } from "./pages.ts";

// The docs (E1): written from the Bike guide by a fixed template, so they say only what the guide says.
const textOf = (b: Block) => (b.kind === "list" ? b.items.join(" ") : b.text);
const fromGuide = (guide?: string) => docPages(guide).filter((p) => p.group !== "Run Bike yourself");
const words = (guide?: string) => fromGuide(guide).map((p) => [p.title, p.lead, ...p.blocks.map(textOf)].join("\n"));

describe("the docs", () => {
  it("has the approved pages, in their groups and order, each with its own address", () => {
    const pages = docPages();
    expect(pages.map((p) => p.title)).toEqual([
      "What Bike is", "Signing in", "Setting up your company", "Home",
      "An app and its sheets", "The Data tab", "Forms and records", "Views and the board", "Your Inbox", "Waiting on me", "Emails from Bike", "Answering by email", "Search with ⌘K", "People",
      "Build from your documents", "Describe an app in words", "Start from an app set", "Bringing in a spreadsheet", "Customize", "What Customize can't change", "Rules", "Who sees what", "Reports and Chats", "Duplicates and gaps", "Add one for every row", "Ontology and company rules", "Audit log", "Undo", "Settings",
      "Work in Bike from your own AI", "Agents and their limits", "What the AI does, and doesn’t",
      "Accounts", "Invoices, bills and payments", "Tax by country", "Statements and closing",
      "Install", "Back up and restore", "Update", "AI, email and settings",
      "Limits", "Words in Bike", "Not in Bike yet",
    ]);
    expect(pages.map((p) => GROUPS.indexOf(p.group as (typeof GROUPS)[number]))).toEqual([...pages.map((p) => GROUPS.indexOf(p.group as (typeof GROUPS)[number]))].sort());
    expect(new Set(pages.map((p) => p.slug)).size).toBe(pages.length);
    expect(pages.find((p) => p.title === "Search with ⌘K")!.slug).toBe("search-with-k");
    for (const p of pages) expect(p.blocks.length, p.title).toBeGreaterThan(0);
  });

  it("is the same every time", () => {
    expect(docPages()).toEqual(docPages());
  });

  it("changes when the guide does", () => {
    const changed = BIKE_GUIDE.replace("Inbox, for everyone: To do", "Inbox, for everyone: Things to do");
    expect(changed).not.toBe(BIKE_GUIDE);
    expect(words(changed).join("\n")).toContain("Things to do");
    expect(words().join("\n")).not.toContain("Things to do");
  });

  it("refuses to build when a part it reads is gone from the guide, never leaving a gap", () => {
    expect(() => docPages(BIKE_GUIDE.replace("- ⌘K: ", "- Search: "))).toThrow("has no “⌘K”");
    expect(() => docPages(BIKE_GUIDE.replace("## Not in Bike yet", "## Later"))).toThrow("has no section “Not in Bike yet”");
  });

  it("lists what isn't in Bike yet only on its own page, as the guide says it", () => {
    const pages = fromGuide();
    const notYet = pages.find((p) => p.title === "Not in Bike yet")!;
    expect(notYet.blocks.map(textOf).join(" ")).toBe(BIKE_GUIDE.slice(BIKE_GUIDE.indexOf("## Not in Bike yet\n") + 19).trim());
    const all = words();
    pages.forEach((p, i) => p !== notYet && expect(all[i], p.title).not.toMatch(/an Automations page|mobile apps/));
  });

  it("has the open Bike's install guide under Run Bike yourself, as the install folder has it (F20)", () => {
    const pages = docPages();
    const own = pages.filter((p) => p.group === "Run Bike yourself");
    expect(own.map((p) => p.slug)).toEqual(["install", "back-up-and-restore", "update", "own-server-settings"]);
    expect(own[0]!.lead).toBe("Bike runs as one company at one address on a machine you control. Your data stays on that machine.");
    const copy = readFileSync(fileURLToPath(new URL("./content/own-server.md", import.meta.url)), "utf8");
    const guide = readFileSync(fileURLToPath(new URL("../../../install/README.md", import.meta.url)), "utf8");
    expect(copy).toBe(guide);
    const commands = own.flatMap((p) => p.blocks.filter((b) => b.kind === "code").map(textOf)).join("\n");
    expect(commands).toContain("git clone --branch v2.0.0 https://github.com/BikeApp-si/bikeapp.git");
    expect(commands).toContain("pg_restore");
    // "What Bike is" says where it runs.
    expect(pages[0]!.blocks.map(textOf).join(" ")).toContain("or on your own server with the open-source Bike, free under Apache-2.0.");
  });

  it("puts each page written by hand after the page it names, and refuses one with no place", async () => {
    const { MORE_PAGES } = await import("./more-pages.ts");
    const titles = docPages().map((p) => p.title);
    for (const { after, page } of MORE_PAGES) expect(titles.indexOf(page.title), page.title).toBe(titles.indexOf(after) + 1);
  });

  it("reads as plain words: no ids, code or template leftovers", () => {
    for (const w of words()) expect(w).not.toMatch(/[_{}<>`]|\$\{|undefined|null/);
  });
});
