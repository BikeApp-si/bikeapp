import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { accessSummary } from "./access-summary.ts";
import { installApp, setupCompany } from "./company.ts";
import { checkTutorial, type Tutorial } from "./tutorial.ts";
import { readCall } from "./waiting.ts";
import { write } from "./write.ts";

// From Bike 1's server/kernel/tutorial.test.ts: an app's tutorial is checked against the reader's access. Writing it,
// keeping it and its card aren't built in Freewheel yet.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const C = "t-tutorial";
const ADA = "00000000-0000-4000-8000-0000000007a1";
const RITA = "00000000-0000-4000-8000-0000000007a2";
const TODAY = "2026-12-07";

const step = (title: string, kind: Tutorial["steps"][number]["does"]["kind"], sheet = "Contracts", s: string | null = null) => ({ title, text: `${title}.`, does: { kind, sheet, step: s } });
const page = (...steps: ReturnType<typeof step>[]): Tutorial => ({ purpose: "Where contracts are kept.", steps, waits: [], cannot: [] });

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(C)} cascade`);
  await setupCompany(sql, C, [
    { id: ADA, name: "Ada Admin", email: "ada@tutorial.example", admin: true },
    { id: RITA, name: "Rita Owner", email: "rita@tutorial.example", admin: false },
  ]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: contractsFile([ADA]) }, ADA);
  await write(sql, { company: C, person: ADA, way: "screen", today: TODAY }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: RITA } }]);
});

describe("checked against the reader's access", () => {
  it("refuses a step the reader can't take", async () => {
    const rita = await sql.begin(async (tx) => accessSummary(await readCall(tx, C, RITA, TODAY), "contracts"));
    expect(checkTutorial(rita, page(step("Add a contract", "add")))).toEqual(["Step 1 (“Add a contract”): this person can't add to Contracts."]);
    expect(checkTutorial(rita, page(step("Look at contacts", "read", "Contacts")))).toEqual(["Step 1 (“Look at contacts”): “Contacts” isn't a sheet this person sees."]);
    expect(checkTutorial(rita, page(step("Move it on", "move", "Contracts", "Signed")))).toEqual([]);
  });
});
