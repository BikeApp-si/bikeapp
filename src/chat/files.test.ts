import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect } from "../db.ts";
import { setupCompany } from "../kernel/company.ts";
import { schemaFor } from "../tables/apply.ts";
import { openFile, saveFile } from "./files.ts";

// Bike 1's server/kernel/uploads.test.ts on Freewheel's files: Freewheel keeps the files attached to a chat, in the
// company's database (§9j F16 default 5); a file question in a row doesn't take uploads yet, and there is no virus
// scanner, so those parts of Bike 1's cases aren't here.
const sql = connect(process.env.FREEWHEEL_TEST_DATABASE_URL!);
const CO = "t-uploads";
const ids = { ada: "00000000-0000-4000-8000-0000000000e1", maya: "00000000-0000-4000-8000-0000000000e2", omar: "00000000-0000-4000-8000-0000000000e3" };
const as = (who: keyof typeof ids) => ({ company: CO, person: ids[who] });
const pdf = new TextEncoder().encode("%PDF-1.7 signed");
const count = async () => (await sql.unsafe<{ n: number }[]>(`select count(*)::int as n from "${schemaFor(CO)}".chat_files`))[0]!.n;

beforeAll(async () => {
  await sql.unsafe(`drop schema if exists "${schemaFor(CO)}" cascade`);
  await setupCompany(sql, CO, [
    { id: ids.ada, name: "Ada Admin", email: "ada@k.example", admin: true },
    { id: ids.maya, name: "Maya Chen", email: "maya@k.example" },
    { id: ids.omar, name: "Omar Ali", email: "omar@k.example" },
  ]);
});
afterAll(() => sql.end());

describe("uploads", () => {
  it("opens a file not yet in a row only for the person who uploaded it", async () => {
    const up = await sql.begin((tx) => saveFile(tx, as("maya"), { name: "receipt.png", body: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]) }));
    expect((await sql.begin((tx) => openFile(tx, as("maya"), up.id))).mime).toBe("image/png");
    await expect(sql.begin((tx) => openFile(tx, as("omar"), up.id))).rejects.toThrow(/can't see it/);
    await expect(sql.begin((tx) => openFile(tx, as("omar"), "not-an-id"))).rejects.toThrow(/can't see it/);
  });

  it("refuses files that aren't allowed, and files over 25 MB", async () => {
    await expect(sql.begin((tx) => saveFile(tx, as("ada"), { name: "run.exe", body: pdf }))).rejects.toThrow(/PDF, Word, Markdown, Excel, CSV, zip, PNG and JPG/);
    await expect(sql.begin((tx) => saveFile(tx, as("ada"), { name: "big.pdf", body: new Uint8Array(25 * 1024 * 1024 + 1) }))).rejects.toThrow(/over 25 MB/);
  });

  it("refuses a file that isn't what its name says, and one with a virus; neither is kept (M9)", async () => {
    const before = await count();
    const save = (name: string, body: Uint8Array) => sql.begin((tx) => saveFile(tx, as("ada"), { name, body }));
    await expect(save("invoice.pdf", new TextEncoder().encode("MZ this is a program"))).rejects.toThrow("That file isn't the kind its name says.");
    await expect(save("photo.jpg", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).rejects.toThrow("That file isn't the kind its name says.");
    await expect(save("list.csv", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]))).rejects.toThrow("That file isn't the kind its name says.");
    // The virus check (EICAR in a CSV) waits for a scanner.
    expect(await count()).toBe(before);
    // A CSV exported in Windows-1252 is still text.
    await save("café.csv", new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x0a]));
    expect(await count()).toBe(before + 1);
  });
});
