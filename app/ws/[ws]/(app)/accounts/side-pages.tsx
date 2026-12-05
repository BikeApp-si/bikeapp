import Link from "next/link";
import { notFound } from "next/navigation";
import { BooksFrame } from "@/components/accounts/books-frame";
import { DocumentEditor } from "@/components/accounts/document-editor";
import { DocumentSheet } from "@/components/accounts/document-sheet";
import { DocumentList } from "@/components/accounts/documents";
import { AddParty, PartyList } from "@/components/accounts/parties";
import { PaymentList, RecordPayment, type OpenDoc } from "@/components/accounts/payments";
import { SideBar } from "@/components/accounts/side-bar";
import { SIDES, type Side } from "@/components/accounts/side";
import type { KernelCtx } from "@/server/kernel/context";
import { KernelError } from "@/server/kernel/context";
import type { Tx } from "@/server/kernel/tx";
import { listAccounts } from "@/server/kernel/books/accounts";
import { getDocument, listDocuments, type DocKind } from "@/server/kernel/books/documents";
import { listParties } from "@/server/kernel/books/parties";
import { listPayments } from "@/server/kernel/books/payments";
import { getBookSettings } from "@/server/kernel/books/setup";
import { booksPage } from "./books-page";

// Sales' and Purchases' pages (0.7, A3, A4): the same screens with their own words (components/accounts/side.ts).

const NEW = "inline-flex h-7 items-center rounded-[6px] bg-primary px-2.5 text-[15px] font-medium text-white hover:bg-primary-hover";

// What a receipt or payment form needs: the side's parties, the bank and cash accounts, and what's open.
async function payingData(tx: Tx, ctx: KernelCtx, side: Side) {
  const s = SIDES[side];
  const parties = (await listParties(tx, ctx, s.party)).filter((p) => p.active).map((p) => ({ id: p.id, label: p.name }));
  const accounts = (await listAccounts(tx, ctx)).filter((a) => a.active && a.kind === "asset" && a.grp.includes("Cash and cash equivalents")).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const openDocs: OpenDoc[] = (await listDocuments(tx, ctx, [s.doc as DocKind])).filter((d) => d.status === "posted" && (d.open ?? 0) > 0).map((d) => ({ id: d.id, number: d.number!, partyId: d.partyId, date: d.date, open: d.open! }));
  return { parties, accounts, openDocs };
}

export async function DocumentsPage({ ws, side }: { ws: string; side: Side }) {
  const s = SIDES[side];
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => (b.started ? listDocuments(tx, ctx, [s.doc, s.note] as DocKind[]) : []));
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      <div className="flex-1 overflow-auto">
        <SideBar side={side}>
          {role !== "viewer" ? (
            <Link href={`${s.base}/new`} className={NEW}>
              New {s.doc}
            </Link>
          ) : null}
        </SideBar>
        <DocumentList side={side} documents={value} />
      </div>
    </BooksFrame>
  );
}

export async function PartiesPage({ ws, side, sections }: { ws: string; side: Side; sections?: { id: string; label: string }[] }) {
  const s = SIDES[side];
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => (b.started ? listParties(tx, ctx, s.party) : []));
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      <div className="flex-1 overflow-auto">
        <SideBar side={side}>{role !== "viewer" ? <AddParty side={side} sections={sections} /> : null}</SideBar>
        <PartyList side={side} parties={value} canPost={role !== "viewer"} sections={sections} />
      </div>
    </BooksFrame>
  );
}

export async function PaymentsPage({ ws, side }: { ws: string; side: Side }) {
  const s = SIDES[side];
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => (b.started ? { payments: await listPayments(tx, ctx, s.pay), paying: await payingData(tx, ctx, side), today: b.today } : null));
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      {value ? (
        <div className="flex-1 overflow-auto">
          <SideBar side={side}>{role !== "viewer" ? <RecordPayment side={side} {...value.paying} today={value.today} /> : null}</SideBar>
          <PaymentList side={side} payments={value.payments} canPost={role !== "viewer"} />
        </div>
      ) : null}
    </BooksFrame>
  );
}

// One document: "new" (or a note, with ?against=) or a draft to write, for the books' posters; a posted one to read.
export async function DocumentPage({ ws, id, side, query }: { ws: string; id: string; side: Side; query: { kind?: string; against?: string } }) {
  const s = SIDES[side];
  const { value, role, started } = await booksPage(ws, async (tx, ctx, b) => {
    if (!b.started) return null;
    let data: Awaited<ReturnType<typeof getDocument>> | null = null;
    if (id !== "new") {
      if (!/^[0-9a-f-]{36}$/.test(id)) return null;
      try {
        data = await getDocument(tx, ctx, id);
      } catch (e) {
        if (e instanceof KernelError) return null;
        throw e;
      }
      if (data.document.kind !== s.doc && data.document.kind !== s.note) return null;
    }
    const parties = (await listParties(tx, ctx, s.party)).filter((p) => p.active || p.id === data?.document.partyId).map((p) => ({ id: p.id, name: p.name, state: p.state, tdsSection: p.tdsSection }));
    const accounts = (await listAccounts(tx, ctx)).filter((a) => a.active && a.kind === s.accountKind).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
    const against = (await listDocuments(tx, ctx, [s.doc as DocKind])).filter((d) => d.status === "posted" && (d.open ?? 0) > 0).map((d) => ({ id: d.id, label: d.number!, partyId: d.partyId }));
    const settings = await getBookSettings(tx, ctx);
    return { data, parties, accounts, against, companyState: settings.state, today: b.today, paying: await payingData(tx, ctx, side) };
  });
  if (!started) return <BooksFrame admin={role === "admin"} started={false}>{null}</BooksFrame>;
  if (!value || (id === "new" && role === "viewer")) notFound();
  const d = value.data?.document;
  const write = role !== "viewer" && (!d || d.status === "draft");
  const kind = d?.kind ?? (query.kind === s.note ? s.note : s.doc);
  const editorDoc = d && value.data ? { ...d, lines: value.data.lines.map((l) => ({ ...l, accountId: l.accountId })) } : null;
  return (
    <BooksFrame admin={role === "admin"} started={started}>
      {write ? (
        <div className="flex-1 overflow-auto">
          <SideBar side={side} />
          <DocumentEditor side={side} kind={kind} doc={editorDoc} parties={value.parties} accounts={value.accounts} against={value.against} companyState={value.companyState} today={value.today} againstId={query.against ?? null} />
        </div>
      ) : (
        <DocumentSheet
          side={side}
          data={value.data!}
          actions={
            role !== "viewer" && d!.kind === s.doc && (d!.open ?? 0) > 0 ? (
              <>
                <Link href={`${s.base}/new?kind=${s.note}&against=${d!.id}`} className="inline-flex h-7 items-center rounded-[6px] border border-line bg-white px-2.5 text-[15px] font-medium hover:bg-page">
                  {s.Note}
                </Link>
                <RecordPayment side={side} {...value.paying} today={value.today} partyId={d!.partyId} />
              </>
            ) : null
          }
        />
      )}
    </BooksFrame>
  );
}
