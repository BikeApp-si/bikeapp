import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractsFile, PEOPLE } from "../../test/fixtures.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { installApp, setupCompany } from "./company.ts";
import { eventsOf } from "./events.ts";
import { addNote, NOTE_MAX, notesOf } from "./notes.ts";
import { asPerson } from "./reads.ts";
import { write, type Ctx } from "./write.ts";

// Notes on a row (Bike 1's M22, F12): by anyone who may see the row, fixed once posted, in the Audit log.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-notes";
const WADE = PEOPLE.wade;
const RITA = "00000000-0000-4000-8000-0000000000c2";
const MAYA = "00000000-0000-4000-8000-0000000000c3";
const AT = new Date(Date.UTC(2026, 9, 27, 15));
const as = (person: string): Ctx => ({ company: COMPANY, person, way: "screen", today: "2026-10-27", now: AT });
let northwind = "";

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${schemaFor(COMPANY)} cascade`);
  await setupCompany(sql, COMPANY, [
    { id: WADE, name: "Wade Admin", email: "wade@n.example", admin: true },
    { id: RITA, name: "Rita Gomez", email: "rita@n.example" },
    { id: MAYA, name: "Maya Chen", email: "maya@n.example" },
  ]);
  await installApp(sql, COMPANY, { key: "contracts", id: "contracts", file: contractsFile([WADE]) });
  northwind = (await write(sql, as(WADE), [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Northwind", value: 3_840_000, owner: RITA } }])).rows[0]!;
});

const note = (person: string, text: string) => asPerson(sql, COMPANY, person, AT, (call) => addNote({ ...call, ctx: { ...call.ctx, now: AT } }, northwind, text));

describe("notes", () => {
  it("anyone who may see the row adds one, and it's in the Audit log", async () => {
    const { id } = await note(RITA, "  Called Dana, they want the same price.  ");
    const [entry] = await eventsOf(sql, COMPANY, { event: ["row.noted"] });
    expect(entry).toMatchObject({ event: "row.noted", who: RITA, app: "contracts", details: { sheet: "Contracts", row: "Northwind", note: id } });
    expect(await asPerson(sql, COMPANY, RITA, AT, (call) => notesOf(call, northwind))).toEqual([{ id, at: AT, author: "Rita Gomez", text: "Called Dana, they want the same price." }]);
  });

  it("is refused for someone who can't see the row, and when empty or too long", async () => {
    await expect(note(MAYA, "Hello")).rejects.toThrow(/can't see it|doesn't exist/);
    await expect(note(RITA, "   ")).rejects.toThrow(/Write the note first/);
    await expect(note(RITA, "x".repeat(NOTE_MAX + 1))).rejects.toThrow(/under 2,000/);
  });

  it("keeps notes as posted", async () => {
    await expect(sql.unsafe(`update ${schemaFor(COMPANY)}.notes set text = 'changed'`)).rejects.toThrow();
    await expect(sql.unsafe(`delete from ${schemaFor(COMPANY)}.notes`)).rejects.toThrow();
  });
});
