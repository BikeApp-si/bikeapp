import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { contractsFile, PEOPLE } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { rowHistory } from "./history.ts";
import { addNote } from "./notes.ts";
import { asPerson } from "./reads.ts";
import { readCall } from "./waiting.ts";
import { write, type Ctx } from "./write.ts";

// A row's own History (Bike 1's M22, F10): its changes, newest first, only for people who may see the row; a rule's
// sentence for admins, only its changes of this row for others; its notes among them (F12).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-history";
const WADE = PEOPLE.wade;
const RITA = "00000000-0000-4000-8000-0000000000b2";
const MAYA = "00000000-0000-4000-8000-0000000000b3";
const as = (person: string, min: number): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-10-27", now: new Date(Date.UTC(2026, 9, 27, 15, min)) });
let northwind = "";

function withRule(): CapabilityFile {
  const f = contractsFile([WADE]);
  f.rules = [
    {
      id: "signed_active",
      text: "When a contract is signed, move it on to Active.",
      reading: { when: "a contract is signed", then: "move it on to Active" },
      trigger: { kind: "enters_step", sheet: "contracts", step: "signed" },
      actions: [{ kind: "move_to_step", step: "active" }],
      enabled: true,
    },
  ];
  return f;
}

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: WADE, name: "Wade Admin", email: "wade@h.example", admin: true },
    { id: RITA, name: "Rita Gomez", email: "rita@h.example" },
    { id: MAYA, name: "Maya Chen", email: "maya@h.example" },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: withRule() });
  northwind = (await write(sql, as(WADE, 1), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_600_000, owner: RITA } }])).rows[0]!;
  await write(sql, as(WADE, 2), [{ kind: "change", app: "contracts", sheet: "contracts", row: northwind, values: { value: 3_840_000 } }]);
  await write(sql, as(RITA, 3), [{ kind: "move", app: "contracts", sheet: "contracts", row: northwind, step: "signed" }]);
  await sql.begin(async (tx) => addNote({ ...(await readCall(tx, COMPANY, RITA, "2026-10-27")), ctx: { ...as(RITA, 3), now: new Date(Date.UTC(2026, 9, 27, 15, 3, 30)) } }, northwind, "Called Dana, they want the same price."));
});

const historyOf = (person: string, row: string) => asPerson(sql, COMPANY, person, new Date(Date.UTC(2026, 9, 27, 16)), (call) => rowHistory(call, row, { timeZone: "UTC" }));

describe("a row's History", () => {
  it("for an admin: the note, the rule, the move, the change and the creation, newest first", async () => {
    const h = await historyOf(WADE, northwind);
    expect(h.map((i) => [i.who, i.text])).toEqual([
      ["Rita Gomez", "Called Dana, they want the same price."],
      ["A rule", "“When a contract is signed, move it on to Active.”: moved Signed → Active"],
      ["Rita Gomez", "Moved from Draft to Signed"],
      ["Wade Admin", "Value a year $36,000 → $38,400"],
      ["Wade Admin", "Created"],
    ]);
    expect(h[0]!.when).toBe("Oct 27, 3:03 PM");
  });

  it("for the owner: the rule's move of this row, not its sentence", async () => {
    const h = await historyOf(RITA, northwind);
    expect(h[1]).toMatchObject({ who: "A rule", text: "Moved from Signed to Active" });
  });

  it("a bulk change is on each row it changed", async () => {
    const kova = (await write(sql, as(WADE, 4), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Kova", value: 1_080_000 } }])).rows[0]!;
    await write(sql, as(WADE, 5), [northwind, kova].map((row) => ({ kind: "change" as const, app: "contracts", sheet: "contracts", row, values: { notice: 60 } })));
    for (const id of [northwind, kova]) expect((await historyOf(WADE, id)).map((i) => i.text)).toContain("Notice changed, with others");
  });

  it("is refused for someone who can't see the row", async () => {
    await expect(historyOf(MAYA, northwind)).rejects.toThrow(/can't see it|doesn't exist/);
  });
});
