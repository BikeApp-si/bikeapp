import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CapabilityFile } from "../appfile/file.ts";
import { connect } from "../db.ts";
import { schemaFor } from "../tables/apply.ts";
import { standInClamd } from "../../test/clamd-stand-in.ts";
import { installApp, setupCompany } from "./company.ts";
import { asPerson } from "./reads.ts";
import { openOwnUpload, openUpload, saveUpload } from "./uploads.ts";
import { write } from "./write.ts";

// Bike 1's server/kernel/uploads.test.ts: files kept in storage (on disk here, FILES_DIR), named in the company's
// uploads; a row's file question holds one, and it opens for whoever can see that row. The virus check runs against a
// stand-in for ClamAV's daemon (test/clamd-stand-in.ts), as Bike 1's runs against its in-memory scanner.

const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const CO = "t-uploads";
const ID = {
  ada: "00000000-0000-4000-8000-0000000000e1",
  rita: "00000000-0000-4000-8000-0000000000e2",
  priya: "00000000-0000-4000-8000-0000000000e3",
  maya: "00000000-0000-4000-8000-0000000000e4",
  omar: "00000000-0000-4000-8000-0000000000e5",
};
type Who = keyof typeof ID;
const NOW = new Date("2026-08-12T15:00:00Z");
const as = (n: Who) => ({ company: CO, person: ID[n], now: NOW });
const read = <T,>(n: Who, fn: Parameters<typeof asPerson<T>>[4]) => asPerson<T>(sql, CO, ID[n], NOW, fn);
const save = (n: Who, name: string, body: Uint8Array) => sql.begin((tx) => saveUpload(tx, as(n), { name, body }));
const count = async () => (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from "${schemaFor(CO)}".uploads`))[0]!.n;
const pdf = new TextEncoder().encode("%PDF-1.7 signed");

function file(manager: string): CapabilityFile {
  return {
    name: "Contracts",
    icon: "file-pen-line",
    sheets: [
      {
        id: "contracts",
        name: "Contracts",
        kind: "list",
        titleColumn: "customer",
        columns: [
          { id: "customer", name: "Customer", type: "text", required: true },
          { id: "owner", name: "Owner", type: "person" },
          { id: "signed", name: "Signed contract", type: "file" },
        ],
      },
    ],
    roles: [
      { id: "managers", name: "Managers", members: { kind: "people", people: [manager] }, can: ["see", "add", "edit"], scope: "all" },
      { id: "owners", name: "Owners", members: { kind: "column", sheet: "contracts", column: "owner" }, can: ["see"], scope: "own", scopeColumns: { contracts: { column: "owner" } } },
    ],
    rules: [],
    later: [],
  };
}

let stand: Awaited<ReturnType<typeof standInClamd>>;
const env = { ...process.env };
beforeAll(async () => {
  stand = await standInClamd();
  Object.assign(process.env, { CLAMD_HOST: "127.0.0.1", CLAMD_PORT: String(stand.port) });
  await sql.unsafe(`drop schema if exists "${schemaFor(CO)}" cascade`);
  await setupCompany(sql, CO, [
    { id: ID.ada, name: "Ada Admin", email: "ada@k.example", admin: true },
    { id: ID.rita, name: "Rita Gomez", email: "rita@k.example" },
    { id: ID.priya, name: "Priya Shah", email: "priya@k.example" },
    { id: ID.maya, name: "Maya Chen", email: "maya@k.example" },
    { id: ID.omar, name: "Omar Ali", email: "omar@k.example" },
  ]);
  await installApp(sql, CO, { key: "contracts", id: "contracts", file: file(ID.ada) });
});
afterAll(async () => {
  process.env = { ...env };
  await stand.close();
  await sql.end();
});

describe("uploads", () => {
  it("keeps the file and opens it for whoever can see the row that holds it", async () => {
    const up = await save("ada", "Kova-MSA-2026.pdf", pdf);
    await write(sql, { ...as("ada"), way: "screen", today: "2026-08-12" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Kova", owner: ID.rita, signed: up.id } }]);
    const opened = await read("rita", (call) => openUpload(call, up.id));
    expect(opened.name).toBe("Kova-MSA-2026.pdf");
    expect(opened.mime).toBe("application/pdf");
    expect(new TextDecoder().decode(opened.body)).toBe("%PDF-1.7 signed");
    await expect(read("priya", (call) => openUpload(call, up.id))).rejects.toThrow(/can't see it/);
    await expect(read("priya", (call) => openUpload(call, "not-an-id"))).rejects.toThrow(/can't see it/);
  });

  it("opens a file not yet in a row only for the person who uploaded it", async () => {
    const up = await save("maya", "receipt.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]));
    expect((await read("maya", (call) => openUpload(call, up.id))).mime).toBe("image/png");
    expect((await sql.begin((tx) => openOwnUpload(tx, as("maya"), up.id))).mime).toBe("image/png");
    await expect(read("omar", (call) => openUpload(call, up.id))).rejects.toThrow(/can't see it/);
    await expect(sql.begin((tx) => openOwnUpload(tx, as("omar"), up.id))).rejects.toThrow(/can't see it/);
  });

  it("refuses files that aren't allowed, and files over 25 MB", async () => {
    await expect(save("ada", "run.exe", pdf)).rejects.toThrow(/PDF, Word, Markdown, Excel, CSV, zip, PNG and JPG/);
    await expect(save("ada", "big.pdf", new Uint8Array(25 * 1024 * 1024 + 1))).rejects.toThrow(/over 25 MB/);
  });

  it("refuses a file that isn't what its name says, and one with a virus; neither is kept (M9)", async () => {
    const before = await count();
    await expect(save("ada", "invoice.pdf", new TextEncoder().encode("MZ this is a program"))).rejects.toThrow("That file isn't the kind its name says.");
    await expect(save("ada", "photo.jpg", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).rejects.toThrow("That file isn't the kind its name says.");
    await expect(save("ada", "list.csv", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]))).rejects.toThrow("That file isn't the kind its name says.");
    // EICAR, the standard harmless test file every scanner reports as a virus, inside a CSV.
    const eicar = new TextEncoder().encode("Name\nX5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*\n");
    await expect(save("ada", "list.csv", eicar)).rejects.toThrow("That file didn't pass the virus check, so it wasn't added.");
    expect(await count()).toBe(before);
    // A CSV exported in Windows-1252 is still text.
    await save("ada", "café.csv", new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x0a]));
  });
});

describe("uploads without a scanner", () => {
  it("keep a file without saying anything about scanning, and refuse when the scanner set can't be reached", async () => {
    delete process.env.CLAMD_HOST;
    await save("ada", "notes.csv", new TextEncoder().encode("a,b\n"));
    Object.assign(process.env, { CLAMD_HOST: "127.0.0.1", CLAMD_PORT: "3999" });
    await expect(save("ada", "notes.csv", new TextEncoder().encode("a,b\n"))).rejects.toThrow("Bike couldn't check that file for viruses just now. Try again in a minute.");
    process.env.CLAMD_PORT = String(stand.port);
  });

  it("put in a row only by someone who may open them", async () => {
    const mine = await save("maya", "receipt.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]));
    await expect(write(sql, { ...as("ada"), way: "screen", today: "2026-08-12" }, [{ kind: "add", app: "contracts", sheet: "contracts", values: { customer: "Taken", signed: mine.id } }])).rejects.toThrow(
      "Signed contract must be a file you can open.",
    );
  });
});
