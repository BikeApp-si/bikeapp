import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fernwoodFiles, fernwoodNames, fernwoodPerson } from "../../test/fernwood.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { installApp, setupCompany, type Person } from "./company.ts";
import { fieldsFrom, formReading } from "./read-into-fields.ts";

// 7c's drop box, the kernel's side, on Fernwood's Customer contracts (Bike 1's server/kernel/read-into-fields.test.ts):
// who may use it, what prompt 5's form mode may fill, and how its answer becomes the form's values (as an import reads
// a row's cells). Freewheel keeps no uploaded files yet: the document's text is given directly, so there is no file
// to open and nothing to refuse about one.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const COMPANY = "t-read-fields";
const WADE = fernwoodPerson("Wade Wilson");
const MAYA = fernwoodPerson("Maya Chen");
const KRISHNA = fernwoodPerson("Krishna");
const [CONTRACTS, contractsFile] = [...fernwoodFiles()].find(([, f]) => f.name === "Customer contracts")!;
const as = (person: string) => ({ company: COMPANY, person, now: new Date("2026-10-27T15:00:00Z") });

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${q(schemaFor(COMPANY))} cascade`);
  const people: Person[] = [...fernwoodNames()].map(([id, name]) => ({ id, name, email: `${name.split(" ")[0]!.toLowerCase()}@fernwood.example`, admin: name === "Wade Wilson" }));
  await setupCompany(sql, COMPANY, people, { timeZone: "America/Chicago" });
  await installApp(sql, COMPANY, { key: "contracts", id: CONTRACTS, file: contractsFile }, WADE);
}, 60_000);

describe("reading a dropped document into a new row's form", () => {
  it("offers the plain fields to fill, for someone who may add rows", async () => {
    const r = await formReading(sql, as(WADE), CONTRACTS, "contracts");
    expect(r.fileColumn).toBe("signed_contract");
    expect(r.columns.map((c) => c.name)).toEqual(expect.arrayContaining(["Customer", "Value a year", "Start", "Owner"]));
    expect(r.columns.some((c) => c.type === "file" || c.type === "step")).toBe(false);
  });

  // The second half (a file they can't open) needs uploads, which Freewheel doesn't keep yet: the text is given
  // directly. A sheet with no file column takes no document.
  it("refuses someone who can't add contracts, and a file they can't open", async () => {
    await expect(formReading(sql, as(MAYA), CONTRACTS, "contracts")).rejects.toThrow("can't add rows here");
    await expect(formReading(sql, as(WADE), CONTRACTS, "renewals")).rejects.toThrow("This form takes no document.");
  });

  it("reads each value as an import reads a cell; one it can't read stays empty and is named", async () => {
    const r = await formReading(sql, as(WADE), CONTRACTS, "contracts");
    const out = fieldsFrom(
      r.sheet,
      [
        { column: "Customer", value: "Juniper Health" },
        { column: "Value a year", value: "42000" },
        { column: "Start", value: "2026-11-01" },
        { column: "Owner", value: "Krishna" },
        { column: "Notice", value: "sixty" },
        { column: "Status", value: "Active" },
        { column: "Payroll", value: "x" },
      ],
      r.keys,
    );
    expect(out.values).toEqual({ customer: "Juniper Health", value: 4_200_000, start: "2026-11-01", owner: KRISHNA });
    expect(out.unread).toEqual(["Notice"]);
  });
});
