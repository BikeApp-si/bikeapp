"use server";

import { asAction } from "@/server/auth/kernel-call";
import { setBooksRole } from "@/server/kernel/books/access";
import { addAccount, changeAccount, startBooks } from "@/server/kernel/books/accounts";
import { closePeriod, deleteDraft, postJournal, postNew, reopenPeriod, reverseJournal, saveDraft, type JournalInput } from "@/server/kernel/books/journals";
import { accountLedger, getJournal } from "@/server/kernel/books/reads";
import { changeBookSettings, type SettingsChange } from "@/server/kernel/books/setup";
import { deleteDocument, postNewDocument, saveDocument, type DocInput } from "@/server/kernel/books/documents";
import { saveParty, type PartyInput, type PartyKind } from "@/server/kernel/books/parties";
import { recordPayment, reversePayment, type PaymentInput } from "@/server/kernel/books/payments";
import { closeYear } from "@/server/kernel/books/statements";

// The Accounts area (0.7, A2): every read and change is a kernel call, which checks the person's part in the books
// (admin, accountant or viewer) and refuses everyone else.

export async function startTheBooks() {
  return asAction(async (tx, ctx) => startBooks(tx, ctx));
}

export async function newAccount(input: { code: string; name: string; kind: string; grp: string }) {
  return asAction(async (tx, ctx) => addAccount(tx, ctx, input));
}

export async function editAccount(id: string, change: { name?: string; grp?: string; active?: boolean }) {
  return asAction(async (tx, ctx) => changeAccount(tx, ctx, id, change));
}

export async function openLedger(accountId: string, span: { from: string; to: string }) {
  return asAction(async (tx, ctx) => accountLedger(tx, ctx, accountId, span));
}

export async function openJournal(id: string) {
  return asAction(async (tx, ctx) => ({ journal: await getJournal(tx, ctx, id) }));
}

// A journal from its form: kept as a draft, or posted (a new one, or the draft it was).
export async function saveJournal(input: JournalInput & { id?: string }, post: boolean) {
  return asAction(async (tx, ctx) => {
    if (!post) return saveDraft(tx, ctx, input);
    if (!input.id) return postNew(tx, ctx, input);
    await saveDraft(tx, ctx, input);
    return postJournal(tx, ctx, input.id);
  });
}

export async function removeDraft(id: string) {
  return asAction(async (tx, ctx) => (await deleteDraft(tx, ctx, id), {}));
}

export async function reverse(id: string, on?: string) {
  return asAction(async (tx, ctx) => reverseJournal(tx, ctx, id, on));
}

export async function closeMonth(month: string) {
  return asAction(async (tx, ctx) => (await closePeriod(tx, ctx, month), {}));
}

export async function reopenMonth(month: string, why: string) {
  return asAction(async (tx, ctx) => (await reopenPeriod(tx, ctx, month, why), {}));
}

export async function changeBooksSetup(change: SettingsChange) {
  return asAction(async (tx, ctx) => changeBookSettings(tx, ctx, change));
}

export async function giveBooks(personId: string, role: "accountant" | "viewer" | null) {
  return asAction(async (tx, ctx) => setBooksRole(tx, ctx, personId, role));
}

// Sales and purchases (A3, A4): customers and suppliers, their documents, and receipts and payments.
export async function keepParty(kind: PartyKind, input: PartyInput & { id?: string }) {
  return asAction(async (tx, ctx) => saveParty(tx, ctx, kind, input));
}

// A document from its form: kept as a draft, or posted.
export async function saveDoc(input: DocInput & { id?: string }, post: boolean) {
  return asAction(async (tx, ctx) => (post ? postNewDocument(tx, ctx, input) : saveDocument(tx, ctx, input)));
}

export async function removeDoc(id: string) {
  return asAction(async (tx, ctx) => deleteDocument(tx, ctx, id));
}

export async function recordPay(input: PaymentInput) {
  return asAction(async (tx, ctx) => recordPayment(tx, ctx, input));
}

export async function reversePay(id: string) {
  return asAction(async (tx, ctx) => reversePayment(tx, ctx, id));
}

// The year-end close (A5): an admin carries a finished year's profit to reserves.
export async function closeTheYear(year: number) {
  return asAction(async (tx, ctx) => closeYear(tx, ctx, year));
}
