import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Sheet } from "../appfile/file.ts";
import { validateFile } from "../appfile/validate.ts";
import { connect } from "../db.ts";
import { PEOPLE } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, KernelError, setupCompany } from "./company.ts";
import { fromColumns } from "./setup.ts";
import { withOtherRows } from "./env.ts";
import { notRunning } from "./call.ts";
import { write, type Ctx } from "./write.ts";
import { asPerson, listRows } from "./reads.ts";
import { accessSummary } from "./access-summary.ts";
import { deletePreview } from "./delete-preview.ts";
import { renderCapabilityText } from "./customize/text.ts";
import { summedColumns } from "./query.ts";

// Ported from Bike 1's server/kernel/dated.test.ts (M30): values kept by the date each starts. The kernel keeps each
// row's Until, one row per key and From, and a row in force as it is; inForce reads the value in force on a row's
// date, or today.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-dated";
const S = schemaFor(COMPANY);
const ADA = PEOPLE.wade;
const MAYA = PEOPLE.krishna;
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-10-27" });
const LIMIT = { inForce: { sheet: "limits", is: "category", on: "date", value: "limit" } };
const CATEGORIES = [{ id: "meals", name: "Meals" }, { id: "travel", name: "Travel" }];

const limits: Sheet = {
  id: "limits",
  name: "Spending limits",
  kind: "dated",
  dated: { key: "category", from: "from", until: "until" },
  titleColumn: "category",
  row: { one: "limit", many: "limits" },
  columns: [
    { id: "category", name: "Category", type: "choice", options: CATEGORIES, required: true },
    { id: "from", name: "From", type: "date", required: true },
    { id: "limit", name: "Limit", type: "money", required: true },
    { id: "until", name: "Until", type: "date" },
  ],
};
const spendFile: CapabilityFile = {
  name: "Spend",
  icon: "wallet",
  sheets: [
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      row: { one: "expense", many: "expenses" },
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "who", name: "Who", type: "person", required: true, default: { kind: "creator" } },
        { id: "date", name: "Date", type: "date", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "category", name: "Category", type: "choice", options: CATEGORIES },
        { id: "limit_then", name: "Limit then", type: "computed", result: "money", expr: LIMIT },
        { id: "limit_row", name: "Limit row", type: "link", link: { sheet: "limits" } },
      ],
      checks: [{ id: "within", name: "Within the limit", condition: { op: "or", args: [{ op: "empty", args: [LIMIT] }, { op: "lte", args: [{ col: "amount" }, LIMIT] }] } }],
    },
    limits,
  ],
  roles: [
    { id: "finance", name: "Finance", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete"], scope: "all" },
    { id: "everyone", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], sheets: ["expenses"], scope: "own", scopeColumns: { expenses: { column: "who" } } },
    { id: "everyone_limits", name: "Everyone on limits", members: { kind: "everyone" }, can: ["see"], sheets: ["limits"], scope: "all" },
  ],
  rules: [],
  later: [],
};
const pricesFile: CapabilityFile = {
  name: "Prices",
  icon: "tag",
  sheets: [
    {
      id: "products",
      name: "Products",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Product", type: "text", required: true },
        { id: "now", name: "Price now", type: "computed", result: "money", expr: { inForce: { sheet: "prices", is: "self", value: "price" } } },
        { id: "self", name: "Self", type: "link", link: { sheet: "products" } },
        { id: "rate", name: "Mileage rate", type: "computed", result: "money", expr: { inForce: { sheet: "rates", value: "rate" } } },
      ],
    },
    {
      id: "prices",
      name: "Prices",
      kind: "dated",
      dated: { key: "product", from: "from", until: "until" },
      titleColumn: "product",
      row: { one: "price", many: "prices" },
      columns: [
        { id: "product", name: "Product", type: "link", link: { sheet: "products" }, required: true },
        { id: "from", name: "From", type: "date", required: true },
        { id: "price", name: "Price", type: "money", required: true },
        { id: "until", name: "Until", type: "date" },
      ],
    },
    {
      id: "rates",
      name: "Mileage rates",
      kind: "dated",
      dated: { from: "from", until: "until" },
      titleColumn: "from",
      row: { one: "rate", many: "rates" },
      columns: [
        { id: "from", name: "From", type: "date", required: true },
        { id: "rate", name: "Rate", type: "money", required: true },
        { id: "until", name: "Until", type: "date" },
      ],
    },
  ],
  roles: [{ id: "office", name: "Office", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete"], scope: "all" }],
  rules: [],
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: ADA, name: "Ada", email: "ada@spend.example", admin: true },
    { id: MAYA, name: "Maya", email: "maya@spend.example" },
  ]);
  await installApp(sql, COMPANY, { key: "spend", id: "spend", file: spendFile });
  await installApp(sql, COMPANY, { key: "prices", id: "prices", file: pricesFile });
});

const read = <T,>(person: string, fn: Parameters<typeof asPerson<T>>[4]) => asPerson<T>(sql, COMPANY, person, new Date("2026-10-27T15:00:00Z"), fn);
const refused = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e instanceof KernelError ? e.message : Promise.reject(e)));
const add = async (app: string, sheet: string, values: Record<string, unknown>, who = ADA) => (await write(sql, as(who), [{ kind: "add", app, sheet, values }])).rows[0]!;
const change = (app: string, sheet: string, row: string, values: Record<string, unknown>) => write(sql, as(ADA), [{ kind: "change", app, sheet, row, values }]);
const remove = (app: string, sheet: string, row: string) => write(sql, as(ADA), [{ kind: "delete", app, sheet, row }]);
const file = (app: string) => (app === "spend" ? spendFile : pricesFile);
// A row as read: stored values and those worked out with other rows, read in a transaction like any kernel read.
const row = async (app: string, sheet: string, id: string) =>
  sql.begin(async (tx) => {
    const { loadSetup } = await import("./setup.ts");
    const setup = await loadSetup(tx, COMPANY, "2026-10-27");
    const a = setup.apps.find((x) => x.key === app)!;
    const sh = file(app).sheets.find((s) => s.id === sheet)!;
    const [r] = await tx.unsafe(`select * from ${S}.${app}__${sheet} where __id = $1`, [id]);
    return withOtherRows({ tx, setup, ctx: as(ADA), changes: [], roles: new Map(), deleting: new Set(), going: new Set(), ...notRunning() }, a, sh, id, fromColumns(sh, r!));
  });

describe("spending limits", () => {
  let older: string;
  let meals: string;
  let later: string;

  beforeAll(async () => {
    meals = await add("spend", "limits", { category: "meals", from: "2026-01-01", limit: 7500 });
    later = await add("spend", "limits", { category: "meals", from: "2026-11-01", limit: 9000 });
    older = await add("spend", "limits", { category: "meals", from: "2025-01-01", limit: 6000 });
  });

  it("keeps each row's Until: the day before the next one for the same key starts", async () => {
    expect((await row("spend", "limits", older)).until).toBe("2025-12-31");
    expect((await row("spend", "limits", meals)).until).toBe("2026-10-31");
    expect((await row("spend", "limits", later)).until).toBeUndefined();
  });

  it("refuses a second row for the same key from the same day", async () => {
    expect(await refused(add("spend", "limits", { category: "meals", from: "2026-11-01", limit: 9500 }))).toBe("Meals already has a limit from Nov 1, 2026.");
    expect(await refused(add("spend", "limits", { category: "travel", from: "2026-11-01", limit: 50000 }).then((id) => remove("spend", "limits", id)))).toBe("saved");
  });

  it("says which row is in force today, which is still to come and which is over", async () => {
    const list = await read(ADA, (call) => listRows(call, "spend", "limits"));
    const state = (id: string) => list.find((r) => r.id === id)?.dated;
    expect([state(older), state(meals), state(later)]).toEqual(["past", "now", "later"]);
  });

  // A bulk change is one write of a change to each picked row (the table's Change on picked rows).
  it("keeps a row in force as it is: change, bulk change, delete and the delete preview are refused", async () => {
    const reason = "Limits already in force can't be changed. Add a new one from the date it changes.";
    expect(await refused(change("spend", "limits", meals, { limit: 8000 }))).toBe(reason);
    expect(await refused(change("spend", "limits", older, { limit: 1 }))).toBe(reason);
    expect(
      await refused(
        write(sql, as(ADA), [
          { kind: "change", app: "spend", sheet: "limits", row: later, values: { limit: 1 } },
          { kind: "change", app: "spend", sheet: "limits", row: meals, values: { limit: 1 } },
        ]),
      ),
    ).toBe(reason);
    expect(await refused(remove("spend", "limits", meals))).toBe(reason);
    expect(await refused(deletePreview(sql, as(ADA), [meals]))).toBe(reason);
    expect((await row("spend", "limits", meals)).limit).toBe(7500);
    expect((await row("spend", "limits", later)).limit).toBe(9000);
  });

  it("lets a row still to come be changed, but not to start today or before", async () => {
    await change("spend", "limits", later, { limit: 9500 });
    expect((await row("spend", "limits", later)).limit).toBe(9500);
    expect(await refused(change("spend", "limits", later, { from: "2026-10-27" }))).toBe("A limit can be changed only to start after today.");
    await change("spend", "limits", later, { from: "2026-12-01" });
    expect((await row("spend", "limits", meals)).until).toBe("2026-11-30");
    await change("spend", "limits", later, { from: "2026-11-01", limit: 9000 });
    expect((await row("spend", "limits", meals)).until).toBe("2026-10-31");
  });

  it("lets a row still to come be deleted, and the one before it lasts again", async () => {
    const extra = await add("spend", "limits", { category: "meals", from: "2027-01-01", limit: 10000 });
    expect((await row("spend", "limits", later)).until).toBe("2026-12-31");
    await remove("spend", "limits", extra);
    expect((await row("spend", "limits", later)).until).toBeUndefined();
  });

  it("reads the limit in force on each expense's date", async () => {
    const oct = await add("spend", "expenses", { what: "Lunch, Oct 1", date: "2026-10-01", amount: 5000, category: "meals" });
    const nov = await add("spend", "expenses", { what: "Lunch, Nov 3", date: "2026-11-03", amount: 5000, category: "meals" });
    const old = await add("spend", "expenses", { what: "Lunch, 2025", date: "2025-06-01", amount: 5000, category: "meals" });
    const travel = await add("spend", "expenses", { what: "Taxi", date: "2026-10-01", amount: 5000, category: "travel" });
    expect((await row("spend", "expenses", oct)).limit_then).toBe(7500);
    expect((await row("spend", "expenses", nov)).limit_then).toBe(9000);
    expect((await row("spend", "expenses", old)).limit_then).toBe(6000);
    expect((await row("spend", "expenses", travel)).limit_then).toBeUndefined();
  });

  it("refuses an $85 meal on Oct 20 by the check, and lets it through on Nov 3", async () => {
    expect(await refused(add("spend", "expenses", { what: "Client dinner", date: "2026-10-20", amount: 8500, category: "meals" }, MAYA))).toBe(
      "Within the limit: it needs the Limit in Spending limits for the same Category, in force on Date is empty or Amount at most the Limit in Spending limits for the same Category, in force on Date.",
    );
    expect(await refused(add("spend", "expenses", { what: "Client dinner", date: "2026-11-03", amount: 8500, category: "meals" }, MAYA))).toBe("saved");
  });

  it("lets everyone see the limits but only Finance add one", async () => {
    expect(await refused(add("spend", "limits", { category: "travel", from: "2027-01-01", limit: 1 }, MAYA))).toBe("You can't do that here.");
  });
});

describe("prices kept for products, and one series", () => {
  let laptop: string;
  it("reads today's price on each product and today's rate with no key", async () => {
    laptop = await add("prices", "products", { name: "Laptop" });
    await change("prices", "products", laptop, { self: laptop });
    await add("prices", "prices", { product: laptop, from: "2026-01-01", price: 120000 });
    await add("prices", "prices", { product: laptop, from: "2026-12-01", price: 110000 });
    await add("prices", "rates", { from: "2026-01-01", rate: 67 });
    await add("prices", "rates", { from: "2026-07-01", rate: 70 });
    expect(await refused(add("prices", "rates", { from: "2026-07-01", rate: 71 }))).toBe("There is already a rate from Jul 1, 2026.");
    const r = await row("prices", "products", laptop);
    expect(r.now).toBe(120000);
    expect(r.rate).toBe(70);
  });

  it("refuses deleting a product whose prices are in force", async () => {
    expect(await refused(remove("prices", "products", laptop))).toBe("Laptop has prices already in force, so it can't be deleted.");
  });
});

// Bike 1's file builders, for the checks: the limits sheet changed, and the Spend file around it.
const limitsOf = (over: Partial<Sheet> = {}): Sheet => ({ ...structuredClone(limits), ...over });
const spendWith = (sheet: Sheet = limitsOf(), extra: Partial<CapabilityFile> = {}): CapabilityFile => ({ ...structuredClone(spendFile), sheets: [structuredClone(spendFile.sheets[0]!), sheet], ...extra });
const errors = (f: CapabilityFile) => {
  const r = validateFile(f);
  return r.ok ? [] : r.errors;
};

describe("the file", () => {
  it("accepts a dated sheet kept by a choice, by a link, and as one series", () => {
    expect(errors(spendWith())).toEqual([]);
    expect(errors(pricesFile)).toEqual([]);
  });

  it("refuses a dated sheet without its columns, or with them of the wrong kind", () => {
    expect(errors(spendWith(limitsOf({ dated: undefined })))).toContain("Spending limits sheet: a dated sheet names the date each row starts, and what each row is for.");
    expect(errors(spendWith(limitsOf({ dated: { key: "category", from: "limit", until: "until" } }))).join(" ")).toContain("the day each row starts");
    expect(errors(spendWith(limitsOf({ dated: { key: "category", from: "from", until: "from" } }))).join(" ")).toContain("which the kernel keeps");
    expect(errors(spendWith(limitsOf({ dated: { key: "limit", from: "from", until: "until" } }))).join(" ")).toContain("what each row's value is for");
    expect(errors(spendWith({ ...limitsOf(), kind: "list" }))).toContain("Spending limits sheet: only a dated sheet keeps values by the date each starts.");
  });

  it("refuses steps on a dated sheet", () => {
    const stepped = limitsOf();
    stepped.columns.push({ id: "status", name: "Status", type: "step" });
    stepped.steps = [{ id: "a", name: "A", start: true }, { id: "b", name: "B", end: "final" }];
    expect(errors(spendWith(stepped))).toContain("Spending limits sheet: a dated sheet keeps values by date, so it has no steps.");
  });

  it("reads a value in force only from a dated sheet, matched by the same kind of key", () => {
    const notDated = spendWith();
    notDated.sheets[0]!.columns[5] = { id: "limit_then", name: "Limit then", type: "computed", result: "money", expr: { inForce: { sheet: "expenses", value: "amount" } } };
    expect(errors(notDated).join(" ")).toContain("There is no dated sheet “expenses”");
    const wrongKey = spendWith();
    wrongKey.sheets[0]!.columns[5] = { id: "limit_then", name: "Limit then", type: "computed", result: "money", expr: { inForce: { sheet: "limits", is: "what", on: "date", value: "limit" } } };
    expect(errors(wrongKey).join(" ")).toContain("Spending limits can't be matched to Expenses by “what”");
    const otherChoices = spendWith();
    otherChoices.sheets[0]!.columns[4] = { id: "category", name: "Category", type: "choice", options: [{ id: "cloud", name: "Cloud" }] };
    expect(errors(otherChoices).join(" ")).toContain("can't be matched");
    const notADate = spendWith();
    notADate.sheets[0]!.columns[5] = { id: "limit_then", name: "Limit then", type: "computed", result: "money", expr: { inForce: { sheet: "limits", is: "category", on: "what", value: "limit" } } };
    expect(errors(notADate).join(" ")).toContain("“what” isn't a date on Expenses");
  });

  it("refuses a rule that fills Until", () => {
    const file = spendWith(limitsOf(), {
      rules: [
        {
          id: "r",
          text: "Set until",
          reading: { when: "w", then: "t" },
          trigger: { kind: "row_created", sheet: "expenses" },
          actions: [{ kind: "update_row_in", target: { sheet: "limits" }, via: "limit_row", map: { until: "2026-12-31" } }],
          enabled: true,
        },
      ],
    });
    expect(errors(file).join(" ")).toContain("fills Until, which Bike keeps itself in Spending limits.");
  });
});

describe("a rule's change", () => {
  it("is refused on a row in force, like a person's", async () => {
    const f = spendWith(limitsOf(), {
      rules: [
        {
          id: "r",
          text: "Raise the limit",
          reading: { when: "an expense names a limit", then: "its limit is raised" },
          trigger: { kind: "row_created", sheet: "expenses" },
          actions: [{ kind: "update_row_in", target: { sheet: "limits" }, via: "limit_row", map: { limit: 1 } }],
          enabled: true,
        },
      ],
    });
    await installApp(sql, COMPANY, { key: "spend_rule", id: "spend_rule", file: f });
    const inForce = await add("spend_rule", "limits", { category: "meals", from: "2026-01-01", limit: 7500 });
    // All or nothing: the expense that ran the rule isn't added either.
    expect(await refused(add("spend_rule", "expenses", { what: "Lunch", date: "2026-10-01", amount: 100, category: "meals", limit_row: inForce }))).toBe(
      "Limits already in force can't be changed. Add a new one from the date it changes.",
    );
    const [kept] = await sql.unsafe(`select "limit" from ${S}.spend_rule__limits where __id = $1`, [inForce]);
    expect(Number(kept!.limit)).toBe(7500);
    expect((await sql.unsafe(`select 1 from ${S}.spend_rule__expenses`)).length).toBe(0);
  });
});

describe("how a dated sheet reads", () => {
  const sheetText = (file: CapabilityFile, heading: string) =>
    renderCapabilityText(file, { capId: "x", files: new Map([["x", file]]), personName: () => undefined, viewerId: null }).find((t) => t.heading === heading)!.lines;

  it("says how its rows are kept by date, what Until is, and the check that reads it", () => {
    expect(sheetText(spendWith(), "Spending limits sheet")).toEqual([
      "Category (Meals or Travel, required), From (date, required), Limit (money, required), Until (the day before the next limit for the same category).",
      "Spending limits are kept by date: each category's limit starts on its From date and lasts until the next one. A limit already in force can't be changed or deleted; add a new one from the date it changes.",
    ]);
    expect(sheetText(spendWith(), "Expenses sheet")).toContain(
      "An expense is added only when the Limit in Spending limits for the same Category, in force on Date is empty or Amount at most the Limit in Spending limits for the same Category, in force on Date (Within the limit).",
    );
    expect(sheetText(pricesFile, "Mileage rates sheet")[1]).toBe(
      "Mileage rates are kept by date: each rate starts on its From date and lasts until the next one. A rate already in force can't be changed or deleted; add a new one from the date it changes.",
    );
  });

  it("adds nothing up under the table", () => {
    expect(summedColumns(limitsOf())).toEqual([]);
  });

  // Bike 1's "tells how-to steps that a change is a new one from the date it changes" also checks a tutorial against
  // this; tutorials aren't carried over yet.
  it("tells what a person reads about it that its rows are kept by date", async () => {
    const ada = await read(ADA, (call) => accessSummary(call, "spend"));
    expect(ada.sheets.find((x) => x.name === "Spending limits")).toMatchObject({ dated: true, edit: true });
    expect(ada.sheets.find((x) => x.name === "Expenses")).not.toHaveProperty("dated");
  });

  it("lists each key's rows together, the newest first", async () => {
    const rows = await read(ADA, (call) => listRows(call, "spend", "limits"));
    expect(rows.map((r) => [r.data.category, r.data.from])).toEqual([
      ["meals", "2026-11-01"],
      ["meals", "2026-01-01"],
      ["meals", "2025-01-01"],
    ]);
  });
});
