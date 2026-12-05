// Typed amounts in the books (0.7, A2): "1,500.50" or "1500" as paise, or null when it isn't an amount.
export function parseAmount(text: string): number | null {
  const t = text.replace(/[,\s₹$€£]/g, "");
  if (!t) return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

// Paise as a typed amount again: "1500.5" → "1500.50", nothing for zero.
export const amountText = (paise: number) => (paise ? (paise / 100).toFixed(2).replace(/\.00$/, "") : "");

export const KIND_LABELS: Record<string, string> = { asset: "Asset", liability: "Liability", equity: "Equity", income: "Income", expense: "Expense" };
export const JOURNAL_KINDS: Record<string, string> = { journal: "Journal", invoice: "Invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note", receipt: "Receipt", payment: "Payment", year_close: "Year-end close" };
