import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { auditEntries, workspaces } from "@/db/schema";
import { kernelWorkspace } from "@/tests/kernel";
import { setBooksRole } from "./access";
import { listAccounts, startBooks } from "./accounts";
import { postNew } from "./journals";
import { booksPeople, changeBookSettings, getBookSettings } from "./setup";

// Accounts › Setup (0.7, A2): the company's GSTIN, state, TAN and number prefixes; who sees the books.

let k: Awaited<ReturnType<typeof kernelWorkspace>>;

beforeAll(async () => {
  k = await kernelWorkspace();
  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.priya, "accountant"));
});

describe("the company's details for its books", () => {
  it("takes a real GSTIN and its state from it; a wrong one is refused in plain words", async () => {
    await expect(k.as("ada", (tx, c) => changeBookSettings(tx, c, { gstin: "27AAPFU0939F1ZW" }))).rejects.toThrow(/doesn't match/);
    await k.as("ada", (tx, c) => changeBookSettings(tx, c, { gstin: "27aapfu0939f1zv" }));
    const s = await k.as("priya", (tx, c) => getBookSettings(tx, c));
    expect(s).toMatchObject({ gstin: "27AAPFU0939F1ZV", state: "27" });
    await expect(k.as("ada", (tx, c) => changeBookSettings(tx, c, { state: "29" }))).rejects.toThrow("The GSTIN is for Maharashtra; change the GSTIN to change the state.");
    await expect(k.as("ada", (tx, c) => changeBookSettings(tx, c, { tan: "MUM12345" }))).rejects.toThrow(/four letters/);
    await k.as("ada", (tx, c) => changeBookSettings(tx, c, { tan: "mumu12345a" }));
    expect((await k.as("ada", (tx, c) => getBookSettings(tx, c))).tan).toBe("MUMU12345A");
    const entries = await k.as("ada", (tx) => tx.select().from(auditEntries).where(and(eq(auditEntries.workspaceId, k.workspaceId), eq(auditEntries.event, "books.settings_changed"))));
    expect(entries).toHaveLength(2);
  });

  it("numbers a new series with the company's prefix", async () => {
    await expect(k.as("ada", (tx, c) => changeBookSettings(tx, c, { prefix: { kind: "journal", value: "TOO-LONG" } }))).rejects.toThrow(/up to 6/);
    await k.as("ada", (tx, c) => changeBookSettings(tx, c, { prefix: { kind: "journal", value: "gj" } }));
    const accounts = await k.as("ada", (tx, c) => listAccounts(tx, c));
    const [cash, bank] = [accounts.find((a) => a.taxRole === "cash")!, accounts.find((a) => a.taxRole === "bank")!];
    const posted = await k.as("priya", (tx, c) => postNew(tx, c, { date: "2026-05-04", lines: [{ accountId: cash.id, debit: 500_00 }, { accountId: bank.id, credit: 500_00 }] }));
    expect(posted.number).toBe("GJ/26-27/0001");
  });

  it("is changed by admins only, and read only by the books' people", async () => {
    await expect(k.as("priya", (tx, c) => changeBookSettings(tx, c, { tan: "MUMU12345B" }))).rejects.toThrow("Only admins can do that.");
    await expect(k.as("maya", (tx, c) => getBookSettings(tx, c))).rejects.toThrow("You can't see the books.");
    await expect(k.as("priya", (tx, c) => booksPeople(tx, c))).rejects.toThrow("Only admins can do that.");
    const people = await k.as("ada", (tx, c) => booksPeople(tx, c));
    expect(people.find((p) => p.id === k.id.priya)?.role).toBe("accountant");
    expect(people.find((p) => p.id === k.id.ada)?.role).toBe("admin");
    expect(people.find((p) => p.id === k.id.maya)?.role).toBeNull();
  });
});
