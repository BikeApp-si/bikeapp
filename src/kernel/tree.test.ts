import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile, Sheet } from "../appfile/file.ts";
import { LIMITS } from "../appfile/validate.ts";
import { connect } from "../db.ts";
import { PEOPLE } from "../../test/fixtures.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, KernelError, setupCompany } from "./company.ts";
import { write, type Ctx } from "./write.ts";

// Ported from Bike 1's server/kernel/tree.test.ts (M28): cost centres sit under each other; a cost centre's Total
// spent is its own expenses plus the totals of the ones under it, at any depth, in the same write. The kernel refuses
// a loop, too many levels, and deleting a cost centre with others under it.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const COMPANY = "t-tree";
const S = schemaFor(COMPANY);
const ADA = PEOPLE.wade;
const as: Ctx = { company: COMPANY, person: ADA, way: "screen", today: "2026-12-06" };

const centres: Sheet = {
  id: "centres",
  name: "Cost centres",
  kind: "tree",
  tree: { parent: "under" },
  titleColumn: "name",
  row: { one: "cost centre", many: "cost centres" },
  columns: [
    { id: "name", name: "Cost centre", type: "text", required: true },
    { id: "under", name: "Under", type: "link", link: { sheet: "centres" } },
    { id: "owner", name: "Owner", type: "person" },
    { id: "spent", name: "Spent", type: "computed", result: "money", expr: { sumOf: { sheet: "expenses", column: "amount", by: "centre" } } },
    { id: "total", name: "Total spent", type: "computed", result: "money", expr: { op: "add", args: [{ col: "spent" }, { sumOf: { sheet: "centres", column: "total", by: "under" } }] } },
  ],
};
const spend: CapabilityFile = {
  name: "Spend",
  icon: "wallet",
  sheets: [
    centres,
    {
      id: "expenses",
      name: "Expenses",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "What for", type: "text", required: true },
        { id: "amount", name: "Amount", type: "money", required: true },
        { id: "centre", name: "Cost centre", type: "link", link: { sheet: "centres" } },
      ],
    },
  ],
  roles: [{ id: "finance", name: "Finance", members: { kind: "people", people: [ADA] }, can: ["see", "add", "edit", "delete"], scope: "all" }],
  rules: [],
  later: [],
};

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, COMPANY, [{ id: ADA, name: "Ada", email: "ada@spend.example", admin: true }]);
  await installApp(sql, COMPANY, { key: "spend", id: "spend", file: spend });
});

const centre = async (name: string, under?: string) =>
  (await write(sql, as, [{ kind: "add", app: "spend", sheet: "centres", values: { name, ...(under ? { under } : {}) } }])).rows[0]!;
const expense = async (what: string, amount: number, centre: string) =>
  (await write(sql, as, [{ kind: "add", app: "spend", sheet: "expenses", values: { what, amount, centre } }])).rows[0]!;
const change = (row: string, values: Record<string, unknown>) => write(sql, as, [{ kind: "change", app: "spend", sheet: "centres", row, values }]);
const remove = (...rows: string[]) => write(sql, as, rows.map((row) => ({ kind: "delete" as const, app: "spend", sheet: "centres", row })));
const totals = async (...ids: string[]) => {
  const got = await sql.unsafe<{ __id: string; total: string | null }[]>(`select __id, total from ${S}.spend__centres where __id = any($1)`, [ids]);
  return ids.map((id) => Number(got.find((r) => r.__id === id)?.total ?? 0));
};
const refused = (p: Promise<unknown>) => p.then(() => "saved", (e: unknown) => (e instanceof KernelError ? e.message : Promise.reject(e)));

describe("a cost centre's totals", () => {
  it("include every cost centre under it, at any depth, in the same save", async () => {
    const company = await centre("Company");
    const eng = await centre("Engineering", company);
    const platform = await centre("Platform", eng);
    const cloud = await centre("Cloud", platform);
    const hosting = await centre("Hosting", cloud);
    await expense("Conference", 450_00, eng);
    await expense("AWS", 1_240_00, hosting);
    expect(await totals(company, eng, platform, cloud, hosting)).toEqual([1_690_00, 1_690_00, 1_240_00, 1_240_00, 1_240_00]);
  });

  it("move with a branch: both the old chain and the new one are worked out again", async () => {
    const top = await centre("Top");
    const a = await centre("A", top);
    const b = await centre("B", top);
    const a1 = await centre("A1", a);
    const a2 = await centre("A2", a1);
    await expense("Laptop", 2_000_00, a2);
    expect(await totals(top, a, b, a1)).toEqual([2_000_00, 2_000_00, 0, 2_000_00]);
    await change(a1, { under: b });
    expect(await totals(top, a, b, a1, a2)).toEqual([2_000_00, 0, 2_000_00, 2_000_00, 2_000_00]);
    const e = await expense("Mouse", 50_00, a2);
    expect(await totals(top, b)).toEqual([2_050_00, 2_050_00]);
    await write(sql, as, [{ kind: "delete", app: "spend", sheet: "expenses", row: e }]);
    expect(await totals(top, b)).toEqual([2_000_00, 2_000_00]);
  });

  it("are the same when the same writes run again", async () => {
    const run = async (name: string) => {
      const root = await centre(name);
      let at = root;
      for (const [i, n] of [300, 700, 1_100].entries()) {
        at = await centre(`${name} ${i}`, at);
        await expense(`${name} spend ${i}`, n, at);
      }
      return totals(root);
    };
    expect(await run("One")).toEqual([2_100]);
    expect(await run("Two")).toEqual([2_100]);
  });
});

describe("the kernel keeps it a tree", () => {
  it("refuses a cost centre under itself or under one below it", async () => {
    const eng = await centre("Engineering two");
    const platform = await centre("Platform two", eng);
    const web = await centre("Web two", platform);
    expect(await refused(change(eng, { under: eng }))).toBe("A cost centre can't sit under itself.");
    expect(await refused(change(eng, { under: platform }))).toBe("Platform two sits under Engineering two, so Engineering two can't go under it.");
    expect(await refused(change(eng, { under: web }))).toBe("Web two sits under Engineering two, so Engineering two can't go under it.");
    const [row] = await sql.unsafe(`select under from ${S}.spend__centres where __id = $1`, [eng]);
    expect(row!.under).toBeNull();
  });

  it(`refuses a level below the ${LIMITS.treeDepth}th, for a new row and for a branch moved down`, async () => {
    let at = await centre("Deep 1");
    const chain = [at];
    for (let i = 2; i <= LIMITS.treeDepth; i++) chain.push((at = await centre(`Deep ${i}`, at)));
    expect(await refused(centre("Deep 9", at))).toBe(`Cost centres go at most ${LIMITS.treeDepth} levels deep.`);
    const branch = await centre("Branch");
    await centre("Branch child", branch);
    expect(await refused(change(branch, { under: chain[6]! }))).toMatch(/at most 8 levels/);
    expect(await refused(change(branch, { under: chain[5]! }))).toBe("saved");
  });

  it("refuses deleting a cost centre with others under it, and allows it once they go too", async () => {
    const ops = await centre("Operations");
    const office = await centre("Office", ops);
    await centre("Facilities", ops);
    expect(await refused(remove(ops))).toBe("2 cost centres sit under Operations. Move them first.");
    expect(await refused(remove(ops, office))).toBe("1 cost centre sits under Operations. Move it first.");
    expect(await refused(remove(office))).toBe("saved");
    const left = await sql.unsafe(`select name from ${S}.spend__centres where name in ('Operations', 'Office', 'Facilities') order by name`);
    expect(left.map((r) => r.name)).toEqual(["Facilities", "Operations"]);
  });
});
