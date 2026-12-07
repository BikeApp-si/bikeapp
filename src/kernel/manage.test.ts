import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { sheetView } from "../web/pages/sheet.ts";
import { installApp, setupCompany } from "./company.ts";
import { deleteApp, deleteImpact } from "./delete-app.ts";
import { deletePreview } from "./delete-preview.ts";
import { eventsOf } from "./events.ts";
import { exportApp } from "./export.ts";
import { namesFor } from "./names.ts";
import { appsFor, asPerson, findRow, listRows } from "./reads.ts";
import { saveUpload } from "./uploads.ts";
import { undo, write, type Ctx } from "./write.ts";

// An app's Data tab, its export and what deleting rows takes with them, from Bike 1's server/kernel/manage.test.ts.
// Contracts with contacts; managers see all, owners their own contracts. In Freewheel the app's sheets and counts
// are the Data tab's (sheetView). A deleted app is gone from the kernel's apps, so reading its rows by its key is
// refused as an app that no longer exists (Bike 1 answered with no rows).

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
afterAll(() => sql.end());
const C = "t-manage";
const NOW = new Date("2026-08-12T15:00:00Z");
const ID = {
  ada: "00000000-0000-4000-8000-0000000a0001",
  rita: "00000000-0000-4000-8000-0000000a0002",
  priya: "00000000-0000-4000-8000-0000000a0003",
  maya: "00000000-0000-4000-8000-0000000a0004",
};
type Who = keyof typeof ID;
const ctx = (n: Who): Ctx => ({ company: C, person: ID[n], way: "screen", today: "2026-08-12", now: NOW });
const read = <T,>(n: Who, fn: Parameters<typeof asPerson<T>>[4]) => asPerson<T>(sql, C, ID[n], NOW, fn);

function file(manager: string): CapabilityFile {
  return {
    name: "Customer contracts",
    icon: "file-pen-line",
    sheets: [
      {
        id: "contracts",
        name: "Contracts",
        kind: "list",
        titleColumn: "customer",
        row: { one: "contract", many: "contracts" },
        columns: [
          { id: "customer", name: "Customer", type: "text", required: true },
          { id: "value", name: "Value a year", type: "money" },
          { id: "owner", name: "Owner", type: "person" },
          { id: "signed", name: "Signed contract", type: "file" },
        ],
      },
      {
        id: "contacts",
        name: "Contacts",
        kind: "list",
        titleColumn: "name",
        row: { one: "contact", many: "contacts" },
        columns: [
          { id: "contract", name: "Contract", type: "link", link: { sheet: "contracts" }, required: true },
          { id: "name", name: "Name", type: "text", required: true },
        ],
      },
    ],
    roles: [
      { id: "managers", name: "Contract managers", members: { kind: "people", people: [manager] }, can: ["see", "add", "edit", "delete"], scope: "all" },
      {
        id: "owners",
        name: "Contract owners",
        members: { kind: "column", sheet: "contracts", column: "owner" },
        can: ["see"],
        sheets: ["contracts"],
        scope: "own",
        scopeColumns: { contracts: { column: "owner" } },
      },
    ],
    rules: [],
    later: [],
  };
}

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists "${schemaFor(C)}" cascade`);
  await setupCompany(sql, C, [
    { id: ID.ada, name: "Ada Admin", email: "ada@example.com", admin: true },
    { id: ID.rita, name: "Rita Gomez", email: "rita@example.com" },
    { id: ID.priya, name: "Priya Shah", email: "priya@example.com" },
    { id: ID.maya, name: "Maya Chen", email: "maya@example.com" },
  ]);
  await installApp(sql, C, { key: "contracts", id: "contracts", file: file(ID.ada) });
  await installApp(sql, C, { key: "other", id: "other", file: { ...file(ID.ada), name: "Other" } });
  const signed = await sql.begin((tx) => saveUpload(tx, { company: C, person: ID.ada, now: NOW }, { name: "Kova-MSA-2026.pdf", body: new TextEncoder().encode("%PDF-1.7") }));
  const add = async (values: Record<string, unknown>, sheet = "contracts") => (await write(sql, ctx("ada"), [{ kind: "add", app: "contracts", sheet, values }])).rows[0]!;
  const kova = await add({ customer: "Kova", value: 1_080_000, owner: ID.rita, signed: signed.id });
  const north = await add({ customer: "Northwind, Inc", value: 3_840_000, owner: ID.priya });
  await add({ contract: kova, name: "Jun Park" }, "contacts");
  await add({ contract: north, name: "=SUM(A1)" }, "contacts");
});

describe("capability view", () => {
  it("shows the sheets the person can see, with counts and names", async () => {
    const ada = await read("ada", (call) => sheetView(call, "contracts"));
    expect(ada.tabs.map((t) => [t.name, t.count])).toEqual([["Contracts", 2], ["Contacts", 2]]);
    expect([ada.canAdd, ada.sheet.addAction ?? `New ${ada.rowOne}`]).toEqual([true, "New contract"]);
    const rita = await read("rita", (call) => sheetView(call, "contracts"));
    expect(rita.tabs.map((t) => [t.name, t.count])).toEqual([["Contracts", 1]]);
    expect(rita.canAdd).toBe(false);
    await expect(read("maya", (call) => sheetView(call, "contracts"))).rejects.toThrow(/can't see it/);
  });

  it("names linked rows and files", async () => {
    const names = await read("ada", async (call) => {
      const app = call.setup.apps.find((a) => a.key === "contracts")!;
      const out: Record<string, string[]> = {};
      for (const sheet of app.file.sheets) {
        const rows = await listRows(call, "contracts", sheet.id);
        const n = await namesFor(call, app, sheet);
        await n.load(rows);
        const col = sheet.columns.find((c) => c.type === "link" || c.type === "file")!;
        out[sheet.id] = rows.map((r) => r.data[col.id]).filter((v): v is string => typeof v === "string").map((v) => (col.type === "link" ? n.names.row(v) : n.names.file(v))!);
      }
      return out;
    });
    expect(names.contacts!.sort()).toEqual(["Kova", "Northwind, Inc"]);
    expect(names.contracts).toEqual(["Kova-MSA-2026.pdf"]);
  });
});

describe("export", () => {
  it("zips one CSV per sheet, with names in place of ids", async () => {
    const out = await read("ada", (call) => exportApp(call, "contracts"));
    expect(out).toMatchObject({ name: "customer-contracts.zip", mime: "application/zip" });
    const files = unzipSync(out.body);
    expect(Object.keys(files)).toEqual(["customer-contracts-contracts.csv", "customer-contracts-contacts.csv"]);
    expect(strFromU8(files["customer-contracts-contracts.csv"]!).trim().split(/\r?\n/)).toEqual([
      "Customer,Value a year,Owner,Signed contract",
      "Kova,\"$10,800\",Rita Gomez,Kova-MSA-2026.pdf",
      "\"Northwind, Inc\",\"$38,400\",Priya Shah,",
    ]);
    // A value a spreadsheet would run as a formula is written as text.
    expect(strFromU8(files["customer-contracts-contacts.csv"]!)).toContain("\"Northwind, Inc\",'=SUM(A1)");
    const [e] = await eventsOf(sql, C, { event: ["data.exported"] });
    expect(e).toMatchObject({ who: ID.ada, details: { sheets: ["Contracts", "Contacts"], rows: 4 } });
  });

  it("exports only what the person can see, as one CSV", async () => {
    const out = await read("rita", (call) => exportApp(call, "contracts"));
    expect(out.name).toBe("customer-contracts-contracts.csv");
    expect(new TextDecoder().decode(out.body).trim().split(/\r?\n/)).toHaveLength(2);
    await expect(read("maya", (call) => exportApp(call, "contracts"))).rejects.toThrow(/can't see it/);
  });
});

describe("before deleting rows (7e)", () => {
  it("names the rows and counts what goes with them", async () => {
    const contracts = await read("ada", (call) => listRows(call, "contracts", "contracts"));
    const preview = await deletePreview(sql, ctx("ada"), contracts.map((r) => r.id));
    expect(preview.rows.map((r) => r.title)).toEqual(["Kova", "Northwind, Inc"]);
    expect(preview.alsoDeleted).toEqual([{ one: "contact", many: "contacts", count: 2 }]);
    expect((await read("ada", (call) => listRows(call, "contracts", "contracts"))).length).toBe(2); // nothing kept
    await expect(deletePreview(sql, ctx("rita"), [contracts[0]!.id])).rejects.toThrow(/can't do that/);
  });
});

describe("delete a capability", () => {
  it("says what goes: rows per sheet, files and who loses access", async () => {
    const impact = await read("ada", (call) => deleteImpact(call, "contracts"));
    expect(impact).toMatchObject({
      name: "Customer contracts",
      sheets: [{ name: "Contracts", count: 2 }, { name: "Contacts", count: 2 }],
      files: 1,
      connections: [{ direction: "into", app: "People", text: "People fills Owner" }],
      refused: null,
    });
    expect([...(impact.loseAccess as string[])].sort()).toEqual(["Priya Shah", "Rita Gomez"]);
    await expect(read("maya", (call) => deleteImpact(call, "contracts"))).rejects.toThrow(/Only admins/);
  });

  it("needs the name typed, then makes it and its rows invisible", async () => {
    const [kova] = await read("ada", (call) => listRows(call, "contracts", "contracts"));
    await expect(deleteApp(sql, ctx("ada"), "contracts", "customer contracts")).rejects.toThrow(/Type Customer contracts to confirm/);
    await deleteApp(sql, ctx("ada"), "contracts", " Customer contracts ");
    expect((await read("ada", (call) => appsFor(call))).map((x) => x.id)).toEqual(["other"]);
    await expect(read("ada", (call) => listRows(call, "contracts", "contracts"))).rejects.toThrow(/no longer exists/);
    await expect(read("ada", (call) => findRow(call, kova!.id, call.setup.apps))).rejects.toThrow(/can't see it/);
    // On record, with its rows and files counted; not undone.
    const [e] = await eventsOf(sql, C, { event: ["capability.deleted"] });
    expect(e).toMatchObject({ who: ID.ada, app: "contracts", details: { name: "Customer contracts", contracts: 2, contacts: 2, files: 1 } });
    const [set] = await sql.unsafe<{ removed_by: string }[]>(`select removed_by::text from "${schemaFor(C)}".apps where id = 'contracts'`);
    await expect(undo(sql, ctx("ada"), set!.removed_by)).rejects.toThrow("Deleting an app can't be undone.");
  });
});
