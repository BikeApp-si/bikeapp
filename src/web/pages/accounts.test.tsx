import { asApp } from "../../../test/app-role.ts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../app.tsx";
import { freshCompany, resetAuth } from "../../auth/test-helpers.ts";
import { connect } from "../../db.ts";
import { dayIn } from "../../lib/format.ts";
import { schemaFor } from "../../tables/apply.ts";
import { Browser, ROOT } from "../test-browser.ts";

// The Accounts pages through the service (F14): only admins and the books' people see them; a viewer reads; an
// accountant posts, reverses and closes a month; only an admin starts the books and reopens a month.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const app = createApp({ ...asApp(sql), rootHost: ROOT });

let address = "";
const host = () => `${address}.${ROOT}`;
const ID = { priya: "00000000-0000-4000-8000-0000000000a2", rita: "00000000-0000-4000-8000-0000000000a3", omar: "00000000-0000-4000-8000-0000000000a4" };
let ada: Browser;
let priya: Browser;
let rita: Browser;
let omar: Browser;
let today = "";
let acc: Record<string, string> = {};
let posted = "";

const redirectOf = (r: { res: Response }) => r.res.headers.get("hx-redirect");
const lines = (rows: [string, string, string][], extra: Record<string, string> = {}) => {
  const p = new URLSearchParams(extra);
  for (const [account, debit, credit] of rows) (p.append("account", account), p.append("lineMemo", ""), p.append("debit", debit), p.append("credit", credit));
  return p;
};

beforeAll(async () => {
  await resetAuth(sql, "tacc");
  const co = await freshCompany(sql, "tacc", "ada@ledger.dev");
  address = co.address;
  today = dayIn(new Date(), "America/Chicago");
  const s = `"${schemaFor(address)}"`;
  await sql.unsafe(`insert into ${s}.people (id, name, email, books_role) values ($1, 'Priya Shah', 'priya@ledger.dev', 'accountant'), ($2, 'Rita Gomez', 'rita@ledger.dev', 'viewer'), ($3, 'Omar Haddad', 'omar@ledger.dev', null)`, [ID.priya, ID.rita, ID.omar]);
  ada = new Browser(app, "10.44.0.1");
  priya = new Browser(app, "10.44.0.2");
  rita = new Browser(app, "10.44.0.3");
  omar = new Browser(app, "10.44.0.4");
  await ada.signIn(address, "ada@ledger.dev");
  await priya.signIn(address, "priya@ledger.dev");
  await rita.signIn(address, "rita@ledger.dev");
  await omar.signIn(address, "omar@ledger.dev");
});

describe("who sees Accounts", () => {
  it("shows someone without a books role nothing: no sidebar item, and not found", async () => {
    expect((await omar.go(host(), "/home")).html).not.toContain('href="/accounts"');
    for (const path of ["/accounts", "/accounts/journals", "/accounts/months"]) expect((await omar.go(host(), path)).status, path).toBe(404);
    expect((await rita.go(host(), "/home")).html).toContain('href="/accounts"');
  });

  it("lets only an admin start the books", async () => {
    const before = await rita.go(host(), "/accounts");
    expect(before.html).toContain("An admin starts them.");
    expect(before.html).not.toContain("Start the books");
    expect((await ada.go(host(), "/accounts")).html).toContain("Start the books");
    const refused = await priya.part(address, "/accounts/start", {});
    expect(refused.status).toBe(400);
    expect(refused.html).toBe("Only admins can do that.");
    expect(redirectOf(await ada.part(address, "/accounts/start", {}))).toBe("/accounts");
    const chart = await ada.go(host(), "/accounts");
    expect(chart.html).toContain('aria-label="Chart of accounts"');
    expect(chart.html).toContain("Trade receivables");
    const rows = await sql.unsafe<{ id: string; code: string; role: string | null }[]>(`select id, code, role from "${schemaFor(address)}".book_accounts`);
    acc = Object.fromEntries(rows.map((r) => [r.role ?? r.code, r.id]));
  });
});

describe("a viewer reads", () => {
  it("sees the chart, journals and months, with no Add, New, Post or Close", async () => {
    const chart = await rita.go(host(), "/accounts");
    expect(chart.status).toBe(200);
    expect(chart.html).not.toContain("Add account");
    expect((await rita.go(host(), "/accounts?new=1")).html).not.toContain('aria-label="Add account"');
    const journals = await rita.go(host(), "/accounts/journals?new=1");
    expect(journals.html).not.toContain("New journal");
    expect((await rita.go(host(), "/accounts/months")).html).not.toContain("Close ");
    expect((await rita.part(address, "/accounts/add", { code: "9001", name: "Petty cash", kind: "asset", grp: "Cash" })).html).toBe("You can read the books, but not post to them.");
  });
});

describe("an accountant keeps the books", () => {
  it("adds an account and opens its ledger", async () => {
    const added = await priya.part(address, "/accounts/add", { code: "1099", name: "Petty cash", kind: "asset", grp: "Current assets › Cash" });
    const to = redirectOf(added)!;
    expect(to).toMatch(/^\/accounts\/a\/[0-9a-f-]{36}$/);
    const ledger = await priya.go(host(), to);
    expect(ledger.html).toContain("1099 · Petty cash");
    expect(ledger.html).toContain("Opening balance");
    expect((await priya.part(address, "/accounts/add", { code: "1099", name: "Again", kind: "asset", grp: "Cash" })).html).toBe("There's already an account 1099.");
  });

  it("posts a journal through the form and sees its number", async () => {
    expect((await priya.go(host(), "/accounts/journals?new=1")).html).toContain('aria-label="New journal"');
    const unequal = await priya.part(address, "/accounts/journals/post", lines([[acc.receivable!, "500", ""], [acc.sales!, "", "400"]], { date: today, memo: "Sale" }));
    expect(unequal.status).toBe(400);
    expect(unequal.html).toContain("Debits and credits must be equal");
    const done = await priya.part(address, "/accounts/journals/post", lines([[acc.receivable!, "1,500.50", ""], [acc.sales!, "", "1500.5"], ["", "", ""]], { date: today, memo: "Sale to Northwind" }));
    const to = redirectOf(done)!;
    expect(to).toMatch(/^\/accounts\/journals\/[0-9a-f-]{36}$/);
    posted = to;
    const page = await priya.go(host(), to);
    expect(page.html).toContain(`JV/${today.slice(0, 4)}/0001`);
    expect(page.html).toContain("Sale to Northwind");
    expect(page.html).toContain("$1,500.50");
    expect(page.html).toContain("Reverse");
    const list = await priya.go(host(), "/accounts/journals");
    expect(list.html).toContain(`JV/${today.slice(0, 4)}/0001`);
    const viewer = await rita.go(host(), to);
    expect(viewer.status).toBe(200);
    expect(viewer.html).not.toContain("Reverse");
    expect((await rita.go(host(), `/accounts/a/${acc.receivable}`)).html).toContain("$1,500.50");
  });

  it("saves a draft, posts nothing from it, and removes it", async () => {
    const saved = await priya.part(address, "/accounts/journals/save", lines([[acc.receivable!, "10", ""], [acc.sales!, "", "10"]], { date: today, memo: "Maybe" }));
    const to = redirectOf(saved)!;
    const draft = await priya.go(host(), to);
    expect(draft.html).toContain("Remove draft");
    expect((await priya.go(host(), `${to}?edit=1`)).html).toContain('aria-label="Change draft journal"');
    expect(redirectOf(await priya.part(address, `/accounts/journals/delete?id=${to.split("/").pop()}`, {}))).toBe("/accounts/journals");
    expect((await priya.go(host(), to)).status).toBe(404);
  });

  it("reverses the journal, once", async () => {
    const id = posted.split("/").pop()!;
    const rev = await priya.part(address, `/accounts/journals/reverse?id=${id}`, { date: today });
    const to = redirectOf(rev)!;
    const page = await priya.go(host(), to);
    expect(page.html).toContain(`JV/${today.slice(0, 4)}/0002`);
    expect(page.html).toContain(`Reverses JV/${today.slice(0, 4)}/0001`);
    expect((await priya.go(host(), posted)).html).toContain(`Reversed by JV/${today.slice(0, 4)}/0002`);
    expect((await priya.part(address, `/accounts/journals/reverse?id=${id}`, { date: today })).html).toBe(`JV/${today.slice(0, 4)}/0001 is already reversed.`);
  });

  it("closes this month; only an admin reopens it, saying why", async () => {
    const month = today.slice(0, 7);
    expect((await priya.go(host(), "/accounts/months")).html).toContain(`/accounts/months/close?month=${month}`);
    expect(redirectOf(await priya.part(address, `/accounts/months/close?month=${month}`, {}))).toBe("/accounts/months");
    const closed = await priya.go(host(), "/accounts/months");
    expect(closed.html).toContain("Closed");
    expect(closed.html).not.toContain(`/accounts/months/reopen?month=${month}`);
    expect((await priya.part(address, "/accounts/journals/post", lines([[acc.receivable!, "1", ""], [acc.sales!, "", "1"]], { date: today }))).html).toContain("is closed, so nothing can be posted into it.");
    expect((await priya.part(address, `/accounts/months/reopen?month=${month}`, { why: "A late bill" })).html).toBe("Only admins can do that.");
    expect((await ada.go(host(), "/accounts/months")).html).toContain(`/accounts/months/reopen?month=${month}`);
    expect((await ada.part(address, `/accounts/months/reopen?month=${month}`, { why: " " })).status).toBe(400);
    expect(redirectOf(await ada.part(address, `/accounts/months/reopen?month=${month}`, { why: "A late bill" }))).toBe("/accounts/months");
  });

  it("shows not found for a journal or account that isn't there", async () => {
    expect((await priya.go(host(), "/accounts/journals/not-an-id")).status).toBe(404);
    expect((await priya.go(host(), "/accounts/a/00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });
});
