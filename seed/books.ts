import { and, asc, eq, sql } from "drizzle-orm";
import { capabilities, people, rows } from "@/db/schema";
import { getFile, saveVersion } from "@/server/kernel/capabilities";
import { moveStep } from "@/server/kernel/rows";
import type { Rule } from "@/server/kernel/schema/file";
import { withWorkspace } from "@/server/kernel/tx";
import { listAccounts, startBooks } from "@/server/kernel/books/accounts";
import { openAmounts, postNewDocument } from "@/server/kernel/books/documents";
import { postNew } from "@/server/kernel/books/journals";
import { recordPayment } from "@/server/kernel/books/payments";
import { saveParty } from "@/server/kernel/books/parties";
import { changeBookSettings } from "@/server/kernel/books/setup";
import { seedFernwoodIndia } from "./index";

// Fernwood in India with its books started (0.7, A3–A5): the company in Maharashtra, one customer invoiced and one
// supplier's bill, in November 2026. For the routes' access checks.
export async function seedBooks(subdomain: string) {
  const copy = await seedFernwoodIndia(subdomain);
  if (!copy.created) return copy;
  await withWorkspace({ workspaceId: copy.workspaceId }, async (tx) => {
    const [wade] = await tx.select({ id: people.id, email: people.email }).from(people).where(eq(people.email, "wade@fernwood.dev"));
    const ctx = { workspaceId: copy.workspaceId, actor: { id: wade!.id, email: wade!.email } };
    await startBooks(tx, ctx);
    await changeBookSettings(tx, ctx, { gstin: "27AAPFU0939F1ZV" });
    const fees = (await listAccounts(tx, ctx)).find((a) => a.code === "5310")!.id;
    const customer = (await saveParty(tx, ctx, "customer", { name: "Northwind Traders", state: "27", address: "4 Marine Drive, Mumbai" })).id;
    const supplier = (await saveParty(tx, ctx, "supplier", { name: "Rao Associates", state: "27", tdsSection: "professional" })).id;
    await postNewDocument(tx, ctx, { kind: "invoice", partyId: customer, date: "2026-11-10", lines: [{ description: "Consulting", hsn: "998311", quantity: 10, unit: "hours", rate: 2500_00, gstRate: 1800 }] });
    await postNewDocument(tx, ctx, { kind: "bill", partyId: supplier, date: "2026-11-12", partyRef: "RA/7", tdsSection: "professional", lines: [{ description: "Legal advice", hsn: "998211", quantity: 1, rate: 50000_00, gstRate: 1800, accountId: fees }] });
  });
  return copy;
}

// A6: Fernwood in India with its books started and nothing in them, for Customize to write a rule that drafts in them
// (tests/e2e/drafts.spec.ts, recorded).
export async function seedBooksStarted(subdomain: string) {
  const copy = await seedFernwoodIndia(subdomain);
  if (!copy.created) return copy;
  await withWorkspace({ workspaceId: copy.workspaceId }, async (tx) => {
    const [wade] = await tx.select({ id: people.id, email: people.email }).from(people).where(eq(people.email, "wade@fernwood.dev"));
    const ctx = { workspaceId: copy.workspaceId, actor: { id: wade!.id, email: wade!.email } };
    await startBooks(tx, ctx);
    await changeBookSettings(tx, ctx, { state: "29" });
  });
  return copy;
}

// The rule as Customize saves it: a received purchase raises a draft bill from its supplier, for its total.
export const BILL_RECEIVED: Rule = {
  id: "bill_received",
  text: "When a purchase is received, raise a draft bill from its supplier for its total, to Office expenses, at 18% GST.",
  reading: { when: "A purchase reaches Received", then: "A draft bill from its supplier is raised, for Accounts to check and post" },
  trigger: { kind: "enters_step", sheet: "purchases", step: "received" },
  actions: [{ kind: "draft_in_books", document: "bill", party: { col: "supplier" }, lines: [{ description: { col: "what" }, amount: { col: "total" }, account: "5330", hsn: "8471", gstRate: 1800 }] }],
  enabled: true,
};

// A6 with the rule saved and one ordered purchase (Ana's laptop, from Apple) received since, so its draft bill waits in the Inbox to be posted.
export async function seedBookDraft(subdomain: string) {
  const copy = await seedBooksStarted(subdomain);
  if (!copy.created) return copy;
  await withWorkspace({ workspaceId: copy.workspaceId }, async (tx) => {
    const [wade] = await tx.select({ id: people.id, email: people.email }).from(people).where(eq(people.email, "wade@fernwood.dev"));
    const ctx = { workspaceId: copy.workspaceId, actor: { id: wade!.id, email: wade!.email } };
    const [spend] = await tx.select({ id: capabilities.id }).from(capabilities).where(eq(capabilities.name, "Spend"));
    const file = structuredClone((await getFile(tx, spend!.id))!.file);
    file.rules.push(BILL_RECEIVED);
    await saveVersion(tx, ctx, spend!.id, file, { source: "customize", event: "customize.saved", details: { changes: "Received purchases raise draft bills" } });
    const ordered = await tx
      .select({ id: rows.id })
      .from(rows)
      .where(and(eq(rows.capabilityId, spend!.id), eq(rows.sheetId, "purchases"), sql`${rows.data}->>'what' = 'Laptop for Ana Ruiz'`))
      .orderBy(asc(rows.seq))
      .limit(1);
    await moveStep(tx, ctx, ordered[0]!.id, "received");
  });
  return copy;
}

// The website's Accounts pictures (0.7: Fernwood keeps its books in rupees, in Karnataka): October 2026's
// books — capital in, four invoices (two within Karnataka, two to other states), rent and legal bills with TDS, two
// receipts and a payment — and the A6 draft bill for Ana's laptop waiting in the Inbox. Only site-shots reads it.
export async function seedBooksShots(subdomain: string) {
  const copy = await seedBookDraft(subdomain);
  if (!copy.created) return copy;
  await withWorkspace({ workspaceId: copy.workspaceId }, async (tx) => {
    const [wade] = await tx.select({ id: people.id, email: people.email }).from(people).where(eq(people.email, "wade@fernwood.dev"));
    const ctx = { workspaceId: copy.workspaceId, actor: { id: wade!.id, email: wade!.email } };
    await changeBookSettings(tx, ctx, { gstin: "29AAFCF4321K1ZJ" });
    const acc = new Map((await listAccounts(tx, ctx)).map((a) => [a.code, a.id]));
    const bank = acc.get("1110")!;
    await postNew(tx, ctx, { date: "2026-10-01", memo: "Capital brought in", lines: [{ accountId: bank, debit: 25_00_000_00 }, { accountId: acc.get("3100")!, credit: 25_00_000_00 }] });
    const customer = async (name: string, state: string, gstin: string) => (await saveParty(tx, ctx, "customer", { name, state, gstin })).id;
    const supplier = async (name: string, state: string, gstin: string, tdsSection: string) => (await saveParty(tx, ctx, "supplier", { name, state, gstin, tdsSection })).id;
    const kaveri = await customer("Kaveri Foods", "29", "29AABCK5678M1ZS");
    const northwind = await customer("Northwind Traders", "27", "27AABCN1234P1ZB");
    const lotus = await customer("Lotus Labs", "33", "33AABCL9876R1ZK");
    const brigade = await supplier("Brigade Spaces", "29", "29AACCB1357S1Z4", "rent_building");
    const rao = await supplier("Rao Associates", "29", "29AAKFR2468Q1Z8", "professional");
    const invoice = (partyId: string, date: string, description: string, quantity: number, rate: number, unit?: string) =>
      postNewDocument(tx, ctx, { kind: "invoice", partyId, date, lines: [{ description, hsn: "998311", quantity, unit, rate, gstRate: 1800 }] });
    const strategy = await invoice(kaveri, "2026-10-05", "Brand strategy", 1, 1_80_000_00);
    const consulting = await invoice(northwind, "2026-10-09", "Consulting", 40, 3_500_00, "hours");
    await invoice(lotus, "2026-10-14", "Website build", 1, 2_50_000_00);
    await invoice(kaveri, "2026-10-20", "Menu cards design", 1, 45_000_00);
    const rent = await postNewDocument(tx, ctx, { kind: "bill", partyId: brigade, date: "2026-10-02", partyRef: "BS/2026/118", tdsSection: "rent_building", lines: [{ description: "Office rent, October", hsn: "997212", quantity: 1, rate: 1_20_000_00, gstRate: 1800, accountId: acc.get("5300")! }] });
    await postNewDocument(tx, ctx, { kind: "bill", partyId: rao, date: "2026-10-12", partyRef: "RA/7", tdsSection: "professional", lines: [{ description: "Legal advice", hsn: "998211", quantity: 1, rate: 50_000_00, gstRate: 1800, accountId: acc.get("5310")! }] });
    const open = await openAmounts(tx, [strategy.id, consulting.id, rent.id]);
    await recordPayment(tx, ctx, { kind: "receipt", partyId: kaveri, date: "2026-10-18", accountId: bank, amount: open.get(strategy.id)!, allocations: [{ documentId: strategy.id, amount: open.get(strategy.id)! }] });
    await recordPayment(tx, ctx, { kind: "receipt", partyId: northwind, date: "2026-10-22", accountId: bank, amount: 1_00_000_00, allocations: [{ documentId: consulting.id, amount: 1_00_000_00 }] });
    await recordPayment(tx, ctx, { kind: "payment", partyId: brigade, date: "2026-10-06", accountId: bank, amount: open.get(rent.id)!, allocations: [{ documentId: rent.id, amount: open.get(rent.id)! }] });
  });
  return copy;
}
