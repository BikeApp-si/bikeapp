import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, type Tx, type Who } from "./access.ts";
import { startBooks } from "./accounts.ts";
import { getDocument, postNewDocument } from "./documents.ts";
import { saveParty } from "./parties.ts";
import { changeBookSettings, getBookSettings } from "./setup.ts";

// A company in a country Bike has no pack for: the Everywhere pack, with the tax rates the company sets itself.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-everywhere";
const S = q(schemaFor(C));
const ADA = "00000000-0000-4000-8000-000000000f01";
const who: Who = { company: C, person: ADA, now: new Date("2026-10-20T10:00:00Z") };
const as = <T,>(fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, who, fn);
let customer: string;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@everywhere.example", admin: true }]);
  await sql.unsafe(`update ${S}.company set currency = 'EUR', country = 'DE'`);
  await as((tx, w) => startBooks(tx, w));
  customer = (await as((tx, w) => saveParty(tx, w, "customer", { name: "Becker GmbH" }))).id;
});

const sale = (taxRate: number) => ({ kind: "invoice" as const, partyId: customer, date: "2026-10-20", lines: [{ description: "Design", quantity: 1, price: 1000_00, taxRate }] });

describe("the Everywhere pack", () => {
  it("starts a company in a country without a pack on Everywhere, taxing only at the rates it sets", async () => {
    expect((await as((tx, w) => getBookSettings(tx, w))).pack).toBe("everywhere");
    await expect(as((tx, w) => postNewDocument(tx, w, sale(1900)))).rejects.toThrow("Tax is one of 0%");
    await as((tx, w) => changeBookSettings(tx, w, { ownRates: [1900, 700, 1900] }));
    expect((await as((tx, w) => getBookSettings(tx, w))).ownRates).toEqual([700, 1900]);
    const { id } = await as((tx, w) => postNewDocument(tx, w, sale(1900)));
    expect((await as((tx, w) => getDocument(tx, w, id))).document.total).toBe(1190_00);
  });

  it("refuses a rate above 100%", async () => {
    await expect(as((tx, w) => changeBookSettings(tx, w, { ownRates: [10001] }))).rejects.toThrow("from 0 to 100");
  });
});
