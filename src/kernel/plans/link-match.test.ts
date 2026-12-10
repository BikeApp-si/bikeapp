// Links from an export's ids (Dec 10: 390 deals came in with no company or contact, 867 activities with no
// person or deal). Found from the files alone, by exact values; what can't be matched is listed, never guessed.
import { describe, expect, it } from "vitest";
import type { Sheet } from "../../appfile/file.ts";
import { findLinks, linesOf, type LinkSheet } from "./link-match.ts";

const col = (id: string, type: string, link?: string) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), type, ...(link ? { link: { sheet: link } } : {}) });
const sheet = (id: string, columns: ReturnType<typeof col>[]) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), titleColumn: columns[0]!.id, columns }) as unknown as Sheet;

const companies = sheet("companies", [col("name", "text"), col("crm", "text")]);
const people = sheet("people", [col("name", "text"), col("crm", "text"), col("company", "link", "companies")]);
const deals = sheet("deals", [col("number", "text"), col("company", "link", "companies"), col("contact", "link", "people")]);
const activities = sheet("activities", [col("summary", "text"), col("person", "link", "people"), col("deal", "link", "deals")]);

const files = [
  { file: "companies.csv", table: [["id", "name", "city"], ["A-1", "Hical", "Bengaluru"], ["A-2", "Akzam", "Kochi"], ["A-3", "Malabar", "Kochi"]] },
  { file: "contacts.csv", table: [["id", "name", "account_id", "phone"], ["C-1", "Mayank Bedi", "A-1", "-"], ["C-2", "Asha Rao", "A-2", ""], ["C-3", "Ravi K", "A-9", ""], ["C-4", "Neha S", "A-3", ""], ["C-5", "Joe P", "A-1", ""]] },
  { file: "deals.csv", table: [["deal_id", "account_id", "contact_id", "stage"], ["D-1", "A-1", "C-1", "Target"], ["D-2", "A-2", "C-2", "Proposal"], ["D-3", "A-3", "", "Target"]] },
  {
    file: "activities.csv",
    table: [["deal_id", "contact_id", "summary", "channel"], ["D-1", "C-1", "Intro call", "Phone"], ["D-2", "C-2", "Sent deck", "Email"], ["D-2", "C-2", "Sent deck", "Email"], ["", "C-3", "Met at event", "Event"]],
  },
];

const ids = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i + 1}`);
const rows = {
  companies: [{ name: "Hical", crm: "A-1" }, { name: "Akzam", crm: "A-2" }, { name: "Malabar", crm: "A-3" }].map((data, i) => ({ id: ids("co", 3)[i]!, data })),
  people: [{ name: "Mayank Bedi", crm: "C-1" }, { name: "Asha Rao", crm: "C-2" }, { name: "Ravi K", crm: "C-3" }, { name: "Neha S", crm: "C-4" }, { name: "Joe P", crm: "C-5" }].map((data, i) => ({ id: ids("pe", 5)[i]!, data })),
  deals: [{ number: "D-1" }, { number: "D-2" }, { number: "D-3" }].map((data, i) => ({ id: ids("de", 3)[i]!, data })),
  activities: [{ summary: "Intro call" }, { summary: "Sent deck" }, { summary: "Sent deck" }, { summary: "Met at event" }].map((data, i) => ({ id: ids("ac", 4)[i]!, data })),
};
const sheets: LinkSheet[] = [
  { app: "sales", key: "sales", sheet: companies, rows: rows.companies },
  { app: "sales", key: "sales", sheet: people, rows: rows.people },
  { app: "sales", key: "sales", sheet: deals, rows: rows.deals },
  { app: "sales", key: "sales", sheet: activities, rows: rows.activities },
];
const linkOf = (out: ReturnType<typeof findLinks>, s: Sheet, c: string) => out.links.find((l) => l.sheet === s && l.column.id === c);

describe("links from an export's ids", () => {
  it("finds each row's file line by its text values, pairing identical lines in order", () => {
    expect([...linesOf(activities, rows.activities, files[3]!.table)]).toEqual([["ac1", 0], ["ac2", 1], ["ac3", 2], ["ac4", 3]]);
  });

  it("links deals to their company and contact, people to their company, activities to their deal and person", () => {
    const out = findLinks(sheets, files);
    expect(out.skipped).toEqual([]);
    expect(linkOf(out, deals, "company")).toMatchObject({ from: "account_id", set: [{ row: "de1", target: "co1" }, { row: "de2", target: "co2" }, { row: "de3", target: "co3" }], unmatched: [] });
    expect(linkOf(out, deals, "contact")).toMatchObject({ from: "contact_id", set: [{ row: "de1", target: "pe1" }, { row: "de2", target: "pe2" }] });
    expect(linkOf(out, activities, "deal")!.set).toEqual([{ row: "ac1", target: "de1" }, { row: "ac2", target: "de2" }, { row: "ac3", target: "de2" }]);
    expect(linkOf(out, activities, "person")!.set.map((s) => s.target)).toEqual(["pe1", "pe2", "pe2", "pe3"]);
  });

  it("lists a value no row has, and links nothing for it", () => {
    const l = linkOf(findLinks(sheets, files), people, "company")!;
    expect(l.set).toEqual([{ row: "pe1", target: "co1" }, { row: "pe2", target: "co2" }, { row: "pe4", target: "co3" }, { row: "pe5", target: "co1" }]);
    expect(l.unmatched).toEqual([{ row: "pe3", value: "A-9" }]);
  });

  it("keeps a link that is already there", () => {
    const linked = sheets.map((s) => (s.sheet === deals ? { ...s, rows: s.rows.map((r, i) => (i === 0 ? { ...r, data: { ...r.data, company: "co3" } } : r)) } : s));
    expect(linkOf(findLinks(linked, files), deals, "company")!.set.map((s) => s.row)).toEqual(["de2", "de3"]);
  });

  it("links nothing when two columns would link differently", () => {
    const two = files.map((f) => (f.file === "deals.csv" ? { ...f, table: f.table.map((l, i) => [...l, i === 0 ? "partner_id" : ["A-2", "A-3", "A-1"][i - 1]!]) } : f));
    const out = findLinks(sheets, two);
    expect(linkOf(out, deals, "company")).toBeUndefined();
    expect(out.skipped[0]!.why).toBe("account_id and partner_id both look like company and don't agree");
  });

  it("doesn't count a cell that stands for nothing (\"-\", n/a) as an id (Dec 10: 174 of 861 deal ids were \"-\")", () => {
    const dashes = files.map((f) => (f.file === "activities.csv" ? { ...f, table: [...f.table.slice(0, 4), ["-", "C-3", "Met at event", "Event"]] } : f.file === "contacts.csv" ? { ...f, table: f.table.map((l, i) => (i === 3 ? [l[0]!, l[1]!, "-", l[3]!] : l)) } : f));
    const out = findLinks(sheets, dashes);
    expect(linkOf(out, activities, "deal")!.set).toHaveLength(3);
    // Ravi's "-" is no company, not a company Bike can't find.
    expect(linkOf(out, people, "company")!.unmatched).toEqual([]);
    expect(linkOf(out, people, "company")!.set).toHaveLength(4);
  });

  it("says when a column nearly links, rather than passing over it", () => {
    const half = files.map((f) => (f.file === "deals.csv" ? { ...f, table: f.table.map((l, i) => (i === 0 ? l : [l[0]!, i === 1 ? "A-1" : `X-${i}`, l[2]!, l[3]!])) } : f));
    const half2 = half.map((f) => (f.file === "deals.csv" ? { ...f, table: [...f.table, ["D-4", "A-2", "", "Target"]] } : f));
    const out = findLinks(sheets.map((s) => (s.sheet === deals ? { ...s, rows: [...s.rows, { id: "de4", data: { number: "D-4" } }] } : s)), half2);
    expect(out.skipped).toContainEqual({ sheet: deals, column: expect.objectContaining({ id: "company" }), why: "only 2 of 4 account_id values are in Companies" });
  });

  it("links nothing from a column that is mostly not ids", () => {
    const few = files.map((f) => (f.file === "deals.csv" ? { ...f, table: f.table.map((l, i) => (i === 0 ? l : [l[0]!, i === 1 ? "A-1" : "unknown", l[2]!, l[3]!])) } : f));
    expect(linkOf(findLinks(sheets, few), deals, "company")).toBeUndefined();
  });
});
