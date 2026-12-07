import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { eventsOf } from "../kernel/events.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { inBooks, setBooksRole, type Tx, type Who } from "./access.ts";
import { listAccounts, startBooks } from "./accounts.ts";
import { postNew } from "./journals.ts";
import { booksPeople, changeBookSettings, getBookSettings } from "./setup.ts";

// Accounts › Setup (Bike 1's server/kernel/books/setup.test.ts): the company's tax number, region, withholding number
// and number prefixes; who sees the books. India's pack names them GSTIN, state and TAN.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-books-setup";
const S = q(schemaFor(C));
const ID = {
  ada: "00000000-0000-4000-8000-000000000c01",
  priya: "00000000-0000-4000-8000-000000000c02",
  maya: "00000000-0000-4000-8000-000000000c03",
};
const NOW = new Date("2026-10-20T06:00:00Z");
const who = (n: keyof typeof ID): Who => ({ company: C, person: ID[n], now: NOW });
const as = <T,>(n: keyof typeof ID, fn: (tx: Tx, w: Who) => Promise<T>) => inBooks(sql, who(n), fn);

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists ${S} cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@setup.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@setup.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@setup.example" },
  ]);
  await sql.unsafe(`update ${S}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian'`);
  await as("ada", (tx, w) => startBooks(tx, w, "india"));
  await as("ada", (tx, w) => setBooksRole(tx, w, ID.priya, "accountant"));
});

describe("the company's details for its books", () => {
  it("takes a real GSTIN and its state from it; a wrong one is refused in plain words", async () => {
    await expect(as("ada", (tx, w) => changeBookSettings(tx, w, { taxNumber: "27AAPFU0939F1ZW" }))).rejects.toThrow(/doesn't match/);
    await as("ada", (tx, w) => changeBookSettings(tx, w, { taxNumber: "27aapfu0939f1zv" }));
    const s = await as("priya", (tx, w) => getBookSettings(tx, w));
    expect(s).toMatchObject({ pack: "india", taxNumber: "27AAPFU0939F1ZV", region: "27" });
    await expect(as("ada", (tx, w) => changeBookSettings(tx, w, { region: "29" }))).rejects.toThrow("The GSTIN is for Maharashtra; change the GSTIN to change the state.");
    await expect(as("ada", (tx, w) => changeBookSettings(tx, w, { withholdingNumber: "MUM12345" }))).rejects.toThrow(/four letters/);
    await as("ada", (tx, w) => changeBookSettings(tx, w, { withholdingNumber: "mumu12345a" }));
    expect((await as("ada", (tx, w) => getBookSettings(tx, w))).withholdingNumber).toBe("MUMU12345A");
    const entries = await eventsOf(sql, C, { event: ["books.settings_changed"] });
    expect(entries).toHaveLength(2);
  });

  it("numbers a new series with the company's prefix", async () => {
    await expect(as("ada", (tx, w) => changeBookSettings(tx, w, { prefix: { kind: "journal", value: "TOO-LONG" } }))).rejects.toThrow(/up to 6/);
    await as("ada", (tx, w) => changeBookSettings(tx, w, { prefix: { kind: "journal", value: "gj" } }));
    await expect(as("ada", (tx, w) => changeBookSettings(tx, w, { prefix: { kind: "invoice", value: "GJ" } }))).rejects.toThrow("GJ is already the prefix for journals; each kind needs its own.");
    const accounts = await as("ada", (tx, w) => listAccounts(tx, w));
    const [cash, bank] = [accounts.find((a) => a.role === "cash")!, accounts.find((a) => a.role === "bank")!];
    const posted = await as("priya", (tx, w) => postNew(tx, w, { date: "2026-05-04", lines: [{ accountId: cash.id, debit: 500_00 }, { accountId: bank.id, credit: 500_00 }] }));
    expect(posted.number).toBe("GJ/26-27/0001");
  });

  it("is changed by admins only, and read only by the books' people", async () => {
    await expect(as("priya", (tx, w) => changeBookSettings(tx, w, { withholdingNumber: "MUMU12345B" }))).rejects.toThrow("Only admins can do that.");
    await expect(as("maya", (tx, w) => getBookSettings(tx, w))).rejects.toThrow("You can't see the books.");
    await expect(as("priya", (tx, w) => booksPeople(tx, w))).rejects.toThrow("Only admins can do that.");
    const people = await as("ada", (tx, w) => booksPeople(tx, w));
    expect(people.find((p) => p.id === ID.priya)?.role).toBe("accountant");
    expect(people.find((p) => p.id === ID.ada)?.role).toBe("admin");
    expect(people.find((p) => p.id === ID.maya)?.role).toBeNull();
  });
});
