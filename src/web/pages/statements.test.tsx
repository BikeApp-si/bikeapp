import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, openRoutes } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { inBooks } from "../../books/access.ts";
import { listAccounts, startBooks } from "../../books/accounts.ts";
import { yearLabel, yearOf, yearSpan } from "../../books/dates.ts";
import { postNew } from "../../books/journals.ts";
import { connect } from "../../db.ts";
import { dayIn } from "../../lib/format.ts";
import { schemaFor } from "../../tables/apply.ts";
import { statementRoutes } from "../accounts/statements.tsx";
import { Browser, ROOT } from "../test-browser.ts";

// The Statements page through the service (F15): anyone who may see the books reads each statement and downloads its
// tables as CSV; anyone else gets not found; only an admin closes a finished year.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
// Until the Statements routes are among the open Bike's, they are added here.
const wired = openRoutes.some((r) => r.path === "/accounts/statements");
const app = createApp({ ...asApp(sql), rootHost: ROOT, ...(wired ? {} : { hosted: { routes: statementRoutes } }) });

let address = "";
const host = () => `${address}.${ROOT}`;
const ID = { rita: "00000000-0000-4000-8000-0000000001a3", omar: "00000000-0000-4000-8000-0000000001a4" };
let ada: Browser;
let rita: Browser;
let omar: Browser;
let today = "";
let last = 0; // last financial year, by the year it starts in

const redirectOf = (r: { res: Response }) => r.res.headers.get("hx-redirect");

beforeAll(async () => {
  await resetAuth(sql, "tstm");
  const co = await freshCompany(sql, "tstm", "ada@statements.dev");
  address = co.address;
  today = dayIn(new Date(), "America/Chicago");
  last = yearOf(today, 4) - 1;
  const s = `"${schemaFor(address)}"`;
  await sql.unsafe(`update ${s}.company set fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian', country = 'IN'`);
  await sql.unsafe(`insert into ${s}.people (id, name, email, books_role) values ($1, 'Rita Gomez', 'rita@statements.dev', 'viewer'), ($2, 'Omar Haddad', 'omar@statements.dev', null)`, [ID.rita, ID.omar]);
  const [me] = await sql.unsafe<{ id: string }[]>(`select id from ${s}.people where email = 'ada@statements.dev'`);
  const w = { company: address, person: me!.id };
  await inBooks(sql, w, (tx, w) => startBooks(tx, w, "india"));
  const acc = Object.fromEntries((await inBooks(sql, w, (tx, w) => listAccounts(tx, w))).map((a) => [a.role ?? a.code, a.id]));
  await inBooks(sql, w, (tx, w) => postNew(tx, w, { date: yearSpan(last, 4).from, memo: "Stationery", lines: [{ accountId: acc["5330"]!, debit: 1000_00 }, { accountId: acc.cash!, credit: 1000_00 }] }));
  await inBooks(sql, w, (tx, w) => postNew(tx, w, { date: today, memo: "Capital", lines: [{ accountId: acc.bank!, debit: 100000_00 }, { accountId: acc["3100"]!, credit: 100000_00 }] }));
  await inBooks(sql, w, (tx, w) => postNew(tx, w, { date: today, memo: "Sale", lines: [{ accountId: acc.receivable!, debit: 500_00 }, { accountId: acc.sales!, credit: 500_00 }] }));
  ada = new Browser(app, "10.45.0.1");
  rita = new Browser(app, "10.45.0.3");
  omar = new Browser(app, "10.45.0.4");
  await ada.signIn(address, "ada@statements.dev");
  await rita.signIn(address, "rita@statements.dev");
  await omar.signIn(address, "omar@statements.dev");
});

describe("who sees Statements", () => {
  it("shows someone without a books role not found, page and CSV alike", async () => {
    for (const path of ["/accounts/statements", "/accounts/statements/tax", `/accounts/statements/profit-and-loss/csv?from=${today}&to=${today}`]) expect((await omar.go(host(), path)).status, path).toBe(404);
  });

  it("shows not found for a statement that isn't there", async () => {
    expect((await rita.go(host(), "/accounts/statements/cash-flow")).status).toBe(404);
    expect((await rita.go(host(), "/accounts/statements/cash-flow/csv?from=2026-04-01&to=2026-04-30")).status).toBe(404);
  });
});

describe("a viewer reads the statements", () => {
  it("shows this year's profit and loss, with the country's statements to pick", async () => {
    const page = await rita.go(host(), "/accounts/statements");
    expect(page.status).toBe(200);
    for (const words of ["Statement of profit and loss", "Revenue from operations", "Profit for the period", "Balance sheet", "GST returns", "TDS", `value="${yearSpan(yearOf(today, 4), 4).from}"`]) expect(page.html).toContain(words);
    expect(page.html).not.toContain("Close the year");
  });

  it("shows the balance sheet on a day, and the tax returns for last month", async () => {
    const bs = await rita.go(host(), `/accounts/statements/balance-sheet?to=${today}`);
    expect(bs.html).toContain("Equity and liabilities");
    expect(bs.html).toContain("Profit not yet carried to reserves");
    expect(bs.html).toContain('aria-label="As of"');
    const tax = await rita.go(host(), "/accounts/statements/tax");
    expect(tax.html).toContain("GSTR-3B");
    expect(tax.html).toContain("GSTR-1 · HSN or SAC summary");
    expect(tax.html).toContain("Nothing in this span.");
  });

  it("downloads a table as CSV", async () => {
    const csv = await rita.go(host(), `/accounts/statements/profit-and-loss/csv?from=${today}&to=${today}&table=0`);
    expect(csv.status).toBe(200);
    expect(csv.res.headers.get("content-type")).toContain("text/csv");
    expect(csv.res.headers.get("content-disposition")).toContain(`Statement of profit and loss ${today} to ${today}.csv`);
    expect(csv.html.split("\n").slice(0, 3)).toEqual(["Statement of profit and loss", ",Amount", "Revenue from operations,500.00"]);
    expect((await rita.go(host(), `/accounts/statements/profit-and-loss/csv?from=${today}&to=${today}&table=9`)).status).toBe(404);
  });
});

describe("the year-end close", () => {
  it("lets only an admin close the year just ended, once", async () => {
    const label = yearLabel(last, 4);
    expect((await rita.part(address, `/accounts/statements/close-year?year=${last}`, {})).html).toBe("Only admins can do that.");
    expect((await ada.go(host(), "/accounts/statements")).html).toContain(`Close the year ${label}`);
    expect(redirectOf(await ada.part(address, `/accounts/statements/close-year?year=${last}`, {}))).toBe(`/accounts/statements/balance-sheet?to=${yearSpan(last, 4).to}`);
    expect((await ada.go(host(), "/accounts/statements")).html).toContain(`The year ${label} is closed: its profit is in reserves.`);
    const again = await ada.part(address, `/accounts/statements/close-year?year=${last}`, {});
    expect(again.status).toBe(400);
    expect(again.html).toContain(`The year ${label} is already closed`);
  });
});
