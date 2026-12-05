import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq, isNull } from "drizzle-orm";
import { capabilities, outbox, people, uploads, workspaces } from "@/db/schema";
import { edition } from "@/edition";
import { kernelWorkspace } from "@/tests/kernel";
import { getFile as fileBytes } from "@/server/files/storage";
import { listAudit } from "./audit";
import { getFile } from "./capabilities";
import type { KernelCtx } from "./context";
import { createRow, listRows } from "./rows";
import type { CapabilityFile } from "./schema/file";
import { setBooksRole } from "./books/access";
import { listAccounts, startBooks } from "./books/accounts";
import { listDocuments, postNewDocument } from "./books/documents";
import { postNew, reverseJournal } from "./books/journals";
import { saveParty } from "./books/parties";
import { trialBalance } from "./books/reads";
import { changeBookSettings } from "./books/setup";
import { makePracticeCopy, practiceCopies, practiceInfo, removeExpiredPractice, removePractice } from "./practice";
import { workspaceBySubdomain } from "./workspaces";
import { withWorkspace, type Tx } from "./tx";
import { saveUpload } from "./uploads";

// A practice copy (0.7, S5): an admin copies the company (its people, apps, rows, files and books) to a new
// address. Every id is new and points inside the copy; the company is left as it was, and the copy emails no one.

const delivered: string[] = [];
vi.mock("@/server/email/send", async (orig) => ({ ...(await orig<typeof import("@/server/email/send")>()), send: async (e: { to: string }) => void delivered.push(e.to) }));
const { sendOutbox, tick } = await import("@/server/jobs/tick");
// The open Bike holds one company: it makes no practice copies (its tree runs these tests as the open edition).
const hosted = !edition.oneCompany();

let k: Awaited<ReturnType<typeof kernelWorkspace>>;
let crm: string;
let made: Awaited<ReturnType<typeof makePracticeCopy>>;
const id: Record<string, string> = {};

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
const visits = (priya: string): CapabilityFile => ({
  name: "Visits",
  icon: "map-pin",
  sheets: [{ id: "visits", name: "Visits", kind: "list", titleColumn: "what", columns: [{ id: "what", name: "Visit", type: "text", required: true }, { id: "client", name: "Client", type: "link", link: { capability: crm, sheet: "clients" } }] }],
  roles: [{ id: "all", name: "Everyone", members: { kind: "everyone" }, can: ["see", "add"], scope: "all" }],
  rules: [{ id: "tell", text: "Tell Priya about every visit.", reading: { when: "A visit is added", then: "Priya is told" }, trigger: { kind: "row_created", sheet: "visits" }, actions: [{ kind: "notify", people: [priya], message: "A visit was added." }], enabled: true }],
  later: [],
});

const copyDo = <T,>(fn: (tx: Tx) => Promise<T>) => withWorkspace({ workspaceId: made.workspaceId }, fn);
// As someone in the copy, found by their email.
const inCopy = async <T,>(email: string, fn: (tx: Tx, c: KernelCtx) => Promise<T>) => {
  const [p] = await copyDo((tx) => tx.select({ id: people.id }).from(people).where(eq(people.email, email)));
  return withWorkspace({ workspaceId: made.workspaceId, personId: p!.id }, (tx) => fn(tx, { workspaceId: made.workspaceId, actor: { id: p!.id, email } }));
};
const appIn = async (name: string) => (await copyDo((tx) => tx.select({ id: capabilities.id }).from(capabilities).where(eq(capabilities.name, name))))[0]!.id;

beforeAll(async () => {
  k = await kernelWorkspace();
  if (!hosted) return;
  crm = await k.create(clients());
  id.visits = await k.create(visits(k.id.priya));
  id.upload = (await k.as("ada", (tx, c) => saveUpload(tx, c, { name: "kaveri.pdf", body: new TextEncoder().encode("%PDF-1.4 Kaveri") }))).id;
  id.kaveri = (await k.as("ada", (tx, c) => createRow(tx, c, crm, "clients", { values: { name: "Kaveri Foods", owner: k.id.maya, contract: id.upload } }))).id;
  await k.as("maya", (tx, c) => createRow(tx, c, id.visits!, "visits", { values: { what: "First visit", client: id.kaveri } }));

  await k.as("ada", (tx) => tx.update(workspaces).set({ fiscalYearStart: 4, currency: "INR", numberGrouping: "indian" }).where(eq(workspaces.id, k.workspaceId)));
  await k.as("ada", (tx, c) => startBooks(tx, c));
  await k.as("ada", (tx, c) => changeBookSettings(tx, c, { state: "29" }));
  await k.as("ada", (tx, c) => setBooksRole(tx, c, k.id.priya, "accountant"));
  const accounts = await k.as("ada", (tx, c) => listAccounts(tx, c));
  const income = accounts.find((a) => a.kind === "income")!.id;
  const [bank, capital] = [accounts.find((a) => a.kind === "asset")!.id, accounts.find((a) => a.kind === "equity")!.id];
  const j = await k.as("priya", (tx, c) => postNew(tx, c, { date: "2026-06-01", memo: "Capital", lines: [{ accountId: bank, debit: 500000_00 }, { accountId: capital, credit: 500000_00 }] }));
  await k.as("priya", (tx, c) => reverseJournal(tx, c, j.id, "2026-06-02"));
  await k.as("priya", (tx, c) => postNew(tx, c, { date: "2026-06-03", memo: "Capital", lines: [{ accountId: bank, debit: 400000_00 }, { accountId: capital, credit: 400000_00 }] }));
  const party = await k.as("priya", (tx, c) => saveParty(tx, c, "customer", { name: "Kaveri Foods", state: "29" }));
  await k.as("priya", (tx, c) => postNewDocument(tx, c, { kind: "invoice", partyId: party.id, date: "2026-06-05", lines: [{ description: "Design", hsn: "998311", quantity: 1, rate: 40000_00, gstRate: 1800, accountId: income }] }));
  // The company's own email about Maya's visit goes first, so only the copy's would be waiting later.
  await sendOutbox({ workspaceId: k.workspaceId });
  delivered.length = 0;
  made = await k.as("ada", (tx, c) => makePracticeCopy(tx, c));
});

describe.runIf(!hosted)("in the open Bike", () => {
  it("is refused: it holds one company", async () => {
    await expect(k.as("ada", (tx, c) => makePracticeCopy(tx, c))).rejects.toThrow("A practice copy is made on bikeapp.si only.");
  });
});

describe.runIf(hosted)("a practice copy", () => {
  it("is a new company at a new address, named as a practice, with a link that signs its admin in there", async () => {
    const [company] = await k.as("ada", (tx) => tx.select().from(workspaces));
    expect(made).toMatchObject({ name: `${company!.name} (practice)`, subdomain: `${company!.subdomain.slice(0, 21).replace(/-+$/, "")}-practice`, people: 5, apps: 2, rows: 2 });
    expect(made.url).toContain(`${made.subdomain}`);
    expect(made.url).toContain("/handoff?t=");
    const [w] = await copyDo((tx) => tx.select().from(workspaces));
    expect(w).toMatchObject({ id: made.workspaceId, practiceOf: k.workspaceId, currency: "INR", fiscalYearStart: 4, numberGrouping: "indian" });
  });

  it("has the same people, each with a new id, their managers and admins kept", async () => {
    const staff = await copyDo((tx) => tx.select().from(people));
    expect(staff.map((p) => p.email).sort()).toEqual((["ada", "maya", "omar", "priya", "rita"] as const).map(k.email).sort());
    const by = (n: "ada" | "priya" | "maya") => staff.find((p) => p.email === k.email(n))!;
    expect(by("ada").isAdmin).toBe(true);
    expect(by("ada").id).not.toBe(k.id.ada);
    expect(by("maya").managerId).toBe(by("priya").id);
    expect(by("priya").booksRole).toBe("accountant");
    const [w] = await copyDo((tx) => tx.select({ owner: workspaces.ownerId }).from(workspaces));
    expect(w!.owner).toBe(by("ada").id);
  });

  it("has every app and row, with links, people, rules and files pointing inside the copy", async () => {
    const [crm2, visits2] = [await appIn("Clients"), await appIn("Visits")];
    expect(crm2).not.toBe(crm);
    const [kaveri] = await inCopy(k.email("ada"), (tx, c) => listRows(tx, c, crm2, "clients"));
    const maya = await inCopy(k.email("maya"), async (_tx, c) => c.actor.id);
    const priya = await inCopy(k.email("priya"), async (_tx, c) => c.actor.id);
    expect(kaveri!.id).not.toBe(id.kaveri);
    expect(kaveri!.data).toMatchObject({ name: "Kaveri Foods", owner: maya });
    const [visit] = await inCopy(k.email("ada"), (tx, c) => listRows(tx, c, visits2, "visits"));
    expect(visit!.data).toMatchObject({ what: "First visit", client: kaveri!.id });
    const file = (await copyDo((tx) => getFile(tx, visits2)))!.file;
    expect(file.sheets[0]!.columns[1]!.link).toEqual({ capability: crm2, sheet: "clients" });
    expect(file.rules[0]!.actions[0]).toMatchObject({ kind: "notify", people: [priya] });
    const [up] = await copyDo((tx) => tx.select().from(uploads));
    expect(up!.id).toBe(kaveri!.data.contract);
    expect(up!.key).toBe(`workspaces/${made.workspaceId}/uploads/${up!.id}/kaveri.pdf`);
    expect(new TextDecoder().decode((await fileBytes(up!.key))!.body)).toBe("%PDF-1.4 Kaveri");
  });

  it("has the books as they were: posted journals and their reversal, the invoice, and the same balances", async () => {
    const tb = async (c: KernelCtx, tx: Tx) => JSON.stringify(await trialBalance(tx, c, { to: "2026-06-30" }), (key, v: unknown) => (key === "id" ? undefined : v));
    expect(await inCopy(k.email("priya"), (tx, c) => tb(c, tx))).toEqual(await k.as("priya", (tx, c) => tb(c, tx)));
    const [inv] = await inCopy(k.email("priya"), (tx, c) => listDocuments(tx, c, ["invoice"]));
    expect(inv).toMatchObject({ status: "posted", number: "INV/26-27/0001", partyName: "Kaveri Foods", total: 47200_00 });
  });

  it("leaves the company as it was, with an Audit entry on each side", async () => {
    const mine = (await k.as("ada", (tx, c) => listAudit(tx, c, {}))).entries.find((e) => e.event === "practice.copied")!;
    expect(mine.details).toMatchObject({ name: made.name, address: made.subdomain, people: 5, apps: 2, rows: 2 });
    const theirs = (await inCopy(k.email("ada"), (tx, c) => listAudit(tx, c, {}))).entries;
    expect(theirs.map((e) => e.event)).toEqual(["practice.made"]);
    expect(await k.as("ada", (tx, c) => listRows(tx, c, crm, "clients"))).toMatchObject([{ id: id.kaveri }]);
  });

  it("never emails anyone: a rule's email is kept as sent, and nothing goes out", async () => {
    const visits2 = await appIn("Visits");
    await inCopy(k.email("maya"), (tx, c) => createRow(tx, c, visits2, "visits", { values: { what: "Practice visit" } }));
    expect(await copyDo((tx) => tx.select().from(outbox).where(isNull(outbox.sentAt)))).toHaveLength(1);
    await sendOutbox({ workspaceId: made.workspaceId });
    expect(delivered).toEqual([]);
    expect(await copyDo((tx) => tx.select().from(outbox).where(isNull(outbox.sentAt)))).toHaveLength(0);
  });

  it("is for admins, and isn't made from a practice copy", async () => {
    await expect(k.as("maya", (tx, c) => makePracticeCopy(tx, c))).rejects.toThrow("Only admins can do that.");
    await expect(inCopy(k.email("ada"), (tx, c) => makePracticeCopy(tx, c))).rejects.toThrow("This is a practice copy already. Make one from the company itself.");
  });

  it("takes the next free address when one exists", async () => {
    const again = await k.as("ada", (tx, c) => makePracticeCopy(tx, c));
    expect(again.subdomain).toBe(made.subdomain.replace(/-practice$/, "-practice-2"));
  });
});

describe.runIf(hosted)("removing a practice copy", () => {
  const DAY = 24 * 60 * 60 * 1000;

  it("is listed in the company's Settings, and says in the copy where it came from and when it goes", async () => {
    const copies = await k.as("ada", (tx, c) => practiceCopies(tx, c));
    expect(copies.map((c) => c.subdomain)).toEqual([made.subdomain, made.subdomain.replace(/-practice$/, "-practice-2")]);
    const [w] = await copyDo((tx) => tx.select({ at: workspaces.practiceAt }).from(workspaces));
    expect(copies[0]!.removedOn).toEqual(new Date(w!.at!.getTime() + 30 * DAY));
    const [company] = await k.as("ada", (tx) => tx.select({ name: workspaces.name }).from(workspaces));
    expect(await inCopy(k.email("ada"), (tx, c) => practiceInfo(tx, c))).toMatchObject({ company: company!.name, removedOn: copies[0]!.removedOn });
    expect(await k.as("ada", (tx, c) => practiceInfo(tx, c))).toBeNull();
  });

  it("happens by itself 30 days after it was made, not before: its address is free and nothing runs in it", async () => {
    const [w] = await copyDo((tx) => tx.select({ at: workspaces.practiceAt }).from(workspaces));
    const early = new Date(w!.at!.getTime() + 29 * DAY);
    expect(await copyDo((tx) => removeExpiredPractice(tx, made.workspaceId, early))).toBe(false);
    await tick(new Date(w!.at!.getTime() + 30 * DAY), { workspaceId: made.workspaceId });
    expect(await workspaceBySubdomain(made.subdomain)).toBeNull();
    const [gone] = await copyDo((tx) => tx.select({ removedAt: workspaces.removedAt }).from(workspaces));
    expect(gone!.removedAt).not.toBeNull();
    const entry = (await k.as("ada", (tx, c) => listAudit(tx, c, {}))).entries.find((e) => e.event === "practice.removed")!;
    expect(entry).toMatchObject({ who: "system", details: { address: made.subdomain, why: "expired" } });
    expect((await k.as("ada", (tx, c) => practiceCopies(tx, c))).map((c) => c.subdomain)).toEqual([made.subdomain.replace(/-practice$/, "-practice-2")]);
  });

  it("can be done sooner by the copy's admin, not by anyone else, and never to the company itself", async () => {
    const second = (await k.as("ada", (tx, c) => practiceCopies(tx, c)))[0]!;
    const id2 = (await workspaceBySubdomain(second.subdomain))!.id;
    const as2 = async <T,>(email: string, fn: (tx: Tx, c: KernelCtx) => Promise<T>) => {
      const [p] = await withWorkspace({ workspaceId: id2 }, (tx) => tx.select({ id: people.id }).from(people).where(eq(people.email, email)));
      return withWorkspace({ workspaceId: id2, personId: p!.id }, (tx) => fn(tx, { workspaceId: id2, actor: { id: p!.id, email } }));
    };
    await expect(as2(k.email("maya"), (tx, c) => removePractice(tx, c))).rejects.toThrow("Only admins can do that.");
    await expect(k.as("ada", (tx, c) => removePractice(tx, c))).rejects.toThrow("Only a practice copy can be removed.");
    const out = await as2(k.email("ada"), (tx, c) => removePractice(tx, c));
    expect(out.companyUrl).toContain("/home");
    expect(await workspaceBySubdomain(second.subdomain)).toBeNull();
    expect(await k.as("ada", (tx, c) => practiceCopies(tx, c))).toEqual([]);
    // Its address is free again for the next copy.
    expect((await k.as("ada", (tx, c) => makePracticeCopy(tx, c))).subdomain).toBe(made.subdomain);
  });
});
