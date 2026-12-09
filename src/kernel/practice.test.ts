import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { inBooks, setBooksRole, type Tx as BooksTx, type Who as BooksWho } from "../books/access.ts";
import { listAccounts, startBooks } from "../books/accounts.ts";
import { listDocuments, postNewDocument } from "../books/documents.ts";
import { postNew, reverseJournal } from "../books/journals.ts";
import { saveParty } from "../books/parties.ts";
import { trialBalance } from "../books/reads.ts";
import { changeBookSettings } from "../books/setup.ts";
import { connect } from "../db.ts";
import { getFile as fileBytes } from "../files/storage.ts";
import { sendOutbox, tick, type Mail } from "../jobs/tick.ts";
import { schemaFor } from "../tables/apply.ts";
import { q } from "../tables/ddl.ts";
import { installApps, setupCompany } from "./company.ts";
import { companyAt } from "./directory.ts";
import { eventsOf } from "./events.ts";
import { makePracticeCopy, practiceCopies, practiceInfo, removeExpiredPractice, removePractice, type Made } from "./practice.ts";
import { asPerson, listRows } from "./reads.ts";
import { saveUpload } from "./uploads.ts";
import { write } from "./write.ts";

// From Bike 1's server/kernel/practice.test.ts. A practice copy (0.7, S5; G6): an admin copies the company (its people,
// apps, rows, files and books) to a new address. Every id is new and points inside the copy; the company is left as
// it was, and the copy emails no one. It goes by itself 30 days after it was made, or sooner by its admin (S5b).
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());

const C = "t-practice";
const NOW = new Date("2026-06-10T06:00:00Z");
const TODAY = "2026-06-10";
const DAY = 24 * 60 * 60 * 1000;
const ID = {
  ada: "00000000-0000-4000-8000-000000000c01",
  priya: "00000000-0000-4000-8000-000000000c02",
  maya: "00000000-0000-4000-8000-000000000c03",
  omar: "00000000-0000-4000-8000-000000000c04",
  rita: "00000000-0000-4000-8000-000000000c05",
};
type Name = keyof typeof ID;
const email = (n: Name) => `${n}@practice.example`;
const CRM = "6c1b2a10-0000-4000-8000-00000000c0a1";
const VISITS = "6c1b2a10-0000-4000-8000-00000000c0a2";

const clients = (): CapabilityFile => ({
  name: "Clients",
  icon: "users",
  sheets: [
    {
      id: "clients",
      name: "Clients",
      kind: "list",
      titleColumn: "name",
      columns: [
        { id: "name", name: "Name", type: "text", required: true },
        { id: "owner", name: "Owner", type: "person" },
        { id: "contract", name: "Contract", type: "file" },
      ],
    },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit"], scope: "all" }],
  rules: [],
  later: [],
});
const visits = (): CapabilityFile => ({
  name: "Visits",
  icon: "map-pin",
  sheets: [{ id: "visits", name: "Visits", kind: "list", titleColumn: "what", columns: [{ id: "what", name: "Visit", type: "text", required: true }, { id: "client", name: "Client", type: "link", link: { capability: CRM, sheet: "clients" } }] }],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules: [{ id: "tell", text: "Tell Priya about every visit.", reading: { when: "A visit is added", then: "Priya is told" }, trigger: { kind: "row_created", sheet: "visits" }, actions: [{ kind: "notify", people: [ID.priya], message: "A visit was added." }], enabled: true }],
  later: [],
});

let made: Made;
let kaveri = "";
const delivered: string[] = [];
const send = async (m: Mail) => void delivered.push(m.to);
const books = <T,>(company: string, person: string, fn: (tx: BooksTx, w: BooksWho) => Promise<T>) => inBooks(sql, { company, person, now: NOW }, fn);
const who = (company: string, person: string) => ({ company, person, now: NOW });
const S = (company: string) => q(schemaFor(company));
// Someone in the copy, found by their email.
const idIn = async (company: string, n: Name) => (await sql.unsafe<{ id: string }[]>(`select id from ${S(company)}.people where email = $1`, [email(n)]))[0]!.id;
const appIn = async (company: string, name: string) => (await sql.unsafe<{ id: string }[]>(`select a.id from ${S(company)}.apps a join ${S(company)}.app_versions v on v.app = a.id and v.version = a.version where v.file ->> 'name' = $1`, [name]))[0]!.id;
const rowsIn = (company: string, person: string, app: string, sheet: string) => asPerson(sql, company, person, NOW, (call) => listRows(call, app, sheet));

async function dropAll() {
  for (const s of await sql.unsafe<{ s: string }[]>(`select nspname as s from pg_namespace where nspname like 'co_t_practice%' or nspname like 'removed_t_practice%'`)) await sql.unsafe(`drop schema ${q(s.s)} cascade`);
  await sql.unsafe(`create schema if not exists bike`);
  await sql.unsafe(`delete from bike.companies where address like 't-practice%'`).catch(() => null);
}

beforeAll(async () => {
  await dropAll();
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: email("ada"), admin: true },
    { id: ID.priya, name: "Priya Shah", email: email("priya") },
    { id: ID.maya, name: "Maya Chen", email: email("maya"), manager: ID.priya },
    { id: ID.omar, name: "Omar Haddad", email: email("omar") },
    { id: ID.rita, name: "Rita Gomez", email: email("rita") },
  ]);
  await sql.unsafe(`update ${S(C)}.company set name = 'Kaveri Labs', short_name = 'Kaveri', fiscal_year_start = 4, currency = 'INR', number_grouping = 'indian'`);
  await installApps(sql, C, [
    { key: "clients", id: CRM, file: clients() },
    { key: "visits", id: VISITS, file: visits() },
  ]);
  const upload = await sql.begin((tx) => saveUpload(tx, who(C, ID.ada), { name: "kaveri.pdf", body: new TextEncoder().encode("%PDF-1.4 Kaveri") }));
  const ctx = (n: Name) => ({ company: C, person: ID[n], way: "screen" as const, today: TODAY, now: NOW });
  await write(sql, ctx("ada"), [{ kind: "add", app: CRM, sheet: "clients", values: { name: "Kaveri Foods", owner: ID.maya, contract: upload.id } }]);
  kaveri = (await rowsIn(C, ID.ada, CRM, "clients"))[0]!.id;
  await write(sql, ctx("maya"), [{ kind: "add", app: VISITS, sheet: "visits", values: { what: "First visit", client: kaveri } }]);

  await books(C, ID.ada, (tx, w) => startBooks(tx, w, "india"));
  await books(C, ID.ada, (tx, w) => changeBookSettings(tx, w, { region: "29" }));
  await books(C, ID.ada, (tx, w) => setBooksRole(tx, w, ID.priya, "accountant"));
  const acc = Object.fromEntries((await books(C, ID.ada, (tx, w) => listAccounts(tx, w))).map((a) => [a.role ?? a.code, a]));
  const lines = (n: number) => [
    { accountId: acc.bank!.id, debit: n },
    { accountId: acc.reserves!.id, credit: n },
  ];
  const j = await books(C, ID.priya, (tx, w) => postNew(tx, w, { date: "2026-06-01", memo: "Capital", lines: lines(500000_00) }));
  await books(C, ID.priya, (tx, w) => reverseJournal(tx, w, j.id, "2026-06-02"));
  await books(C, ID.priya, (tx, w) => postNew(tx, w, { date: "2026-06-03", memo: "Capital", lines: lines(400000_00) }));
  const party = await books(C, ID.priya, (tx, w) => saveParty(tx, w, "customer", { name: "Kaveri Foods", region: "29" }));
  await books(C, ID.priya, (tx, w) => postNewDocument(tx, w, { kind: "invoice", partyId: party.id, date: "2026-06-05", lines: [{ description: "Design", itemCode: "998311", quantity: 1, price: 40000_00, taxRate: 1800 }] }));
  // The company's own email about Maya's visit goes first, so only the copy's would be waiting later.
  await sendOutbox(sql, send, { company: C });
  delivered.length = 0;
  made = await makePracticeCopy(sql, who(C, ID.ada));
}, 120_000);

describe("on a company's own server", () => {
  it("is refused: it holds one company", async () => {
    vi.stubEnv("BIKE_MODE", "single");
    try {
      await expect(makePracticeCopy(sql, who(C, ID.ada))).rejects.toThrow("A practice copy is made on bikeapp.si only.");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("a practice copy", () => {
  it("is a new company at a new address, named as a practice, with a link that signs its admin in there", async () => {
    expect(made).toMatchObject({ name: "Kaveri Labs (practice)", address: "t-practice-practice", people: 5, apps: 2, rows: 2 });
    expect(made.url).toContain(made.address);
    expect(made.url).toContain("/handoff?t=");
    expect(await companyAt(sql, made.address)).toMatchObject({ name: "Kaveri Labs (practice)" });
    const [w] = await sql.unsafe(`select practice_of, currency, fiscal_year_start, number_grouping from ${S(made.address)}.company`);
    expect(w).toMatchObject({ practice_of: C, currency: "INR", fiscal_year_start: 4, number_grouping: "indian" });
  });

  it("has the same people, each with a new id, their managers and admins kept", async () => {
    const staff = await sql.unsafe<{ id: string; email: string; admin: boolean; manager: string | null; books_role: string | null }[]>(`select id, email, admin, manager, books_role from ${S(made.address)}.people order by seq`);
    expect(staff.map((p) => p.email).sort()).toEqual((Object.keys(ID) as Name[]).map(email).sort());
    const by = (n: Name) => staff.find((p) => p.email === email(n))!;
    expect(by("ada").admin).toBe(true);
    expect(by("ada").id).not.toBe(ID.ada);
    expect(by("maya").manager).toBe(by("priya").id);
    expect(by("priya").books_role).toBe("accountant");
    // The Owner is still the first in People.
    expect(staff[0]!.id).toBe(by("ada").id);
  });

  it("has every app and row, with links, people, rules and files pointing inside the copy", async () => {
    const [crm2, visits2] = [await appIn(made.address, "Clients"), await appIn(made.address, "Visits")];
    expect(crm2).not.toBe(CRM);
    const ada = await idIn(made.address, "ada");
    const [kaveri2] = await rowsIn(made.address, ada, crm2, "clients");
    expect(kaveri2!.id).not.toBe(kaveri);
    expect(kaveri2!.data).toMatchObject({ name: "Kaveri Foods", owner: await idIn(made.address, "maya") });
    const [visit] = await rowsIn(made.address, ada, visits2, "visits");
    expect(visit!.data).toMatchObject({ what: "First visit", client: kaveri2!.id });
    const file = (await sql.unsafe<{ file: CapabilityFile }[]>(`select v.file from ${S(made.address)}.apps a join ${S(made.address)}.app_versions v on v.app = a.id and v.version = a.version where a.id = $1`, [visits2]))[0]!.file;
    expect(file.sheets[0]!.columns[1]!.link).toEqual({ capability: crm2, sheet: "clients" });
    expect(file.rules[0]!.actions[0]).toMatchObject({ kind: "notify", people: [await idIn(made.address, "priya")] });
    const [up] = await sql.unsafe<{ id: string; key: string }[]>(`select id, key from ${S(made.address)}.uploads`);
    expect(kaveri2!.data.contract).toEqual(up!.id);
    expect(up!.key).toBe(`companies/${made.address}/uploads/${up!.id}`);
    expect(new TextDecoder().decode((await fileBytes(up!.key))!.body)).toBe("%PDF-1.4 Kaveri");
  });

  it("has the books as they were: posted journals and their reversal, the invoice, and the same balances", async () => {
    const tb = async (company: string, person: string) => JSON.stringify(await books(company, person, (tx, w) => trialBalance(tx, w, { to: "2026-06-30" })), (key, v: unknown) => (key === "id" || key === "accountId" ? undefined : v));
    const priya2 = await idIn(made.address, "priya");
    expect(await tb(made.address, priya2)).toEqual(await tb(C, ID.priya));
    const [inv] = await books(made.address, priya2, (tx, w) => listDocuments(tx, w, ["invoice"]));
    const [was] = await books(C, ID.priya, (tx, w) => listDocuments(tx, w, ["invoice"]));
    expect(inv).toMatchObject({ status: "posted", number: was!.number, partyName: "Kaveri Foods", total: was!.total });
  });

  it("leaves the company as it was, with an Audit entry on each side", async () => {
    const mine = (await eventsOf(sql, C)).find((e) => e.event === "practice.copied")!;
    expect(mine.details).toMatchObject({ name: made.name, address: made.address, people: 5, apps: 2, rows: 2 });
    expect((await eventsOf(sql, made.address)).map((e) => e.event)).toEqual(["practice.made"]);
    expect(await rowsIn(C, ID.ada, CRM, "clients")).toMatchObject([{ id: kaveri }]);
  });

  it("never emails anyone: a rule's email is kept as sent, and nothing goes out", async () => {
    const maya = await idIn(made.address, "maya");
    await write(sql, { company: made.address, person: maya, way: "screen", today: TODAY, now: NOW }, [{ kind: "add", app: await appIn(made.address, "Visits"), sheet: "visits", values: { what: "Practice visit" } }]);
    const unsent = () => sql.unsafe(`select 1 from ${S(made.address)}.outbox where sent_at is null`);
    expect(await unsent()).toHaveLength(1);
    await sendOutbox(sql, send, { company: made.address });
    expect(delivered).toEqual([]);
    expect(await unsent()).toHaveLength(0);
  });

  it("is for admins, and isn't made from a practice copy", async () => {
    await expect(makePracticeCopy(sql, who(C, ID.maya))).rejects.toThrow("Only admins can do that.");
    await expect(makePracticeCopy(sql, who(made.address, await idIn(made.address, "ada")))).rejects.toThrow("This is a practice copy already. Make one from the company itself.");
  });

  it("takes the next free address when one exists", async () => {
    expect((await makePracticeCopy(sql, who(C, ID.ada))).address).toBe("t-practice-practice-2");
  });
});

describe("removing a practice copy", () => {
  it("is listed in the company's Settings, and says in the copy where it came from and when it goes", async () => {
    const copies = await practiceCopies(sql, who(C, ID.ada));
    expect(copies.map((c) => c.address)).toEqual([made.address, "t-practice-practice-2"]);
    const [w] = await sql.unsafe<{ at: Date }[]>(`select practice_at as at from ${S(made.address)}.company`);
    expect(copies[0]!.removedOn).toEqual(new Date(w!.at.getTime() + 30 * DAY));
    expect(await practiceInfo(sql, who(made.address, await idIn(made.address, "ada")))).toMatchObject({ company: "Kaveri Labs", removedOn: copies[0]!.removedOn });
    expect(await practiceInfo(sql, who(C, ID.ada))).toBeNull();
  });

  it("happens by itself 30 days after it was made, not before: its address is free and nothing runs in it", async () => {
    expect(await removeExpiredPractice(sql, made.address, new Date(NOW.getTime() + 29 * DAY))).toBe(false);
    await tick(sql, new Date(NOW.getTime() + 30 * DAY), { company: made.address });
    expect(await companyAt(sql, made.address)).toBeNull();
    const left = await sql.unsafe(`select 1 from pg_namespace where nspname like 'removed_t_practice_practice_%'`);
    expect(left).toHaveLength(1);
    const entry = (await eventsOf(sql, C)).find((e) => e.event === "practice.removed")!;
    expect(entry).toMatchObject({ who: null, details: { address: made.address, why: "expired" } });
    expect((await practiceCopies(sql, who(C, ID.ada))).map((c) => c.address)).toEqual(["t-practice-practice-2"]);
  });

  it("can be done sooner by the copy's admin, not by anyone else, and never to the company itself", async () => {
    const second = "t-practice-practice-2";
    await expect(removePractice(sql, who(second, await idIn(second, "maya")))).rejects.toThrow("Only admins can do that.");
    await expect(removePractice(sql, who(C, ID.ada))).rejects.toThrow("Only a practice copy can be removed.");
    const out = await removePractice(sql, who(second, await idIn(second, "ada")));
    expect(out.companyUrl).toContain("/home");
    expect(await companyAt(sql, second)).toBeNull();
    expect(await practiceCopies(sql, who(C, ID.ada))).toEqual([]);
    expect((await eventsOf(sql, C)).filter((e) => e.event === "practice.removed").at(-1)).toMatchObject({ who: ID.ada, details: { why: "asked" } });
    // Its address is free again for the next copy.
    expect((await makePracticeCopy(sql, who(C, ID.ada))).address).toBe(made.address);
  });

  it("is refused when every practice address is taken", async () => {
    const taken = Array.from({ length: 19 }, (_, i) => `t-practice-practice-${i + 2}`);
    for (const a of taken) await sql.unsafe(`insert into bike.companies (address) values ($1) on conflict do nothing`, [a]);
    try {
      await expect(makePracticeCopy(sql, who(C, ID.ada))).rejects.toThrow("There's no free address for another practice copy.");
    } finally {
      await sql.unsafe(`delete from bike.companies where address = any($1::text[])`, [taken]);
    }
  });
});
