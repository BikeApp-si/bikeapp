import { pgTable, uuid, text, timestamp, boolean, date, bigint, integer, jsonb, numeric, primaryKey, uniqueIndex, index, type AnyPgColumn } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { workspaces, people } from "./workspace";

// 0.7 · A1, the books (db/migrations/0050_books.sql). Amounts in paise (cents), debit or credit, never both.

export const bookAccounts = pgTable(
  "book_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    code: text("code").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // asset | liability | equity | income | expense
    grp: text("grp").notNull(), // its Schedule III heading ("Current assets › Trade receivables")
    taxRole: text("tax_role"), // the one account the kernel posts a kind of amount to (receivable, output_cgst, …)
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("book_accounts_code").on(t.workspaceId, t.code), uniqueIndex("book_accounts_role").on(t.workspaceId, t.taxRole).where(sql`${t.taxRole} is not null`)],
);

export const bookPeriods = pgTable(
  "book_periods",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    month: date("month").notNull(), // its first day
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by").references(() => people.id),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.month] })],
);

export const bookSeries = pgTable(
  "book_series",
  {
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    kind: text("kind").notNull(),
    year: integer("year").notNull(), // the year the financial year starts in
    prefix: text("prefix").notNull(),
    next: integer("next").notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.kind, t.year] })],
);

export const bookJournals = pgTable(
  "book_journals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    kind: text("kind").notNull().default("journal"),
    number: text("number"), // given when posted, from its series, never before
    date: date("date").notNull(),
    memo: text("memo").notNull().default(""),
    status: text("status").notNull().default("draft"), // draft | posted
    sourceId: uuid("source_id"), // the invoice, bill or payment it posts (A3, A4)
    reverses: uuid("reverses").references((): AnyPgColumn => bookJournals.id),
    reversedBy: uuid("reversed_by").references((): AnyPgColumn => bookJournals.id),
    createdBy: uuid("created_by").references(() => people.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    postedBy: uuid("posted_by").references(() => people.id),
    postedAt: timestamp("posted_at", { withTimezone: true }),
  },
  (t) => [index("book_journals_date").on(t.workspaceId, t.date)],
);

export const bookLines = pgTable(
  "book_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    journalId: uuid("journal_id").notNull().references(() => bookJournals.id),
    seq: integer("seq").notNull(),
    accountId: uuid("account_id").notNull().references(() => bookAccounts.id),
    debit: bigint("debit", { mode: "number" }).notNull().default(0),
    credit: bigint("credit", { mode: "number" }).notNull().default(0),
    memo: text("memo").notNull().default(""),
  },
  (t) => [index("book_lines_journal").on(t.journalId), index("book_lines_account").on(t.workspaceId, t.accountId)],
);

// A2: the company's details for its books (db/migrations/0051_book_settings.sql).
export const bookSettings = pgTable("book_settings", {
  workspaceId: uuid("workspace_id").primaryKey().references(() => workspaces.id),
  gstin: text("gstin").notNull().default(""),
  state: text("state").notNull().default(""), // the GST state code, "29" for Karnataka
  tan: text("tan").notNull().default(""),
  prefixes: jsonb("prefixes").$type<Record<string, string>>().notNull().default({}),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// A3 and A4: customers and suppliers, their documents, receipts and payments (db/migrations/0052_book_sales.sql).
export const bookParties = pgTable(
  "book_parties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    kind: text("kind").notNull(), // customer | supplier
    name: text("name").notNull(),
    gstin: text("gstin").notNull().default(""),
    state: text("state").notNull().default(""),
    address: text("address").notNull().default(""),
    email: text("email").notNull().default(""),
    pan: text("pan").notNull().default(""),
    tdsSection: text("tds_section").notNull().default(""),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("book_parties_name").on(t.workspaceId, t.kind, sql`lower(${t.name})`)],
);

export const bookDocuments = pgTable(
  "book_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    kind: text("kind").notNull(), // invoice | credit_note | bill | debit_note
    partyId: uuid("party_id").notNull().references(() => bookParties.id),
    number: text("number"), // ours, given when posted (a bill's is the supplier's, in partyRef)
    partyRef: text("party_ref").notNull().default(""),
    date: date("date").notNull(),
    dueDate: date("due_date"),
    placeOfSupply: text("place_of_supply").notNull().default(""),
    againstId: uuid("against_id").references((): AnyPgColumn => bookDocuments.id),
    memo: text("memo").notNull().default(""),
    status: text("status").notNull().default("draft"),
    taxable: bigint("taxable", { mode: "number" }).notNull().default(0),
    cgst: bigint("cgst", { mode: "number" }).notNull().default(0),
    sgst: bigint("sgst", { mode: "number" }).notNull().default(0),
    igst: bigint("igst", { mode: "number" }).notNull().default(0),
    roundOff: bigint("round_off", { mode: "number" }).notNull().default(0),
    total: bigint("total", { mode: "number" }).notNull().default(0),
    tdsSection: text("tds_section").notNull().default(""),
    tds: bigint("tds", { mode: "number" }).notNull().default(0),
    journalId: uuid("journal_id").references(() => bookJournals.id),
    createdBy: uuid("created_by").references(() => people.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    postedAt: timestamp("posted_at", { withTimezone: true }),
    // A6: the app, row and rule a draft was raised from, when a rule raised it.
    sourceCapabilityId: uuid("source_capability_id"),
    sourceRowId: uuid("source_row_id"),
    sourceRule: text("source_rule"),
  },
  (t) => [index("book_documents_party").on(t.workspaceId, t.partyId)],
);

export const bookDocumentLines = pgTable(
  "book_document_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    documentId: uuid("document_id").notNull().references(() => bookDocuments.id),
    seq: integer("seq").notNull(),
    description: text("description").notNull().default(""),
    hsn: text("hsn").notNull().default(""),
    quantity: numeric("quantity", { precision: 14, scale: 3 }).notNull().default("1"),
    unit: text("unit").notNull().default(""),
    rate: bigint("rate", { mode: "number" }).notNull().default(0), // paise for one
    gstRate: integer("gst_rate").notNull().default(0), // hundredths of a per cent: 1800 is 18%
    accountId: uuid("account_id").references(() => bookAccounts.id),
    taxable: bigint("taxable", { mode: "number" }).notNull().default(0),
    cgst: bigint("cgst", { mode: "number" }).notNull().default(0),
    sgst: bigint("sgst", { mode: "number" }).notNull().default(0),
    igst: bigint("igst", { mode: "number" }).notNull().default(0),
  },
  (t) => [index("book_document_lines_document").on(t.documentId)],
);

export const bookPayments = pgTable(
  "book_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    kind: text("kind").notNull(), // receipt | payment
    partyId: uuid("party_id").notNull().references(() => bookParties.id),
    number: text("number").notNull(),
    date: date("date").notNull(),
    accountId: uuid("account_id").notNull().references(() => bookAccounts.id),
    amount: bigint("amount", { mode: "number" }).notNull(), // what came in or went out
    tds: bigint("tds", { mode: "number" }).notNull().default(0), // tax deducted at source on top of it
    memo: text("memo").notNull().default(""),
    journalId: uuid("journal_id").notNull().references(() => bookJournals.id),
    reversedBy: uuid("reversed_by").references(() => bookJournals.id),
    createdBy: uuid("created_by").references(() => people.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("book_payments_party").on(t.workspaceId, t.partyId)],
);

export const bookAllocations = pgTable(
  "book_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull().references(() => workspaces.id),
    paymentId: uuid("payment_id").notNull().references(() => bookPayments.id),
    documentId: uuid("document_id").notNull().references(() => bookDocuments.id),
    amount: bigint("amount", { mode: "number" }).notNull(),
  },
  (t) => [index("book_allocations_document").on(t.documentId), index("book_allocations_payment").on(t.paymentId)],
);
