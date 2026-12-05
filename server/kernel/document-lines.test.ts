import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { auditEntries } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { ordersFile, receiptsFile } from "./fixtures";
import { listRows, saveDocument } from "./rows";

// Lines in a record (0.7, S1): the record panel saves a document with its lines through saveDocument. Who may change
// the lines is who may change the document, checked by the kernel whatever the screen offers; one save is one entry.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let orders: string;

beforeAll(async () => {
  k = await kernelWorkspace();
  const receipts = await k.create(receiptsFile([k.id.ada]));
  const file = ordersFile(receipts, [k.id.ada]);
  file.sheets.find((s) => s.id === "orders")!.columns.push({ id: "by", name: "Requested by", type: "person", default: { kind: "creator" } });
  file.roles.push(
    { id: "viewers", name: "Viewers", members: { kind: "people", people: [k.id.priya] }, can: ["see"], scope: "all" },
    { id: "requesters", name: "Requesters", members: { kind: "people", people: [k.id.maya] }, can: ["see", "add", "edit"], scope: "own", sheets: ["orders", "lines"], scopeColumns: { orders: { column: "by" } } },
  );
  orders = await k.create(file);
});

const lines = (n: number) => Array.from({ length: n }, (_, i) => ({ values: { item: `Item ${i + 1}`, qty: i + 1, price: 1_000 } }));

describe("a document's lines, saved from the record panel", () => {
  it("adds three lines with the document, totals them, and writes one Audit entry", async () => {
    const o = await k.as("ada", (tx, c) => saveDocument(tx, c, orders, "orders", { values: { ref: "PO-10" } }, lines(3)));
    expect(o.data.total).toBe(6_000);
    const saved = await k.as("ada", (tx, c) => listRows(tx, c, orders, "lines", { parentRowId: o.id }));
    expect(saved.map((l) => l.data.item)).toEqual(["Item 1", "Item 2", "Item 3"]);
    const entries = await k.as("ada", (tx) => tx.select().from(auditEntries).where(and(eq(auditEntries.capabilityId, orders), eq(auditEntries.event, "row.created"))));
    expect(entries.filter((e) => (e.details as { row?: string }).row === "PO-10")).toHaveLength(1);
    expect(entries.find((e) => (e.details as { row?: string }).row === "PO-10")!.details).toMatchObject({ lines: 3 });
  });

  it("removing a line in the form removes it, and the total follows", async () => {
    const o = await k.as("ada", (tx, c) => saveDocument(tx, c, orders, "orders", { values: { ref: "PO-11" } }, lines(3)));
    const [a, , c3] = await k.as("ada", (tx, c) => listRows(tx, c, orders, "lines", { parentRowId: o.id }));
    const after = await k.as("ada", (tx, c) =>
      saveDocument(tx, c, orders, "orders", { id: o.id, values: {} }, [a!, c3!].map((l) => ({ id: l.id, values: { item: l.data.item, qty: l.data.qty, price: l.data.price } }))),
    );
    expect(after.data.total).toBe(4_000);
  });

  it("someone who may only see the document can't add a line, even with a crafted request", async () => {
    const o = await k.as("ada", (tx, c) => saveDocument(tx, c, orders, "orders", { values: { ref: "PO-12" } }, lines(1)));
    await expect(k.as("priya", (tx, c) => saveDocument(tx, c, orders, "orders", { id: o.id, values: {} }, lines(2)))).rejects.toThrow();
    const still = await k.as("ada", (tx, c) => listRows(tx, c, orders, "lines", { parentRowId: o.id }));
    expect(still).toHaveLength(1);
  });

  it("a requester adds lines to their own document, never to someone else's", async () => {
    const mine = await k.as("maya", (tx, c) => saveDocument(tx, c, orders, "orders", { values: { ref: "PO-13" } }, lines(2)));
    expect(mine.data.total).toBe(3_000);
    const ada = await k.as("ada", (tx, c) => saveDocument(tx, c, orders, "orders", { values: { ref: "PO-14" } }, lines(1)));
    await expect(k.as("maya", (tx, c) => saveDocument(tx, c, orders, "orders", { id: ada.id, values: {} }, lines(2)))).rejects.toThrow();
  });
});
