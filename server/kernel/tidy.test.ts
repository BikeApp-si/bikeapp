import { beforeAll, describe, expect, it } from "vitest";
import { kernelWorkspace } from "@/tests/kernel";
import { listAudit } from "./audit";
import { createRow, getRow, importRows, listRows } from "./rows";
import type { CapabilityFile } from "./schema/file";
import { findDuplicates, findGaps, mergeRows, previewMerge } from "./tidy";

// Duplicates and gaps (0.7, S4): found by the kernel for admins; a merge is previewed, then moves every link and line
// to the row kept, fills its empty questions, deletes the other, and records it once.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let crm: string;
let other: string;
const id: Record<string, string> = {};

const file = (): CapabilityFile => ({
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
        { id: "email", name: "Email", type: "email" },
        { id: "phone", name: "Phone", type: "phone" },
        { id: "city", name: "City", type: "text", required: true },
        { id: "billed", name: "Billed", type: "computed", result: "money", expr: { sumOf: { sheet: "jobs", column: "amount", by: "client" } } },
      ],
    },
    {
      id: "jobs",
      name: "Jobs",
      kind: "list",
      titleColumn: "what",
      columns: [
        { id: "what", name: "Job", type: "text", required: true },
        { id: "client", name: "Client", type: "link", link: { sheet: "clients" } },
        { id: "amount", name: "Amount", type: "money" },
      ],
    },
  ],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add", "edit"], scope: "all" }],
  rules: [],
  later: [],
});

const notes = (): CapabilityFile => ({
  name: "Visits",
  icon: "map-pin",
  sheets: [{ id: "visits", name: "Visits", kind: "list", titleColumn: "what", columns: [{ id: "what", name: "Visit", type: "text", required: true }, { id: "client", name: "Client", type: "link", link: { capability: crm, sheet: "clients" } }] }],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules: [],
  later: [],
});

beforeAll(async () => {
  k = await kernelWorkspace();
  crm = await k.create(file());
  other = await k.create(notes());
  const add = (values: Record<string, unknown>) => k.as("ada", (tx, c) => createRow(tx, c, crm, "clients", { values })).then((r) => r.id);
  id.kaveri = await add({ name: "Kaveri Foods", email: "accounts@kaveri.in", city: "Mysuru" });
  id.kaveri2 = await add({ name: "kaveri foods.", phone: "+91 98450 12345", city: "Mysore" });
  id.asha = await add({ name: "Asha Traders", phone: "98450-12345 ", city: "Bengaluru" });
  id.lotus = await add({ name: "Lotus Labs", email: "ACCOUNTS@KAVERI.IN", city: "Pune" });
  // An import with a gap: the city left empty, waiting on someone to fill it.
  await k.as("ada", (tx, c) => importRows(tx, c, crm, "clients", [], { source: "clients.csv", gaps: { rows: [{ values: { name: "Neel Bakers" }, missing: ["city"] }], personId: k.id.ada, label: "Fill in the city" } }));
  for (const [what, client, amount] of [["Website", id.kaveri, 50000_00], ["Menu cards", id.kaveri2, 12000_00], ["Signs", id.kaveri2, 8000_00]] as const)
    await k.as("ada", (tx, c) => createRow(tx, c, crm, "jobs", { values: { what, client, amount } }));
  await k.as("ada", (tx, c) => createRow(tx, c, other, "visits", { values: { what: "First visit", client: id.kaveri2 } }));
});

describe("finding them", () => {
  it("lists rows with the same name, email or phone written any way, each pair once", async () => {
    const found = await k.as("ada", (tx, c) => findDuplicates(tx, c, crm));
    expect(found.map((g) => [g.why, g.rows.map((r) => r.title)])).toEqual([
      ["the same Name", ["Kaveri Foods", "kaveri foods."]],
      ["the same Email", ["Kaveri Foods", "Lotus Labs"]],
      ["the same Phone", ["kaveri foods.", "Asha Traders"]],
    ]);
  });

  it("lists rows with a required question left empty", async () => {
    expect(await k.as("ada", (tx, c) => findGaps(tx, c, crm))).toMatchObject([{ sheet: "Clients", column: "City", rows: [{ title: "Neel Bakers" }] }]);
  });

  it("is for admins only", async () => {
    await expect(k.as("maya", (tx, c) => findDuplicates(tx, c, crm))).rejects.toThrow();
    await expect(k.as("maya", (tx, c) => findGaps(tx, c, crm))).rejects.toThrow();
    await expect(k.as("maya", (tx, c) => previewMerge(tx, c, id.kaveri!, id.kaveri2!))).rejects.toThrow();
    await expect(k.as("maya", (tx, c) => mergeRows(tx, c, id.kaveri!, id.kaveri2!))).rejects.toThrow();
  });
});

describe("a merge", () => {
  it("is shown first: the links that move, in any app, what fills the kept row, and what differs", async () => {
    const p = await k.as("ada", (tx, c) => previewMerge(tx, c, id.kaveri!, id.kaveri2!));
    expect(p).toEqual({
      keep: { id: id.kaveri, title: "Kaveri Foods" },
      drop: { id: id.kaveri2, title: "kaveri foods." },
      sheet: "Clients",
      moves: [
        { where: "Jobs › Client", count: 2 },
        { where: "Visits › Visits › Client", count: 1 },
      ],
      lines: 0,
      fills: [{ column: "Phone", value: "+91 98450 12345" }],
      differs: [
        { column: "Name", keep: "Kaveri Foods", drop: "kaveri foods." },
        { column: "City", keep: "Mysuru", drop: "Mysore" },
      ],
    });
    expect((await k.as("ada", (tx, c) => getRow(tx, c, id.kaveri2!))).data.name).toBe("kaveri foods.");
  });

  it("moves every link to the row kept, fills its empty questions, totals follow, and the other row goes", async () => {
    await k.as("ada", (tx, c) => mergeRows(tx, c, id.kaveri!, id.kaveri2!));
    const kept = await k.as("ada", (tx, c) => getRow(tx, c, id.kaveri!));
    expect(kept.data).toMatchObject({ name: "Kaveri Foods", city: "Mysuru", phone: "+91 98450 12345", billed: 70000_00 });
    const jobs = await k.as("ada", (tx, c) => listRows(tx, c, crm, "jobs"));
    expect(jobs.map((r) => r.data.client)).toEqual([id.kaveri, id.kaveri, id.kaveri]);
    const visits = await k.as("ada", (tx, c) => listRows(tx, c, other, "visits"));
    expect(visits[0]!.data.client).toBe(id.kaveri);
    await expect(k.as("ada", (tx, c) => getRow(tx, c, id.kaveri2!))).rejects.toThrow();
    const entry = (await k.as("ada", (tx, c) => listAudit(tx, c, {}))).entries.find((e) => e.event === "rows.merged")!;
    expect(entry.details).toMatchObject({ sheet: "Clients", kept: "Kaveri Foods", merged: "kaveri foods.", moved: 3, filled: ["Phone"], was: { Name: "kaveri foods.", Phone: "+91 98450 12345", City: "Mysore" } });
    expect((await k.as("ada", (tx, c) => findDuplicates(tx, c, crm))).map((g) => g.why)).toEqual(["the same Email", "the same Phone"]);
  });

  it("is refused across sheets and for the same row", async () => {
    const job = (await k.as("ada", (tx, c) => listRows(tx, c, crm, "jobs")))[0]!.id;
    await expect(k.as("ada", (tx, c) => mergeRows(tx, c, id.asha!, job))).rejects.toThrow("Only two rows of the same sheet can be merged.");
    await expect(k.as("ada", (tx, c) => mergeRows(tx, c, id.asha!, id.asha!))).rejects.toThrow("Pick two different rows to merge.");
  });
});
