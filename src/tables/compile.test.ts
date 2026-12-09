import { describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { compileApp, compileCompany, CompileError, tableName, type App } from "./compile.ts";

const file = (sheets: CapabilityFile["sheets"], name = "Deals"): CapabilityFile => ({ name, icon: "layout-grid", sheets, roles: [], rules: [], later: [] });
const none = () => null;

const deals: App = {
  key: "deals",
  id: "app-deals",
  file: file([
    {
      id: "deals",
      name: "Deals",
      kind: "document",
      titleColumn: "name",
      steps: [{ id: "open", name: "Open", start: true }, { id: "won", name: "Won", end: "final" }],
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "email", name: "Email", type: "email", unique: true },
        { id: "value", name: "Value", type: "money" },
        { id: "budget", name: "Budget", type: "money_range" },
        { id: "from", name: "From", type: "date" },
        { id: "owner", name: "Owner", type: "person" },
        { id: "kind", name: "Kind", type: "choice", options: [{ id: "new", name: "New" }, { id: "renewal", name: "Renewal" }] },
        { id: "status", name: "Status", type: "step" },
        { id: "total", name: "Total", type: "computed", result: "money", expr: { sumOf: { sheet: "lines", column: "amount" } } },
        { id: "left", name: "Days left", type: "computed", result: "days", expr: { op: "days_until", args: [{ col: "from" }] } },
      ],
    },
    { id: "lines", name: "Lines", kind: "lines", parentSheet: "deals", titleColumn: "item", columns: [{ id: "item", name: "Item", type: "text" }, { id: "amount", name: "Amount", type: "money" }] },
    {
      id: "notes",
      name: "Notes",
      kind: "list",
      titleColumn: "text",
      columns: [
        { id: "text", name: "Text", type: "text" },
        { id: "deal", name: "Deal", type: "link", link: { sheet: "deals" } },
        { id: "topic", name: "Topic", type: "link", link: { sheet: "topics", pick: true } },
      ],
    },
    { id: "topics", name: "Topics", kind: "list", titleColumn: "name", columns: [{ id: "name", name: "Name", type: "text" }] },
    {
      id: "moves",
      name: "Moves",
      kind: "ledger",
      titleColumn: "amount",
      ledger: { account: "who", amount: "amount", balance: "balance", reverses: "reverses" },
      columns: [
        { id: "who", name: "Who", type: "person" },
        { id: "amount", name: "Amount", type: "number" },
        { id: "balance", name: "Balance", type: "number" },
        { id: "reverses", name: "Reverses", type: "link", link: { sheet: "moves" } },
      ],
    },
  ]),
};

const tables = compileApp(deals, none);
const table = (sheet: string) => tables.find((t) => t.sheet === sheet)!;
const col = (sheet: string, name: string) => table(sheet).columns.find((c) => c.name === name);

describe("an app file compiled to tables", () => {
  it("makes one table per sheet, named by the app and the sheet", () => {
    expect(tables.map((t) => t.name)).toEqual(["deals__deals", "deals__lines", "deals__notes", "deals__topics", "deals__moves"]);
  });

  it("gives every table the kernel's own columns", () => {
    expect(table("topics").columns.map((c) => c.name).slice(0, 6)).toEqual(["__id", "__seq", "__version", "__created_at", "__created_by", "__updated_at"]);
  });

  it("types each question: money in cents, dates as dates, people as references to People", () => {
    expect(col("deals", "value")?.sql).toBe("bigint");
    expect(col("deals", "from")?.sql).toBe("date");
    expect(col("deals", "owner")).toMatchObject({ sql: "uuid", references: { table: "people" } });
    expect(col("deals", "email")?.sql).toBe("text");
  });

  it("keeps a money range as two columns", () => {
    expect([col("deals", "budget__from")?.sql, col("deals", "budget__to")?.sql]).toEqual(["bigint", "bigint"]);
  });

  it("allows only a choice's options and a sheet's steps", () => {
    expect(col("deals", "kind")?.allowed).toEqual(["new", "renewal"]);
    expect(col("deals", "status")?.allowed).toEqual(["open", "won"]);
  });

  it("stores a total of the lines, but not a value that depends on today", () => {
    expect(col("deals", "total")?.sql).toBe("bigint");
    expect(col("deals", "left")).toBeUndefined();
  });

  it("ties lines to their document: they go when it goes", () => {
    expect(col("lines", "__parent")).toMatchObject({ notNull: true, references: { table: "deals__deals", onDelete: "cascade" } });
  });

  it("links rows: a link within the app goes with its row, a pick from a list is emptied", () => {
    expect(col("notes", "deal")?.references).toEqual({ table: "deals__deals", onDelete: "cascade" });
    expect(col("notes", "topic")?.references).toEqual({ table: "deals__topics", onDelete: "set null" });
  });

  it("indexes links and steps, and makes a unique question unique, case and spaces aside", () => {
    expect(table("notes").indexes.filter((i) => !i.name.endsWith("_sort_ix") && !i.search && i.on !== "__seq").map((i) => i.on)).toEqual(["deal", "topic"]);
    expect(table("deals").indexes.find((i) => i.unique)?.on).toBe(`lower(btrim("email"))`);
  });

  it("indexes the order rows were written in, each column a table sorts by, choices and text for search (G4)", () => {
    const on = (t: string) => table(t).indexes.map((i) => [i.on, !!i.search]);
    expect(on("deals")).toEqual(expect.arrayContaining([
      ["__seq", false],
      [`lower("name"), "__seq"`, false],
      [`"name" gin_trgm_ops`, true],
      [`lower("email"), "__seq"`, false],
      [`"value", "__seq"`, false],
      [`"budget__from", "__seq"`, false],
      [`"from", "__seq"`, false],
      [`"kind", "__seq"`, false],
      [`"status", "__seq"`, false],
      [`"total", "__seq"`, false],
    ]));
    // Nothing for what is worked out when read, and nothing for lines, which are read with their document.
    expect(table("deals").indexes.some((i) => i.on.includes(`"left"`))).toBe(false);
    expect(table("lines").indexes.map((i) => i.on)).toEqual(["__parent"]);
  });

  it("only adds to a ledger", () => {
    expect(table("moves").appendOnly).toBe(true);
    expect(table("deals").appendOnly).toBe(false);
  });

  it("links across apps by their id", () => {
    const crm: App = { key: "crm", id: "app-crm", file: file([{ id: "accounts", name: "Accounts", kind: "list", titleColumn: "deal", columns: [{ id: "deal", name: "Deal", type: "link", link: { capability: "app-deals", sheet: "deals" } }] }], "CRM") };
    const all = compileCompany([deals, crm]);
    expect(all.find((t) => t.name === "crm__accounts")!.columns.find((c) => c.name === "deal")?.references).toEqual({ table: "deals__deals", onDelete: "set null" });
  });

  it("refuses a link to an app that isn't there, and a question id the kernel keeps for itself", () => {
    const bad = (columns: CapabilityFile["sheets"][number]["columns"]): App => ({ key: "x", id: "x", file: file([{ id: "s", name: "S", kind: "list", titleColumn: "a", columns }]) });
    expect(() => compileApp(bad([{ id: "a", name: "A", type: "link", link: { capability: "nowhere", sheet: "s" } }]), none)).toThrow(CompileError);
    expect(() => compileApp(bad([{ id: "__id", name: "A", type: "text" }]), none)).toThrow("can't start with");
  });

  it("keeps table names within Postgres's 63 characters, and the same every time", () => {
    const long = tableName("a".repeat(40), "b".repeat(40));
    expect(long.length).toBeLessThanOrEqual(63);
    expect(tableName("a".repeat(40), "b".repeat(40))).toBe(long);
  });
});
