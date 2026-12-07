// Everywhere (plan §9j, Accounts): for a company in a country with no pack yet, so it can start its books today. An
// IFRS-style chart and statements, and one tax with credit (a VAT or GST) at rates the company sets itself; no
// withholding, no place of supply. It holds no country's law, so there is nothing for an accountant to check in it.
import type { PackInput } from "./format.ts";

const A = (code: string, name: string, kind: PackInput["chart"][number]["kind"], grp: string, role?: string) => ({ code, name, kind, grp, ...(role ? { role } : {}) });

export const EVERYWHERE: PackInput = {
  id: "everywhere",
  version: 1,
  name: "Everywhere",
  currency: "USD",
  yearStart: 1,
  grouping: "standard",
  checked: null,
  regions: [],
  chart: [
    A("1000", "Cash", "asset", "Current assets › Cash and cash equivalents", "cash"),
    A("1010", "Bank", "asset", "Current assets › Cash and cash equivalents", "bank"),
    A("1100", "Trade receivables", "asset", "Current assets › Trade and other receivables", "receivable"),
    A("1200", "Tax recoverable", "asset", "Current assets › Trade and other receivables", "input_tax"),
    A("1300", "Inventories", "asset", "Current assets › Inventories"),
    A("1400", "Prepayments", "asset", "Current assets › Trade and other receivables"),
    A("1500", "Property, plant and equipment", "asset", "Non-current assets › Property, plant and equipment"),
    A("2000", "Trade payables", "liability", "Current liabilities › Trade and other payables", "payable"),
    A("2100", "Tax payable", "liability", "Current liabilities › Trade and other payables", "output_tax"),
    A("2200", "Accrued expenses", "liability", "Current liabilities › Trade and other payables"),
    A("2300", "Salaries payable", "liability", "Current liabilities › Trade and other payables"),
    A("2500", "Borrowings", "liability", "Non-current liabilities › Borrowings"),
    A("3000", "Share capital", "equity", "Equity › Share capital"),
    A("3100", "Retained earnings", "equity", "Equity › Retained earnings", "reserves"),
    A("4000", "Revenue", "income", "Revenue", "sales"),
    A("4100", "Other income", "income", "Other income"),
    A("4300", "Exchange gains", "income", "Other income", "fx_gain"),
    A("5000", "Cost of sales", "expense", "Cost of sales", "purchases"),
    A("5100", "Salaries and wages", "expense", "Operating expenses › Employee benefits"),
    A("5200", "Rent", "expense", "Operating expenses › Other operating expenses"),
    A("5300", "Professional fees", "expense", "Operating expenses › Other operating expenses"),
    A("5400", "Travel", "expense", "Operating expenses › Other operating expenses"),
    A("5500", "Office expenses", "expense", "Operating expenses › Other operating expenses"),
    A("5600", "Exchange losses", "expense", "Finance costs", "fx_loss"),
    A("5700", "Interest", "expense", "Finance costs"),
    A("5800", "Depreciation", "expense", "Operating expenses › Depreciation and amortisation"),
    A("5900", "Rounding", "expense", "Operating expenses › Other operating expenses", "round_off"),
    A("5910", "Exchange rounding", "expense", "Finance costs", "fx_rounding"),
  ],
  tax: {
    name: "Tax",
    pattern: "credit",
    companyRates: true,
    rates: [{ from: "1900-01-01", rates: [0] }],
    split: [
      { place: "same_region", parts: [{ name: "Tax", share: [1, 1], sale: "output_tax", purchase: "input_tax", tag: "tax" }] },
      { place: "other_region", parts: [{ name: "Tax", share: [1, 1], sale: "output_tax", purchase: "input_tax", tag: "tax" }] },
    ],
    lineRounding: 1,
    totalRounding: 1,
    itemCode: null,
  },
  withholding: null,
  numbers: { company: { name: "Tax number", check: "any" }, party: { name: "Tax number", check: "any" } },
  returns: [
    {
      id: "tax",
      name: "Tax return",
      boxes: [
        { id: "output", label: "Tax on sales", tags: ["sale:tax"], side: "sale" },
        { id: "input", label: "Tax on purchases", tags: ["purchase:tax"], side: "purchase" },
      ],
    },
  ],
  examples: [
    {
      name: "untaxed until the company sets its rates; exports carry none",
      input: { date: "2026-06-10", side: "sale", place: "abroad", lines: [{ quantity: 3, price: 100_00, rate: 0 }] },
      expect: { taxable: 300_00, total: 300_00 },
    },
    {
      name: "a rate the company hasn't set is refused",
      input: { date: "2026-06-10", side: "sale", place: "same_region", lines: [{ quantity: 1, price: 100_00, rate: 2000 }] },
      expect: { refused: "Line 1: Tax is one of 0% on that date." },
    },
  ],
};
