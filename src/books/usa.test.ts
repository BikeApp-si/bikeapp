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

// A company in the USA: sales tax by where the customer is, collected only where the company has to.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-usa";
const S = q(schemaFor(C));
const ADA = "00000000-0000-4000-8000-000000000e01";
const who: Who = { company: C, person: ADA, now: new Date("2026-10-20T15:00:00Z") };
const as = <T,>(fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, who, fn);

let nj: string;
let tx_: string;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [{ id: ADA, name: "Ada Admin", email: "ada@usa.example", admin: true }]);
  await sql.unsafe(`update ${S}.company set currency = 'USD', country = 'US'`);
  await as((tx, w) => startBooks(tx, w));
  await as((tx, w) => changeBookSettings(tx, w, { region: "CA" }));
  nj = (await as((tx, w) => saveParty(tx, w, "customer", { name: "Garden State Supply", region: "NJ" }))).id;
  tx_ = (await as((tx, w) => saveParty(tx, w, "customer", { name: "Lone Star Goods", region: "TX" }))).id;
});

const sale = (partyId: string, taxRate: number) => ({ kind: "invoice" as const, partyId, date: "2026-10-20", lines: [{ description: "Widgets", quantity: 1, price: 199_99, taxRate }] });

describe("the USA", () => {
  it("starts a company in the USA on the US pack", async () => {
    expect((await as((tx, w) => getBookSettings(tx, w))).pack).toBe("usa");
  });

  it("collects no sales tax in a state where the company doesn't, and the state's rate where it does", async () => {
    await expect(as((tx, w) => postNewDocument(tx, w, sale(tx_, 6250)))).rejects.toThrow("the company doesn't collect sales tax in Texas, so the rate is 0%.");
    await as((tx, w) => changeBookSettings(tx, w, { nexus: ["NJ", "TX"] }));
    expect((await as((tx, w) => getBookSettings(tx, w))).nexus).toEqual(["NJ", "TX"]);
    const { id } = await as((tx, w) => postNewDocument(tx, w, sale(nj, 6625)));
    const d = await as((tx, w) => getDocument(tx, w, id));
    expect(d.document.total).toBe(199_99 + 13_25);
    await expect(as((tx, w) => postNewDocument(tx, w, sale(nj, 7000)))).rejects.toThrow("6.625%");
  });

  it("refuses a state that isn't one", async () => {
    await expect(as((tx, w) => changeBookSettings(tx, w, { nexus: ["ZZ"] }))).rejects.toThrow("Pick a state.");
  });
});
