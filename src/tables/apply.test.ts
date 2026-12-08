import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { corpus, parse } from "../../test/corpus.ts";
import { applyApps, schemaFor } from "./apply.ts";
import type { App } from "./compile.ts";

const sql = postgres(process.env.FREEWHEEL_TEST_DATABASE_URL!, { onnotice: () => {} });
const fresh = async (company: string) => sql.unsafe(`drop schema if exists ${schemaFor(company)} cascade`);
afterAll(() => sql.end());

const columns = async (schema: string, table: string) =>
  (await sql<{ column_name: string; data_type: string }[]>`select column_name, data_type from information_schema.columns where table_schema = ${schema} and table_name = ${table} order by ordinal_position`).map((r) => `${r.column_name} ${r.data_type}`);

describe("Bike 1's companies put into Postgres 17", () => {
  for (const c of corpus()) {
    it(`${c.company}: every app's tables are created`, async () => {
      await fresh(`t-${c.company}`);
      const apps = c.apps.map(parse);
      await applyApps(sql, `t-${c.company}`, apps);
      const [row] = await sql<{ n: number }[]>`select count(*)::int as n from information_schema.tables where table_schema = ${schemaFor(`t-${c.company}`)} and table_name like '%\\_\\_%' and table_name <> '__tables'`;
      expect(row?.n).toBe(apps.reduce((k, a) => k + a.file.sheets.length, 0));
    });
  }

  it("Fernwood's time-off requests are a real table, typed", async () => {
    expect(await columns("co_t_fernwood", "time_off__requests")).toEqual(expect.arrayContaining(["who uuid", "type text", "from date", "to date", "days numeric", "status text"]));
  });
});

describe("what the database keeps", () => {
  const S = "co_t_keeps";
  const app: App = {
    key: "crm",
    id: "crm",
    file: {
      name: "CRM",
      icon: "x",
      roles: [],
      rules: [],
      later: [],
      sheets: [
        {
          id: "deals",
          name: "Deals",
          kind: "document",
          titleColumn: "name",
          columns: [
            { id: "name", name: "Name", type: "text" },
            { id: "email", name: "Email", type: "email", unique: true },
            { id: "kind", name: "Kind", type: "choice", options: [{ id: "new", name: "New" }] },
          ],
        },
        { id: "lines", name: "Lines", kind: "lines", parentSheet: "deals", titleColumn: "item", columns: [{ id: "item", name: "Item", type: "text" }] },
        { id: "moves", name: "Moves", kind: "ledger", titleColumn: "n", ledger: { account: "n", amount: "n", balance: "n", reverses: "n" }, columns: [{ id: "n", name: "N", type: "number" }] },
      ],
    } as CapabilityFile,
  };
  let deal: string;
  beforeAll(async () => {
    await fresh("t-keeps");
    await applyApps(sql, "t-keeps", [app]);
    deal = (await sql.unsafe(`insert into ${S}.crm__deals (__version, name, email, kind) values (1, 'Acme', 'Ann@Acme.com', 'new') returning __id`))[0]!.__id;
  });

  it("refuses a value that isn't one of a choice's options", async () => {
    await expect(sql.unsafe(`insert into ${S}.crm__deals (__version, kind) values (1, 'old')`)).rejects.toThrow(/crm__deals_kind_allowed/);
  });

  it("refuses a second row with the same unique value, case and spaces aside", async () => {
    await expect(sql.unsafe(`insert into ${S}.crm__deals (__version, email) values (1, ' ann@acme.COM ')`)).rejects.toThrow(/unique/);
  });

  it("takes a document's lines with it when it goes", async () => {
    await sql.unsafe(`insert into ${S}.crm__lines (__version, __parent, item) values (1, $1, 'Seat')`, [deal]);
    await sql.unsafe(`delete from ${S}.crm__deals where __id = $1`, [deal]);
    expect((await sql.unsafe(`select count(*)::int as n from ${S}.crm__lines`))[0]!.n).toBe(0);
  });

  it("only adds to a ledger: an entry is never changed or deleted", async () => {
    await sql.unsafe(`insert into ${S}.crm__moves (__version, n) values (1, 5)`);
    await expect(sql.unsafe(`update ${S}.crm__moves set n = 6`)).rejects.toThrow("Entries are only added; a wrong one is reversed.");
    await expect(sql.unsafe(`delete from ${S}.crm__moves`)).rejects.toThrow("Entries are only added");
  });

  it("applies a new version as a change: a new question becomes a column, and nothing is lost", async () => {
    const v2: App = structuredClone(app);
    v2.file.sheets[0]!.columns = [v2.file.sheets[0]!.columns[0]!, { id: "phone", name: "Phone", type: "phone" }];
    const r = await applyApps(sql, "t-keeps", [v2]);
    expect(r.kept).toEqual(["crm__deals.email", "crm__deals.kind"]);
    expect(await columns(S, "crm__deals")).toEqual(expect.arrayContaining(["email text", "kind text", "phone text"]));
  });

  it("changes all or nothing: a refused change leaves the tables as they were", async () => {
    const bad: App = structuredClone(app);
    bad.file.sheets[0]!.columns.push({ id: "extra", name: "Extra", type: "text" });
    bad.file.sheets[0]!.columns[0] = { id: "name", name: "Name", type: "number" };
    await expect(applyApps(sql, "t-keeps", [bad])).rejects.toThrow("moves its values");
    expect(await columns(S, "crm__deals")).not.toContain("extra text");
  });
});
