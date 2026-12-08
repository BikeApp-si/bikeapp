// Sales and Purchases share their pages (Bike 1's components/accounts/side.ts, A3 and A4); this says which words,
// kinds and addresses each uses.
import type { DocKind } from "../../books/documents.ts";
import type { PartyKind } from "../../books/parties.ts";
import type { PaymentKind } from "../../books/payments.ts";

export type SideName = "sales" | "purchases";

export type SideWords = {
  name: SideName;
  base: string;
  party: PartyKind;
  Party: string;
  Parties: string;
  doc: DocKind;
  Doc: string;
  Docs: string;
  note: DocKind;
  Note: string;
  pay: PaymentKind;
  Pay: string;
  Pays: string;
  record: string;
  accountKind: "income" | "expense";
  defaultAccount: string;
  owed: string;
};

export const SIDES: Record<SideName, SideWords> = {
  sales: {
    name: "sales",
    base: "/accounts/sales",
    party: "customer",
    Party: "Customer",
    Parties: "Customers",
    doc: "invoice",
    Doc: "Invoice",
    Docs: "Invoices",
    note: "credit_note",
    Note: "Credit note",
    pay: "receipt",
    Pay: "Receipt",
    Pays: "Receipts",
    record: "Record receipt",
    accountKind: "income",
    defaultAccount: "Sales",
    owed: "Owes",
  },
  purchases: {
    name: "purchases",
    base: "/accounts/purchases",
    party: "supplier",
    Party: "Supplier",
    Parties: "Suppliers",
    doc: "bill",
    Doc: "Bill",
    Docs: "Bills",
    note: "debit_note",
    Note: "Debit note",
    pay: "payment",
    Pay: "Payment",
    Pays: "Payments",
    record: "Record payment",
    accountKind: "expense",
    defaultAccount: "Purchases",
    owed: "Owed",
  },
};

// "GSTIN", "state", "TDS": what the company's pack calls things, so no page names a country's words itself.
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
