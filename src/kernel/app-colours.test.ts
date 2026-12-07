import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { appColours } from "./app-colours.ts";
import { installApp, setupCompany } from "./company.ts";
import { deleteApp } from "./delete-app.ts";

// Bike 1's server/kernel/capability-colours.test.ts: each app keeps the colour it got when it was added, the next in
// the cycle after the one added before it; a rename or a new version never changes it, and each company counts its
// own; a deleted app keeps its place in the cycle, so the next one added comes after it.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

let n = 0;
async function company() {
  const co = `t-colours-${++n}`;
  await sql.unsafe(`drop schema if exists ${q(schemaFor(co))} cascade`);
  const ada = randomUUID();
  await setupCompany(sql, co, [{ id: ada, name: "Ada Admin", email: "ada@k.example", admin: true }]);
  const create = async (name: string, id = randomUUID()) => (await installApp(sql, co, { key: `k${id.slice(0, 8)}`, id, file: { ...contractsFile([ada]), name } }), id);
  return { co, ada, create };
}

describe("capability colours", () => {
  it("cycle through the set as capabilities are added", async () => {
    const k = await company();
    const ids: string[] = [];
    for (const name of ["A", "B", "C", "D", "E", "F", "G", "H"]) ids.push(await k.create(name));
    const colours = await appColours(sql, k.co);
    expect(ids.map((id) => colours.get(id))).toEqual(["violet", "sky", "green", "amber", "pink", "teal", "red", "violet"]);
  });

  it("survive a rename and a new version, and a removal shifts no one", async () => {
    const k = await company();
    const a = await k.create("Contracts");
    const b = await k.create("Renewals");
    await k.create("Customer contracts", a); // its version 2, renamed
    await deleteApp(sql, { company: k.co, person: k.ada, way: "screen", today: "2026-08-12" }, b, "Renewals");
    const c3 = await k.create("Leads");
    const colours = await appColours(sql, k.co);
    expect(colours.get(a)).toBe("violet");
    expect(colours.get(c3)).toBe("green"); // after Renewals' sky, though Renewals is gone
  });

  it("each workspace counts its own", async () => {
    const one = await company();
    const two = await company();
    await one.create("A");
    await one.create("B");
    const first = await two.create("C");
    expect((await appColours(sql, two.co)).get(first)).toBe("violet");
  });
});
