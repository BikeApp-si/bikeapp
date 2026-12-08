// Sales, Purchases and Setup's routes (Bike 1's accounts/{sales,purchases,setup} and side-pages.tsx, A2 to A4). Sales
// and Purchases are the same pages with their own words (side.ts). Every read and write goes through the books'
// kernel, which checks who may do it; these only draw what it returns and pass on what's typed.
import { booksRoleOf, inBooks, setBooksRole, type Tx, type Who } from "../../books/access.ts";
import { listAccounts } from "../../books/accounts.ts";
import { documentPdf } from "../../books/document-pdf.ts";
import { deleteDocument, getDocument, listDocuments, postDocument, postNewDocument, saveDocument, type DocInput, type DocKind } from "../../books/documents.ts";
import { getParty, listParties, saveParty, type Party, type PartyInput } from "../../books/parties.ts";
import { listPayments, recordPayment, reversePayment } from "../../books/payments.ts";
import { booksPeople, booksSetup, changeBookSettings, getBookSettings, type BooksSetup, type SettingsChange } from "../../books/setup.ts";
import { computeTax, partsFor, TaxError } from "../../books/tax.ts";
import { isDay } from "../../books/dates.ts";
import { KernelError } from "../../kernel/company.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { Icon } from "../icons.tsx";
import type { Ctx, Deps, RouteDef } from "../routes.ts";
import { UNDER_TOOLBAR } from "../table/grid.tsx";
import { DocumentEditor, DocumentList, DocumentSheet, EditorFigures, SideBar, type Figures } from "./documents.tsx";
import { BooksFrame, booksPage, change, isId, notFound, parseAmount, PRIMARY, whoOf, type Books } from "./kit.tsx";
import { lookOf, supplyOf, type Look } from "./look.ts";
import { PartyList, PartyPanel } from "./parties.tsx";
import { PaymentList, PaymentPanel, Settles, type OpenDoc } from "./payments.tsx";
import { BooksSetup as SetupPage } from "./setup.tsx";
import { SIDES, type SideWords } from "./side.ts";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : v === undefined ? [] : [str(v)]);
const AMOUNT = "is a number, such as 1500 or 1500.50.";

async function lookFor(tx: Tx, b: Books): Promise<{ setup: BooksSetup; look: Look }> {
  const setup = await booksSetup(tx, b.w);
  return { setup, look: lookOf(setup, b.f) };
}

async function partyOr(tx: Tx, w: Who, id: string): Promise<Party | null> {
  if (!isId(id)) return null;
  try {
    return await getParty(tx, w, id);
  } catch (e) {
    if (e instanceof KernelError) return null;
    throw e;
  }
}

// A document's form as the kernel takes it: prices in the minor units of its currency (the one picked, else the
// party's, else the company's); a line left empty is skipped.
async function docForm(c: Ctx, tx: Tx, w: Who, b: BooksSetup, s: SideWords): Promise<{ input: DocInput & { id?: string }; party: Party | null; onlyId: string | null }> {
  const form = await c.req.parseBody({ all: true });
  const id = isId(str(form.id)) ? str(form.id) : undefined;
  if (form.party === undefined) return { input: { kind: s.doc, partyId: "", date: "", lines: [] }, party: null, onlyId: id ?? "" };
  const kind: DocKind = str(form.kind) === s.note ? s.note : s.doc;
  const against = kind === s.note && isId(str(form.against)) ? str(form.against) : null;
  let partyId = str(form.party);
  if (!partyId && against) partyId = (await getDocument(tx, w, against)).document.partyId;
  const party = await partyOr(tx, w, partyId);
  const currency = str(form.currency) || party?.currency || b.currency;
  const taxed = b.packed.tax.pattern !== "none";
  const [descriptions, codes, quantities, units, prices, rates, accounts] = ["description", "itemCode", "quantity", "unit", "price", "taxRate", "lineAccount"].map((k) => list(form[k]));
  const lines: DocInput["lines"] = [];
  descriptions!.forEach((description, i) => {
    const [code, price] = [codes![i] ?? "", prices![i] ?? ""];
    if (!description.trim() && !code.trim() && !price.trim()) return;
    const p = parseAmount(price, currency);
    if (p === null) throw new KernelError(`Line ${lines.length + 1}: a price ${AMOUNT}`);
    const rate = rates![i] ?? "";
    lines.push({ description, itemCode: code, quantity: quantities![i] || "1", unit: units![i] ?? "", price: p, taxRate: !taxed ? 0 : rate === "" ? -1 : Number(rate), accountId: isId(accounts![i]) ? accounts![i] : null });
  });
  const withheldText = str(form.withheld).trim();
  const withheld = withheldText ? parseAmount(withheldText, currency) : undefined;
  if (withheld === null) throw new KernelError(`${b.packed.withholding?.name ?? "What's withheld"} ${AMOUNT}`);
  const input: DocInput & { id?: string } = {
    id,
    kind,
    partyId,
    date: str(form.date),
    dueDate: str(form.dueDate) || null,
    place: str(form.place),
    againstId: against,
    memo: str(form.memo),
    partyRef: str(form.partyRef),
    currency: str(form.currency),
    rate: str(form.rate),
    lines,
    ...(s.name === "purchases" ? { withholdingSection: str(form.withholdingSection), ...(withheld !== undefined ? { withheld } : {}) } : {}),
  };
  return { input, party, onlyId: null };
}

// The editor's figures, worked out as the kernel will when it posts: the same tax engine on the same pack.
async function figures(c: Ctx, d: Deps, s: SideWords): Promise<Response> {
  const out = await inBooks(d.sql, whoOf(c, d), async (tx, w) => {
    if (!(await booksRoleOf(tx, w))) return null;
    const b = await booksSetup(tx, w);
    const look = lookOf(b, await companyFormats(tx, w.company));
    let problem: string | null = null;
    let t: Figures | null = null;
    let where = "";
    let currency = b.currency;
    try {
      const { input, party } = await docForm(c, tx, w, b, s);
      currency = input.currency || party?.currency || b.currency;
      const side = s.name === "sales" ? "sale" : "purchase";
      const supply = supplyOf(b, party, input.place ?? "", side);
      const names = partsFor(b.packed, supply.kind).map((p) => p.name);
      if (supply.kind === "abroad") where = "Supplied abroad";
      else if (look.regions.length && supply.place && names.length) where = `${names.join(" and ")}: supplied in ${look.regions.find((r) => r.code === supply.place)?.name ?? supply.place}`;
      if (input.lines.length) {
        const section = input.withholdingSection ?? "";
        t = computeTax(
          b.packed,
          {
            date: isDay(input.date) ? input.date : (whoOf(c, d).now ?? new Date()).toISOString().slice(0, 10),
            side,
            place: supply.kind,
            lines: input.lines.map((l) => ({ quantity: l.quantity, price: l.price, rate: l.taxRate })),
            withholding: section ? { section, amount: input.withheld } : undefined,
            foreign: currency !== b.currency,
            region: supply.place || undefined,
            nexus: b.nexus,
          },
          b.rates,
        );
        if (!section && input.withheld) t = { ...t, withheld: input.withheld };
      }
    } catch (e) {
      if (!(e instanceof KernelError) && !(e instanceof TaxError)) throw e;
      problem = e instanceof KernelError ? e.errors[0]! : e.message;
    }
    return { t, problem, where, currency, look };
  });
  if (!out) return notFound(c);
  return c.html(<EditorFigures t={out.t} currency={out.currency} look={out.look} where={out.where} problem={out.problem} />);
}

// What the editor offers: the side's parties, its income or expense accounts, and the posted ones a note can be against.
async function editorChoices(tx: Tx, b: Books, s: SideWords, keep?: string) {
  const parties = (await listParties(tx, b.w, s.party)).filter((p) => p.active || p.id === keep).map((p) => ({ id: p.id, name: p.name, currency: p.currency, withholdingSection: p.withholdingSection }));
  const accounts = (await listAccounts(tx, b.w)).filter((a) => a.active && a.kind === s.accountKind).map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
  const open = (await listDocuments(tx, b.w, [s.doc])).filter((x) => x.status === "posted" && (x.open ?? 0) > 0);
  return { parties, accounts, against: open.map((x) => ({ id: x.id, label: `${x.number} · ${x.partyName}`, partyId: x.partyId })) };
}

async function openDocsOf(tx: Tx, w: Who, s: SideWords, partyId: string): Promise<OpenDoc[]> {
  if (!isId(partyId)) return [];
  return (await listDocuments(tx, w, [s.doc], { partyId }))
    .filter((x) => x.status === "posted" && (x.open ?? 0) > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((x) => ({ id: x.id, number: x.number!, date: x.date, open: x.open!, currency: x.currency }));
}

function sideRoutes(s: SideWords): RouteDef[] {
  const base = s.base;
  const newLabel = (kind: string) => `New ${(kind === s.note ? s.Note : s.Doc).toLowerCase()}`;
  return [
    {
      method: "get",
      path: base,
      access: "person",
      handle: async (c, d) => {
        const out = await booksPage(c, d, async (tx, b) => {
          const { look } = await lookFor(tx, b);
          const docs = await listDocuments(tx, b.w, [s.doc, s.note]);
          const editing = b.role !== "viewer" && c.req.query("new") === "1";
          return { look, docs, choices: editing ? await editorChoices(tx, b, s) : null };
        });
        if (!out) return notFound(c);
        const { b, value } = out;
        const poster = b.role !== "viewer";
        const kind = c.req.query("kind") === s.note ? s.note : s.doc;
        const againstId = isId(c.req.query("against")) ? c.req.query("against")! : null;
        const ch = value?.choices;
        return c.html(
          <BooksFrame
            b={b}
            title={s.Docs}
            actions={
              poster ? (
                <a href={`${base}?new=1`} class={PRIMARY}>
                  <Icon name="plus" size={16} strokeWidth={2} />
                  {newLabel(s.doc)}
                </a>
              ) : null
            }
          >
            {value ? (
              <div class="min-h-0 flex-1 overflow-auto pb-5" style={UNDER_TOOLBAR}>
                <SideBar s={s} path={b.shell.path} />
                <DocumentList s={s} documents={value.docs} look={value.look} />
              </div>
            ) : null}
            {value && ch ? (
              <DocumentEditor
                s={s}
                kind={kind}
                doc={null}
                parties={ch.parties}
                accounts={ch.accounts}
                against={ch.against}
                againstId={againstId}
                partyId={(isId(c.req.query("party")) ? c.req.query("party") : ch.against.find((a) => a.id === againstId)?.partyId) ?? null}
                today={b.today}
                look={value.look}
                close={base}
              />
            ) : null}
          </BooksFrame>,
        );
      },
    },
    { method: "post", path: `${base}/figures`, access: "person", partOf: base, handle: (c, d) => figures(c, d, s) },
    {
      method: "post",
      path: `${base}/save`,
      access: "person",
      partOf: base,
      handle: (c, d) =>
        change(c, d, async (tx, w) => {
          const { input } = await docForm(c, tx, w, await booksSetup(tx, w), s);
          return `${base}/${(await saveDocument(tx, w, input)).id}`;
        }),
    },
    {
      method: "post",
      path: `${base}/post`,
      access: "person",
      partOf: base,
      // From the editor: what's typed is saved and posted at once. From a draft's page: the draft as it is.
      handle: (c, d) =>
        change(c, d, async (tx, w) => {
          const { input, onlyId } = await docForm(c, tx, w, await booksSetup(tx, w), s);
          if (onlyId !== null) return `${base}/${(await postDocument(tx, w, onlyId)).id}`;
          return `${base}/${(await postNewDocument(tx, w, input)).id}`;
        }),
    },
    {
      method: "post",
      path: `${base}/delete`,
      access: "person",
      partOf: base,
      handle: (c, d) => change(c, d, async (tx, w) => (await deleteDocument(tx, w, isId(c.req.query("id")) ? c.req.query("id")! : ""), base)),
    },
    {
      method: "get",
      path: `${base}/parties`,
      access: "person",
      handle: async (c, d) => {
        const out = await booksPage(c, d, async (tx, b) => ({ look: (await lookFor(tx, b)).look, parties: await listParties(tx, b.w, s.party) }));
        if (!out) return notFound(c);
        const { b, value } = out;
        const poster = b.role !== "viewer";
        const close = `${base}/parties`;
        const open = poster && value ? (c.req.query("new") === "1" ? "new" : value.parties.find((p) => p.id === c.req.query("party"))) : undefined;
        return c.html(
          <BooksFrame
            b={b}
            title={s.Parties}
            actions={
              poster ? (
                <a href={`${close}?new=1`} class={PRIMARY}>
                  <Icon name="plus" size={16} strokeWidth={2} />
                  Add {s.party}
                </a>
              ) : null
            }
          >
            {value ? (
              <div class="min-h-0 flex-1 overflow-auto pb-5" style={UNDER_TOOLBAR}>
                <SideBar s={s} path={b.shell.path} />
                <PartyList s={s} parties={value.parties} canPost={poster} look={value.look} />
              </div>
            ) : null}
            {value && open ? <PartyPanel s={s} party={open === "new" ? null : open} look={value.look} close={close} /> : null}
          </BooksFrame>,
        );
      },
    },
    {
      method: "post",
      path: `${base}/parties/save`,
      access: "person",
      partOf: `${base}/parties`,
      handle: async (c, d) => {
        const form = await c.req.parseBody();
        const id = isId(str(form.id)) ? str(form.id) : undefined;
        const input: PartyInput & { id?: string } =
          str(form.only) === "active"
            ? ({ id, active: str(form.active) === "yes" } as PartyInput & { id?: string })
            : {
                id,
                name: str(form.name),
                taxNumber: str(form.taxNumber),
                region: str(form.region),
                ownNumber: str(form.ownNumber),
                withholdingSection: str(form.withholdingSection),
                country: str(form.country),
                currency: str(form.currency),
                address: str(form.address),
                email: str(form.email),
              };
        return change(c, d, async (tx, w) => (await saveParty(tx, w, s.party, input), `${base}/parties`));
      },
    },
    {
      method: "get",
      path: `${base}/payments`,
      access: "person",
      handle: async (c, d) => {
        const out = await booksPage(c, d, async (tx, b) => {
          const { setup, look } = await lookFor(tx, b);
          const payments = await listPayments(tx, b.w, s.pay);
          if (b.role === "viewer" || c.req.query("new") !== "1") return { look, payments, form: null };
          const partyId = c.req.query("party") ?? "";
          const party = await partyOr(tx, b.w, partyId);
          const parties = (await listParties(tx, b.w, s.party)).filter((p) => p.active).map((p) => ({ id: p.id, label: p.name }));
          const accounts = (await listAccounts(tx, b.w))
            .filter((a) => a.active && a.kind === "asset" && (a.role === "bank" || a.role === "cash" || a.grp.includes("Cash and cash equivalents")))
            .map((a) => ({ id: a.id, label: `${a.code} · ${a.name}` }));
          const openDocs = party ? await openDocsOf(tx, b.w, s, party.id) : [];
          return { look, payments, form: { parties, accounts, partyId: party?.id ?? null, openDocs, foreign: party && party.currency !== setup.currency ? party.currency : null } };
        });
        if (!out) return notFound(c);
        const { b, value } = out;
        const poster = b.role !== "viewer";
        const close = `${base}/payments`;
        return c.html(
          <BooksFrame
            b={b}
            title={s.Pays}
            actions={
              poster ? (
                <a href={`${close}?new=1`} class={PRIMARY}>
                  <Icon name="plus" size={16} strokeWidth={2} />
                  {s.record}
                </a>
              ) : null
            }
          >
            {value ? (
              <div class="min-h-0 flex-1 overflow-auto pb-5" style={UNDER_TOOLBAR}>
                <SideBar s={s} path={b.shell.path} />
                <PaymentList s={s} payments={value.payments} canPost={poster} look={value.look} />
              </div>
            ) : null}
            {value?.form ? <PaymentPanel s={s} {...value.form} today={b.today} look={value.look} close={close} /> : null}
          </BooksFrame>,
        );
      },
    },
    {
      method: "get",
      path: `${base}/payments/open`,
      access: "person",
      partOf: `${base}/payments`,
      handle: async (c, d) => {
        const out = await inBooks(d.sql, whoOf(c, d), async (tx, w) => {
          if (!(await booksRoleOf(tx, w))) return null;
          const b = await booksSetup(tx, w);
          const party = await partyOr(tx, w, c.req.query("party") ?? "");
          return { look: lookOf(b, await companyFormats(tx, w.company)), openDocs: party ? await openDocsOf(tx, w, s, party.id) : [], foreign: party && party.currency !== b.currency ? party.currency : null };
        });
        if (!out) return notFound(c);
        return c.html(<Settles openDocs={out.openDocs} foreign={out.foreign} look={out.look} />);
      },
    },
    {
      method: "post",
      path: `${base}/payments/record`,
      access: "person",
      partOf: `${base}/payments`,
      handle: async (c, d) => {
        const form = await c.req.parseBody({ all: true });
        return change(c, d, async (tx, w) => {
          const b = await booksSetup(tx, w);
          const party = await partyOr(tx, w, str(form.party));
          const currency = party?.currency || b.currency;
          const amount = parseAmount(str(form.amount), currency);
          const withheld = parseAmount(str(form.withheld), currency);
          if (amount === null) throw new KernelError(`An amount ${AMOUNT}`);
          if (withheld === null) throw new KernelError(`${b.packed.withholding?.name ?? "What's withheld"} ${AMOUNT}`);
          const docs = list(form.doc);
          const allocations = list(form.settle).map((text, i) => {
            const n = parseAmount(text, currency);
            if (n === null) throw new KernelError(`What's settled ${AMOUNT}`);
            return { documentId: docs[i] ?? "", amount: n };
          });
          await recordPayment(tx, w, { kind: s.pay, partyId: party?.id ?? "", date: str(form.date), accountId: str(form.account), amount, withheld, memo: str(form.memo), rate: str(form.rate), allocations });
          return `${base}/payments`;
        });
      },
    },
    {
      method: "post",
      path: `${base}/payments/reverse`,
      access: "person",
      partOf: `${base}/payments`,
      handle: (c, d) =>
        change(c, d, async (tx, w) => {
          const id = c.req.query("id");
          if (!isId(id)) throw new KernelError(`That ${s.Pay.toLowerCase()} doesn't exist.`);
          await reversePayment(tx, w, id);
          return `${base}/payments`;
        }),
    },
    // A posted document as a PDF, for anyone who may see the books; a draft has none.
    {
      method: "get",
      path: `${base}/:id/pdf`,
      access: "person",
      handle: async (c, d) => {
        const id = c.req.param("id");
        if (!isId(id)) return notFound(c);
        const out = await inBooks(d.sql, whoOf(c, d), async (tx, w) => {
          if (!(await booksRoleOf(tx, w))) return null;
          try {
            const kind = (await getDocument(tx, w, id)).document.kind;
            if (kind !== s.doc && kind !== s.note) return null;
            return await documentPdf(tx, w, id);
          } catch (e) {
            if (e instanceof KernelError) return e.errors.join(" ");
            throw e;
          }
        });
        if (out === null || out === "That document doesn't exist.") return notFound(c);
        if (typeof out === "string") return c.text(out, 400);
        return c.body(out.bytes as Uint8Array<ArrayBuffer>, 200, { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${out.name}"` });
      },
    },
    {
      method: "get",
      path: `${base}/:id`,
      access: "person",
      handle: async (c, d) => {
        const id = c.req.param("id");
        const out = await booksPage(c, d, async (tx, b) => {
          if (!isId(id)) return null;
          let data: Awaited<ReturnType<typeof getDocument>>;
          try {
            data = await getDocument(tx, b.w, id);
          } catch (e) {
            if (e instanceof KernelError) return null;
            throw e;
          }
          if (data.document.kind !== s.doc && data.document.kind !== s.note) return null;
          const { setup, look } = await lookFor(tx, b);
          const editing = b.role !== "viewer" && data.document.status === "draft" && c.req.query("edit") === "1";
          const where = supplyOf(setup, data.party, data.document.place, s.name === "sales" ? "sale" : "purchase").where;
          return { data, look, where, choices: editing ? await editorChoices(tx, b, s, data.document.partyId) : null };
        });
        if (!out || !out.value) return notFound(c);
        const { b, value } = out;
        const doc = value.data.document;
        const what = doc.kind === s.note ? s.Note : s.Doc;
        return c.html(
          <BooksFrame b={b} title={doc.number ?? `Draft ${what.toLowerCase()}`}>
            <DocumentSheet s={s} data={value.data} look={value.look} canPost={b.role !== "viewer"} />
            {value.choices ? (
              <DocumentEditor
                s={s}
                kind={doc.kind}
                doc={{ ...doc, lines: value.data.lines }}
                parties={value.choices.parties}
                accounts={value.choices.accounts}
                against={value.choices.against}
                againstId={doc.againstId}
                partyId={doc.partyId}
                today={b.today}
                look={value.look}
                where={value.where}
                close={`${base}/${doc.id}`}
              />
            ) : null}
          </BooksFrame>,
        );
      },
    },
  ];
}

// Setup: everyone with the books reads it; an admin changes it, one field at a time, and says who else sees them.
const setupRoutes: RouteDef[] = [
  {
    method: "get",
    path: "/accounts/setup",
    access: "person",
    handle: async (c, d) => {
      const out = await booksPage(c, d, async (tx, b) => ({
        settings: await getBookSettings(tx, b.w),
        people: b.role === "admin" ? await booksPeople(tx, b.w) : [],
        look: (await lookFor(tx, b)).look,
      }));
      if (!out) return notFound(c);
      const { b, value } = out;
      return c.html(
        <BooksFrame b={b} title="Setup">
          {value ? <SetupPage settings={value.settings} people={value.people} look={value.look} admin={b.role === "admin"} /> : null}
        </BooksFrame>,
      );
    },
  },
  {
    method: "post",
    path: "/accounts/setup/change",
    access: "person",
    partOf: "/accounts/setup",
    handle: async (c, d) => {
      const form = await c.req.parseBody({ all: true });
      const asked: SettingsChange = {};
      if (form.prefix !== undefined) asked.prefix = { kind: str(form.kind), value: str(form.prefix) };
      for (const k of ["taxNumber", "region", "withholdingNumber"] as const) if (form[k] !== undefined) asked[k] = str(form[k]);
      if (form.nexus !== undefined) asked.nexus = list(form.nexus).filter(Boolean);
      let badRate = false;
      if (form.ownRates !== undefined) {
        // "5, 12.5, 20" in per cent, to the pack's scale; checked again by the books with the pack in hand.
        const parts = str(form.ownRates).split(/[,\s]+/).map((t) => t.replace(/%$/, "")).filter(Boolean);
        const scale = Number(str(form.rateScale)) || 10000;
        asked.ownRates = parts.map((t) => (/^\d+(\.\d+)?$/.test(t) ? Math.round((Number(t) * scale) / 100) : NaN));
        badRate = asked.ownRates.some((r) => Number.isNaN(r));
      }
      return change(c, d, async (tx, w) => {
        if (badRate) throw new KernelError("A rate is a per cent, like 5 or 12.5.");
        await changeBookSettings(tx, w, asked);
        return "/accounts/setup";
      });
    },
  },
  {
    method: "post",
    path: "/accounts/setup/role",
    access: "person",
    partOf: "/accounts/setup",
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const role = str(form.role);
      return change(c, d, async (tx, w) => {
        const id = c.req.query("person");
        if (!isId(id)) throw new KernelError("That person doesn't exist.");
        await setBooksRole(tx, w, id, role === "accountant" || role === "viewer" ? role : role === "none" ? null : (role as never));
        return "/accounts/setup";
      });
    },
  },
];

export const salesRoutes: RouteDef[] = [...sideRoutes(SIDES.sales), ...sideRoutes(SIDES.purchases), ...setupRoutes];
