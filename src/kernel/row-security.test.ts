import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type postgres from "postgres";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { appConnection } from "../../test/app-role.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson, listRows } from "./reads.ts";
import { undo, write, type Ctx, type Op } from "./write.ts";

// Row security in Postgres (F19), from Bike 1's tests/tenancy.sql.test.ts: connected as the app's own role, with raw
// SQL, a company sees only its own schema's rows, a person only the rows their roles and scope give them (the same
// rules as the kernel's, access.ts), and the record can't be rewritten or the guard switched off.

const owner = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
let app: postgres.Sql;
afterAll(async () => {
  await app?.end();
  await owner.end();
});

const A = "t-rls-a";
const B = "t-rls-b";
const SA = schemaFor(A);
const SB = schemaFor(B);
const NOW = new Date("2026-12-07T09:00:00Z");
const ID = {
  ada: "00000000-0000-4000-8000-0000000019a1",
  priya: "00000000-0000-4000-8000-0000000019a2",
  maya: "00000000-0000-4000-8000-0000000019a3",
  omar: "00000000-0000-4000-8000-0000000019a4",
  rita: "00000000-0000-4000-8000-0000000019a5",
};
type Name = keyof typeof ID;
const B_ADMIN = "00000000-0000-4000-8000-0000000019b1";

// Expenses: own, a lead's team, finance all. Trips with legs (lines go with their trip). Card charges, seen by the
// card's holder one link away; holders are whoever a card names.
function spendFile(finance: string): CapabilityFile {
  return {
    name: "Spend",
    icon: "wallet",
    sheets: [
      {
        id: "expenses",
        name: "Expenses",
        kind: "list",
        titleColumn: "what",
        columns: [
          { id: "what", name: "What for", type: "text", required: true },
          { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
          { id: "amount", name: "Amount", type: "money" },
        ],
      },
      {
        id: "trips",
        name: "Trips",
        kind: "document",
        titleColumn: "place",
        columns: [
          { id: "place", name: "Place", type: "text", required: true },
          { id: "who", name: "Who", type: "person", default: { kind: "creator" } },
        ],
      },
      { id: "legs", name: "Legs", kind: "lines", parentSheet: "trips", titleColumn: "leg", columns: [{ id: "leg", name: "Leg", type: "text", required: true }] },
      {
        id: "cards",
        name: "Cards",
        kind: "list",
        titleColumn: "label",
        columns: [
          { id: "label", name: "Card", type: "text", required: true },
          { id: "holder", name: "Holder", type: "person" },
        ],
      },
      {
        id: "charges",
        name: "Charges",
        kind: "list",
        titleColumn: "what",
        columns: [
          { id: "what", name: "What", type: "text", required: true },
          { id: "card", name: "Card", type: "link", link: { sheet: "cards" } },
        ],
      },
    ],
    roles: [
      { id: "finance", name: "Finance", members: { kind: "people", people: [finance] }, can: ["see", "add", "edit", "delete"], scope: "all" },
      {
        id: "everyone",
        name: "Everyone",
        members: { kind: "everyone" },
        can: ["see", "add", "edit", "delete"],
        sheets: ["expenses", "trips"],
        scope: "own",
        scopeColumns: { expenses: { column: "who" }, trips: { column: "who" } },
      },
      { id: "leads", name: "Leads", members: { kind: "everyone" }, can: ["see"], sheets: ["expenses"], scope: "team", scopeColumns: { expenses: { column: "who" } } },
      {
        id: "holders",
        name: "Card holders",
        members: { kind: "column", sheet: "cards", column: "holder" },
        can: ["see"],
        sheets: ["cards", "charges"],
        scope: "own",
        scopeColumns: { cards: { column: "holder" }, charges: { via: "card", column: "holder" } },
      },
    ],
    rules: [],
    later: [],
  };
}

const ctx = (n: Name): Ctx => ({ company: A, person: ID[n], way: "screen", today: "2026-12-07", now: NOW });
const add = (sheet: string, values: Record<string, unknown>, parent?: string): Op => ({ kind: "add", app: "spend", sheet, values, ...(parent ? { parent } : {}) });
const made = async (n: Name, op: Op) => (await write(owner, ctx(n), [op])).rows[0]!;

// Raw SQL as the app's role, with the company and person set (or not), in a transaction that is rolled back.
class Rollback extends Error {}
async function as<T>(schema: string | null, person: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  let out: T;
  await app
    .begin(async (tx) => {
      if (schema) await tx.unsafe(`select set_config('fw.company', $1, true)`, [schema]);
      if (person) await tx.unsafe(`select set_config('fw.person', $1, true)`, [person]);
      out = await fn(tx);
      throw new Rollback();
    })
    .catch((e) => {
      if (!(e instanceof Rollback)) throw e;
    });
  return out!;
}
const tablesOf = async (schema: string) =>
  (await owner.unsafe<{ t: string }[]>(`select tablename as t from pg_tables where schemaname = $1 order by 1`, [schema])).map((r) => r.t);

beforeAll(async () => {
  for (const s of [SA, SB]) await owner.unsafe(`drop schema if exists ${s} cascade`);
  await setupCompany(owner, A, [
    { id: ID.ada, name: "Ada Admin", email: "ada@rls.example", admin: true },
    { id: ID.priya, name: "Priya Shah", email: "priya@rls.example", manager: ID.ada },
    { id: ID.maya, name: "Maya Chen", email: "maya@rls.example", manager: ID.priya },
    { id: ID.omar, name: "Omar Haddad", email: "omar@rls.example", manager: ID.priya },
    { id: ID.rita, name: "Rita Patel", email: "rita@rls.example", manager: ID.ada },
  ]);
  await setupCompany(owner, B, [{ id: B_ADMIN, name: "Bo Admin", email: "bo@rls.example", admin: true }]);
  await installApp(owner, A, { key: "spend", id: "spend", file: spendFile(ID.ada) }, ID.ada);
  await installApp(owner, B, { key: "spend", id: "spend", file: spendFile(B_ADMIN) }, B_ADMIN);
  for (const n of ["maya", "omar", "rita", "priya"] as Name[]) {
    await made(n, add("expenses", { what: `${n} lunch` }));
    const trip = await made(n, add("trips", { place: `${n} trip` }));
    await made(n, add("legs", { leg: `${n} leg` }, trip));
  }
  const card = await made("ada", add("cards", { label: "Maya's card", holder: ID.maya }));
  await made("ada", add("charges", { what: "Taxi", card }));
  await made("ada", add("charges", { what: "Hotel" }));
  await write(owner, { company: B, person: B_ADMIN, way: "screen", today: "2026-12-07", now: NOW }, [add("expenses", { what: "B lunch" })]);
  // One chat in each company, by its admin, with a message and a plan.
  for (const [s, author] of [
    [SA, ID.ada],
    [SB, B_ADMIN],
  ] as const) {
    const [chat] = await owner.unsafe(`insert into ${s}.chats (author, kind, created_at, updated_at) values ($1, 'capability', now(), now()) returning id`, [author]);
    await owner.unsafe(`insert into ${s}.messages (chat, from_, text, at) values ($1, 'person', 'Track contracts', now())`, [chat!.id]);
    await owner.unsafe(`insert into ${s}.plans (chat, version, draft, created_at) values ($1, 1, '{}', now())`, [chat!.id]);
  }
  await owner.unsafe(`insert into ${SA}.jobs (kind, payload, status, created_at) values ('probe', '{}', 'done', now())`);
  app = await appConnection(owner);
});

describe("the app's role", () => {
  it("connects as a role that can't bypass row security", async () => {
    const [r] = await app`select current_user, rolsuper, rolbypassrls from pg_roles where rolname = current_user`;
    expect(r).toMatchObject({ current_user: "freewheel_app", rolsuper: false, rolbypassrls: false });
  });

  it("every table of a company's schema has row security on and forced", async () => {
    const off = await owner.unsafe(`select relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = $1 and c.relkind = 'r' and not (c.relrowsecurity and c.relforcerowsecurity)`, [SA]);
    expect(off).toEqual([]);
  });

  it("the setup's own role works past it (the helpers read as it), and owns the tables", async () => {
    const [r] = await owner`select rolsuper or rolbypassrls as past from pg_roles where rolname = current_user`;
    expect(r!.past).toBe(true);
    const [t] = await owner.unsafe(`select tableowner from pg_tables where schemaname = $1 and tablename = 'change_sets'`, [SA]);
    expect(t!.tableowner).not.toBe("freewheel_app");
  });
});

describe("row security stays fast", () => {
  // A policy that calls fw_person(), fw_system() or fw_here() bare reads the settings again for every row: on 200,000
  // rows a page took 370 ms in place of 27 (Dec 8). Each must be read once per query, as a sub-select.
  it("every policy reads who and where once per query", async () => {
    const policies = await owner.unsafe<{ t: string; p: string; e: string }[]>(
      `select tablename as t, policyname as p, coalesce(qual, '') || ' ' || coalesce(with_check, '') as e from pg_policies where schemaname = $1`,
      [SA],
    );
    expect(policies.length).toBeGreaterThan(20);
    const bare = policies.filter(({ e }) => /(?<!SELECT )\b\w+\.fw_(person|system|here)\(\)/.test(e.replace(/\(\s*SELECT\s+/gi, "(SELECT ")));
    expect(bare.map(({ t, p }) => `${t}.${p}`)).toEqual([]);
  });
});

describe("dashboards (G3)", () => {
  it("a shared one for everyone, a kept one for its maker; drafts and summaries for their person alone", async () => {
    const [shared] = await owner.unsafe(`insert into ${SA}.dashboards (maker, title, shared, spec, created_at, updated_at) values ($1, 'Sales', true, '{}', now(), now()) returning id`, [ID.ada]);
    await owner.unsafe(`insert into ${SA}.dashboards (maker, title, shared, spec, created_at, updated_at) values ($1, 'Mine', false, '{}', now(), now())`, [ID.ada]);
    await owner.unsafe(`insert into ${SA}.dashboard_drafts (author, prompt, title, spec, created_at) values ($1, 'Sales', 'Sales', '{}', now())`, [ID.ada]);
    await owner.unsafe(`insert into ${SA}.dashboard_summaries (dashboard, person, version, text, written_at) values ($1, $2, 1, 'Maya''s numbers', now())`, [shared!.id, ID.maya]);
    const count = (person: string, t: string) => as(SA, person, (tx) => tx.unsafe(`select count(*)::int as n from ${SA}.${t}`)).then((r) => r[0]!.n);
    expect([await count(ID.ada, "dashboards"), await count(ID.maya, "dashboards"), await count("system", "dashboards")]).toEqual([2, 1, 2]);
    expect([await count(ID.ada, "dashboard_drafts"), await count(ID.maya, "dashboard_drafts")]).toEqual([1, 0]);
    expect([await count(ID.maya, "dashboard_summaries"), await count(ID.ada, "dashboard_summaries")]).toEqual([1, 0]);
    expect(await as(SB, B_ADMIN, (tx) => tx.unsafe(`select count(*)::int as n from ${SA}.dashboards`)).then((r) => r[0]!.n)).toBe(0);
    await expect(as(SA, ID.maya, (tx) => tx.unsafe(`insert into ${SA}.dashboard_drafts (author, prompt, title, spec, created_at) values ($1, 'x', 'x', '{}', now())`, [ID.ada]))).rejects.toThrow(/row-level security/);
    await expect(as(SA, ID.maya, (tx) => tx.unsafe(`insert into ${SA}.dashboards (maker, title, shared, spec, created_at, updated_at) values ($1, 'x', false, '{}', now(), now())`, [ID.ada]))).rejects.toThrow(/row-level security/);
  });
});

describe("one company never sees another's", () => {
  it("as the system, a company sees its own rows and none of the other's", async () => {
    const own = await as(SA, "system", (tx) => tx.unsafe(`select count(*)::int as n from ${SA}.people`));
    expect(own[0]!.n).toBe(5);
    for (const t of await tablesOf(SB)) {
      const [r] = await as(SA, "system", (tx) => tx.unsafe(`select count(*)::int as n from ${SB}."${t}"`));
      expect([t, r!.n]).toEqual([t, 0]);
    }
  });

  it("with no company set, no company's rows are visible", async () => {
    for (const t of await tablesOf(SA)) {
      const [r] = await as(null, "system", (tx) => tx.unsafe(`select count(*)::int as n from ${SA}."${t}"`));
      expect([t, r!.n]).toEqual([t, 0]);
    }
  });

  it("refuses to add a row to another company", async () => {
    await expect(as(SA, "system", (tx) => tx.unsafe(`insert into ${SB}.people (name, email) values ('Mole', 'mole@b.example')`))).rejects.toThrow(/row-level security/);
  });

  it("can't change or delete another company's rows, its settings or its sheets", async () => {
    expect((await as(SA, "system", (tx) => tx.unsafe(`update ${SB}.people set name = 'Hacked'`))).count).toBe(0);
    expect((await as(SA, "system", (tx) => tx.unsafe(`delete from ${SB}.sessions`))).count).toBe(0);
    expect((await as(SA, "system", (tx) => tx.unsafe(`update ${SB}.company set name = 'Hacked', currency = 'XXX', setup_done_at = now()`))).count).toBe(0);
    expect((await as(SA, "system", (tx) => tx.unsafe(`update ${SB}.spend__expenses set what = 'Hacked'`))).count).toBe(0);
    expect((await as(SA, "system", (tx) => tx.unsafe(`delete from ${SB}.spend__expenses`))).count).toBe(0);
  });
});

describe("a person sees and changes only their part", () => {
  const SHEETS = ["expenses", "trips", "legs", "cards", "charges"];
  const ids = (rows: { __id: string }[]) => rows.map((r) => r.__id).sort();

  it("raw SQL gives each person exactly the rows the kernel gives them, sheet by sheet", async () => {
    for (const n of Object.keys(ID) as Name[])
      for (const sheet of SHEETS) {
        const kernel = (await asPerson(owner, A, ID[n], NOW, (call) => listRows(call, "spend", sheet))).map((r) => r.id).sort();
        const raw = ids(await as(SA, ID[n], (tx) => tx.unsafe<{ __id: string }[]>(`select __id from ${SA}.spend__${sheet}`)));
        expect([n, sheet, raw]).toEqual([n, sheet, kernel]);
      }
  });

  it("own, team, all, lines with their document, and one link away", async () => {
    const what = (n: Name, sheet: string, col: string) =>
      as(SA, ID[n], (tx) => tx.unsafe(`select "${col}" as v from ${SA}.spend__${sheet}`)).then((rs) => rs.map((r) => r.v as string).sort());
    expect(await what("maya", "expenses", "what")).toEqual(["maya lunch"]);
    expect(await what("priya", "expenses", "what")).toEqual(["maya lunch", "omar lunch", "priya lunch"]);
    expect(await what("ada", "expenses", "what")).toEqual(["maya lunch", "omar lunch", "priya lunch", "rita lunch"]);
    expect(await what("omar", "legs", "leg")).toEqual(["omar leg"]);
    expect(await what("maya", "charges", "what")).toEqual(["Taxi"]);
    expect(await what("omar", "charges", "what")).toEqual([]);
  });

  it("no person set sees no sheet rows; the system sees them all", async () => {
    const count = (person: string | null) => as(SA, person, (tx) => tx.unsafe(`select count(*)::int as n from ${SA}.spend__expenses`)).then((r) => r[0]!.n);
    expect(await count(null)).toBe(0);
    expect(await count("not-a-person")).toBe(0);
    expect(await count("system")).toBe(4);
  });

  it("can't change, delete or add rows outside their part, even with raw SQL", async () => {
    const maya = (q: string, p: unknown[] = []) => as(SA, ID.maya, (tx) => tx.unsafe(q, p as never[]));
    expect((await maya(`update ${SA}.spend__expenses set what = 'Hacked' where who <> $1`, [ID.maya])).count).toBe(0);
    expect((await maya(`delete from ${SA}.spend__expenses where who <> $1`, [ID.maya])).count).toBe(0);
    expect((await maya(`update ${SA}.spend__expenses set what = 'Mine' where who = $1`, [ID.maya])).count).toBe(1);
    await expect(maya(`insert into ${SA}.spend__expenses (__version, what, who) values (1, 'For Omar', $1)`, [ID.omar])).rejects.toThrow(/row-level security/);
    await expect(maya(`update ${SA}.spend__expenses set who = $1`, [ID.omar])).rejects.toThrow(/row-level security/);
    const [trip] = await owner.unsafe(`select __id from ${SA}.spend__trips where who = $1`, [ID.omar]);
    await expect(maya(`insert into ${SA}.spend__legs (__version, __parent, leg) values (1, $1, 'Sneaky')`, [trip!.__id])).rejects.toThrow(/row-level security/);
  });

  it("the helpers the rules use don't read another company's rows", async () => {
    const [r] = await as(SB, "system", (tx) => tx.unsafe(`select ${SA}.fw_hop('spend__cards', 'holder', (select __id from ${SA}.spend__cards limit 1)) as v`));
    expect(r!.v).toBeNull();
  });
});

describe("the kernel, connected as the app's role", () => {
  it("adds, changes, reads, deletes and undoes as before, inside the person's part", async () => {
    const run = (n: Name, ops: Op[]) => write(app, ctx(n), ops);
    const w = await run("maya", [add("trips", { place: "Lisbon" })]);
    const trip = w.rows[0]!;
    await run("maya", [add("legs", { leg: "There" }, trip), { kind: "change", app: "spend", sheet: "trips", row: trip, values: { place: "Porto" } }]);
    const seen = await asPerson(app, A, ID.maya, NOW, (call) => listRows(call, "spend", "legs"));
    expect(seen.map((r) => r.data.leg).sort()).toEqual(["There", "maya leg"]);
    await expect(run("omar", [{ kind: "change", app: "spend", sheet: "trips", row: trip, values: { place: "Mine" } }])).rejects.toThrow("doesn't exist");
    const gone = await run("maya", [{ kind: "delete", app: "spend", sheet: "trips", row: trip }]);
    expect(gone.changes.map((c) => c.sheet).sort()).toEqual(["legs", "trips"]);
    await undo(app, ctx("maya"), gone.changeSet);
    expect((await owner.unsafe(`select place from ${SA}.spend__trips where __id = $1`, [trip]))[0]!.place).toBe("Porto");
  });

  it("finance works on everyone's rows", async () => {
    const [omar] = await owner.unsafe(`select __id from ${SA}.spend__expenses where who = $1`, [ID.omar]);
    await write(app, ctx("ada"), [{ kind: "change", app: "spend", sheet: "expenses", row: omar!.__id, values: { amount: 1_200 } }]);
    expect(Number((await owner.unsafe(`select amount from ${SA}.spend__expenses where __id = $1`, [omar!.__id]))[0]!.amount)).toBe(1_200);
  });
});

describe("the record stays as written", () => {
  const denied = (q: string) => expect(as(SA, "system", (tx) => tx.unsafe(q))).rejects.toThrow(/permission denied/);

  it("keeps change sets, app versions and the Audit log's events as written", async () => {
    const kept: Record<string, string> = {
      change_sets: "way",
      changes: "op",
      events: "event",
      notes: "text",
      ai_calls: "prompt",
      app_versions: "file",
      rule_runs: "did",
      app_changes: "app",
      ontology_versions: "input_hash",
    };
    for (const [t, col] of Object.entries(kept)) {
      await denied(`update ${SA}.${t} set ${col} = ${col}`);
      await denied(`delete from ${SA}.${t}`);
    }
    await denied(`update ${SA}.customize_suggestions set items = '[]'`);
    await denied(`update ${SA}.company_rules set rules = '[]'`);
    await denied(`delete from ${SA}.company_rules`);
    await denied(`delete from ${SA}.__tables`);
  });

  // From Bike 1's tests/tenancy.sql.test.ts (G6).
  it("keeps tutorials as written (0.4)", async () => {
    await denied(`update ${SA}.tutorials set page = '{}'`);
    await denied(`delete from ${SA}.tutorials`);
  });

  it("lets the app add jobs and mark them, but not change what a job does or remove one", async () => {
    await denied(`update ${SA}.jobs set payload = '{}'`);
    await denied(`update ${SA}.jobs set kind = 'x'`);
    await denied(`delete from ${SA}.jobs`);
    expect((await as(SA, "system", (tx) => tx.unsafe(`update ${SA}.jobs set status = 'done'`))).count).toBe(1);
    await expect(as(SA, "system", (tx) => tx.unsafe(`insert into ${SB}.jobs (kind, payload, created_at) values ('design', '{}', now())`))).rejects.toThrow(/row-level security/);
  });

  it("can't switch row security off", async () => {
    await expect(as(SA, "system", (tx) => tx.unsafe(`alter table ${SA}.people disable row level security`))).rejects.toThrow(/must be owner/);
    await expect(as(SA, "system", (tx) => tx.unsafe(`set local row_security = off; select * from ${SA}.people`).simple())).rejects.toThrow(/row-level security/);
    await expect(as(SA, "system", (tx) => tx.unsafe(`set local role "${decodeURIComponent(new URL(process.env.FREEWHEEL_TEST_DATABASE_URL!).username)}"`).simple())).rejects.toThrow(/permission denied/);
    await expect(as(SA, "system", (tx) => tx.unsafe(`drop policy fw_company on ${SA}.people`))).rejects.toThrow(/must be owner/);
  });
});

describe("chats are private to their author", () => {
  it.each(["chats", "messages", "plans"])("%s: the author sees their own; another person, no one and the other company see nothing", async (t) => {
    const count = (schema: string | null, person: string | null) => as(schema, person, (tx) => tx.unsafe(`select count(*)::int as n from ${SA}.${t}`)).then((r) => r[0]!.n);
    expect(await count(SA, ID.ada)).toBe(1);
    expect(await count(SA, ID.maya)).toBe(0);
    expect(await count(SA, null)).toBe(0);
    expect(await count(null, ID.ada)).toBe(0);
    expect(await count(SB, B_ADMIN)).toBe(0);
  });

  it("refuses a chat written for someone else, and a message on someone else's chat", async () => {
    await expect(as(SA, ID.maya, (tx) => tx.unsafe(`insert into ${SA}.chats (author, kind, created_at, updated_at) values ($1, 'capability', now(), now())`, [ID.ada]))).rejects.toThrow(/row-level security/);
    const [chat] = await owner.unsafe(`select id from ${SA}.chats`);
    await expect(as(SA, ID.maya, (tx) => tx.unsafe(`insert into ${SA}.messages (chat, from_, text, at) values ($1, 'person', 'Hi', now())`, [chat!.id]))).rejects.toThrow(/row-level security/);
  });
});
