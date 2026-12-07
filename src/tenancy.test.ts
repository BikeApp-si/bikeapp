import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "./db.ts";
import { companyAt, ensureDirectory } from "./kernel/directory.ts";
import { setupCompany } from "./kernel/company.ts";
import { schemaFor } from "./tables/apply.ts";
import { building, guard, inCompany, SYSTEM, withOwner } from "./tenancy.ts";
import { asApp } from "../test/app-role.ts";

// The service's connection names the company of the work in hand on every query (F19), and the owner alone builds
// tables. Connected as the app's own role, work outside any company sees no company's rows.

const owner = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const app = withOwner(guard(asApp(owner).sql), owner);
afterAll(async () => {
  await asApp(owner).sql.end();
  await owner.end();
});
const A = "t-tenancy-a";
const B = "t-tenancy-b";
const ADA = "00000000-0000-4000-8000-0000000019c1";

beforeAll(async () => {
  for (const c of [A, B]) await owner.unsafe(`drop schema if exists "${schemaFor(c)}" cascade`);
  await setupCompany(owner, A, [{ id: ADA, name: "Ada Admin", email: "ada@tenancy.example", admin: true }]);
  await setupCompany(owner, B, []);
  await ensureDirectory(owner);
});

const people = (company: string) => app.unsafe<{ n: number }[]>(`select count(*)::int as n from "${schemaFor(company)}".people`).then((r) => r[0]!.n);

describe("the guarded connection", () => {
  it("names the company of the work in hand, in and out of a transaction", async () => {
    expect(await inCompany(A, SYSTEM, () => people(A))).toBe(1);
    expect(await inCompany(A, SYSTEM, () => app.begin((tx) => tx.unsafe(`select count(*)::int as n from "${schemaFor(A)}".people`)).then((r) => r[0]!.n))).toBe(1);
  });

  it("outside any company, or for another, sees nothing", async () => {
    expect(await people(A)).toBe(0);
    expect(await inCompany(B, SYSTEM, () => people(A))).toBe(0);
    expect(await inCompany(null, SYSTEM, () => people(A))).toBe(0);
  });

  it("builds tables only through the owner", async () => {
    expect(building(app)).toBe(owner);
    await expect(inCompany(A, SYSTEM, () => app.unsafe(`create table "${schemaFor(A)}".mole (x int)`))).rejects.toThrow(/permission denied/);
  });
});

describe("the directory", () => {
  it("the address lookup returns the lookup fields only", async () => {
    const rows = await app.unsafe(`select * from bike.company_at($1)`, [A]);
    expect(Object.keys(rows[0]!).sort()).toEqual(["name", "short_name", "time_zone", "trial"]);
    expect((await companyAt(app, A))?.timeZone).toBe("UTC");
    expect(await companyAt(app, "t-tenancy-none")).toBeNull();
  });

  it("keeps sign-ups to the root address, and the list of companies as it is", async () => {
    expect(await app.unsafe(`select 1 from bike.signups`)).toBeDefined();
    const inside = await inCompany(A, SYSTEM, () => app.unsafe<{ n: number }[]>(`select count(*)::int as n from bike.signups`));
    expect(inside[0]!.n).toBe(0);
    await expect(app.unsafe(`delete from bike.companies`)).rejects.toThrow(/permission denied/);
    await expect(app.unsafe(`update bike.companies set address = address`)).rejects.toThrow(/permission denied/);
  });
});
