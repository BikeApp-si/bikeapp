// Sales and purchases share their screens (0.7, A3 and A4); this says which words and paths each uses.
export type Side = "sales" | "purchases";

export const SIDES = {
  sales: {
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
    record: "Record a receipt",
    accountKind: "income",
    owed: "Owes",
  },
  purchases: {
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
    record: "Record a payment",
    accountKind: "expense",
    owed: "Owed",
  },
} as const;
