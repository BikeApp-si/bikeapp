// The chart of accounts a company in India starts its books with (0.7, A1), grouped under Schedule III of the
// Companies Act, 2013 (Division I). A starting point only: the company adds, renames and puts away accounts as it
// works. An account with a role is the one the kernel posts that kind of amount to: what customers owe goes to the
// receivable, the GST on a sale to the output tax accounts, TDS held back from a supplier to TDS payable (A3, A4).

export type ChartAccount = { code: string; name: string; kind: "asset" | "liability" | "equity" | "income" | "expense"; grp: string; role?: string };

export const INDIA_CHART: ChartAccount[] = [
  { code: "1100", name: "Cash in hand", kind: "asset", grp: "Current assets › Cash and cash equivalents", role: "cash" },
  { code: "1110", name: "Bank", kind: "asset", grp: "Current assets › Cash and cash equivalents", role: "bank" },
  { code: "1200", name: "Trade receivables", kind: "asset", grp: "Current assets › Trade receivables", role: "receivable" },
  { code: "1300", name: "Input CGST", kind: "asset", grp: "Current assets › Other current assets", role: "input_cgst" },
  { code: "1310", name: "Input SGST", kind: "asset", grp: "Current assets › Other current assets", role: "input_sgst" },
  { code: "1320", name: "Input IGST", kind: "asset", grp: "Current assets › Other current assets", role: "input_igst" },
  { code: "1400", name: "TDS receivable", kind: "asset", grp: "Current assets › Other current assets", role: "tds_receivable" },
  { code: "1500", name: "Advances to suppliers", kind: "asset", grp: "Current assets › Short-term loans and advances" },
  { code: "1600", name: "Inventories", kind: "asset", grp: "Current assets › Inventories" },
  { code: "1700", name: "Property, plant and equipment", kind: "asset", grp: "Non-current assets › Property, plant and equipment" },
  { code: "2100", name: "Trade payables", kind: "liability", grp: "Current liabilities › Trade payables", role: "payable" },
  { code: "2200", name: "Output CGST", kind: "liability", grp: "Current liabilities › Other current liabilities", role: "output_cgst" },
  { code: "2210", name: "Output SGST", kind: "liability", grp: "Current liabilities › Other current liabilities", role: "output_sgst" },
  { code: "2220", name: "Output IGST", kind: "liability", grp: "Current liabilities › Other current liabilities", role: "output_igst" },
  { code: "2300", name: "TDS payable", kind: "liability", grp: "Current liabilities › Other current liabilities", role: "tds_payable" },
  { code: "2400", name: "Salaries payable", kind: "liability", grp: "Current liabilities › Other current liabilities" },
  { code: "2500", name: "Advances from customers", kind: "liability", grp: "Current liabilities › Other current liabilities" },
  { code: "2600", name: "Long-term borrowings", kind: "liability", grp: "Non-current liabilities › Long-term borrowings" },
  { code: "3100", name: "Share capital", kind: "equity", grp: "Shareholders' funds › Share capital" },
  { code: "3200", name: "Reserves and surplus", kind: "equity", grp: "Shareholders' funds › Reserves and surplus", role: "reserves" },
  { code: "4100", name: "Revenue from operations", kind: "income", grp: "Revenue from operations", role: "sales" },
  { code: "4200", name: "Other income", kind: "income", grp: "Other income" },
  { code: "5100", name: "Purchases", kind: "expense", grp: "Expenses › Purchases of stock-in-trade", role: "purchases" },
  { code: "5200", name: "Salaries and wages", kind: "expense", grp: "Expenses › Employee benefits expense" },
  { code: "5300", name: "Rent", kind: "expense", grp: "Expenses › Other expenses" },
  { code: "5310", name: "Professional fees", kind: "expense", grp: "Expenses › Other expenses" },
  { code: "5320", name: "Travel", kind: "expense", grp: "Expenses › Other expenses" },
  { code: "5330", name: "Office expenses", kind: "expense", grp: "Expenses › Other expenses" },
  { code: "5400", name: "Interest", kind: "expense", grp: "Expenses › Finance costs" },
  { code: "5500", name: "Depreciation", kind: "expense", grp: "Expenses › Depreciation and amortisation expense" },
  { code: "4300", name: "Exchange gains", kind: "income", grp: "Other income", role: "fx_gain" },
  { code: "5600", name: "Exchange losses", kind: "expense", grp: "Expenses › Other expenses", role: "fx_loss" },
  { code: "5900", name: "Rounding off", kind: "expense", grp: "Expenses › Other expenses", role: "round_off" },
  { code: "5910", name: "Exchange rounding", kind: "expense", grp: "Expenses › Other expenses", role: "fx_rounding" },
];
