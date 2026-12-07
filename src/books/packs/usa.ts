// The USA (plan §9j, Accounts): sales tax without credit. A sale is taxed at the rate of the state the customer is in,
// and only where the company collects: its own state and the states it names (where it has nexus); elsewhere none.
// Sales tax on a purchase isn't reclaimed: it is part of the cost. No withholding. The company's tax number is its EIN.
//
// Rates are in thousandths of a per cent (rateScale 100000), so New Jersey's 6.625% is 6625. Only each state's
// statewide base rate is here (usa-states.ts, checked on its date); county, city and district rates vary by place, so
// the company adds its own combined rates (8.875% in New York City) and they are allowed in any state it collects in.
// The state rates hold from 1 January 2025 (Louisiana's rise to 5%); before that day only the company's own rates and
// 0% are allowed. Coming changes, from the same check: South Dakota back to 4.5% on 1 July 2027, DC to 7% on 1 October
// 2027. Not yet checked by a US accountant.
import type { PackInput } from "./format.ts";
import { US_STATES } from "./usa-states.ts";

const A = (code: string, name: string, kind: PackInput["chart"][number]["kind"], grp: string, role?: string) => ({ code, name, kind, grp, ...(role ? { role } : {}) });

const FROM = "2025-01-01";
// usa-states.ts counts in hundredths of a per cent (687.5 is 6.875%); the pack counts in thousandths.
const thousandths = (hundredths: number) => Math.round(hundredths * 10);
const CHANGES = [
  { region: "SD", from: "2027-07-01", rate: 4500 },
  { region: "DC", from: "2027-10-01", rate: 7000 },
];

const tax = { name: "Sales tax", share: [1, 1] as [number, number], sale: "sales_tax_payable", purchase: null, tag: "sales_tax" };
const T = "Sales tax";

export const USA: PackInput = {
  id: "usa",
  version: 1,
  name: "USA",
  currency: "USD",
  yearStart: 1,
  grouping: "standard",
  checked: null,
  rateScale: 100000,
  country: "US",
  regions: US_STATES.map((s) => ({ code: s.code, name: s.name })),
  regionWord: "state",
  chartName: "a US chart of accounts",
  chart: [
    A("1000", "Cash", "asset", "Current assets › Cash and cash equivalents", "cash"),
    A("1010", "Checking account", "asset", "Current assets › Cash and cash equivalents", "bank"),
    A("1100", "Accounts receivable", "asset", "Current assets › Accounts receivable", "receivable"),
    A("1200", "Inventory", "asset", "Current assets › Inventory"),
    A("1300", "Prepaid expenses", "asset", "Current assets › Prepaid expenses and other current assets"),
    A("1500", "Property and equipment", "asset", "Property and equipment"),
    A("1510", "Accumulated depreciation", "asset", "Property and equipment"),
    A("2000", "Accounts payable", "liability", "Current liabilities › Accounts payable", "payable"),
    A("2100", "Sales tax payable", "liability", "Current liabilities › Accrued liabilities", "sales_tax_payable"),
    A("2200", "Accrued expenses", "liability", "Current liabilities › Accrued liabilities"),
    A("2300", "Payroll liabilities", "liability", "Current liabilities › Accrued liabilities"),
    A("2400", "Customer deposits", "liability", "Current liabilities › Other current liabilities"),
    A("2500", "Long-term debt", "liability", "Long-term liabilities"),
    A("3000", "Common stock", "equity", "Stockholders' equity"),
    A("3100", "Retained earnings", "equity", "Stockholders' equity", "reserves"),
    A("4000", "Sales", "income", "Revenue", "sales"),
    A("4100", "Other income", "income", "Other income"),
    A("4300", "Exchange gains", "income", "Other income", "fx_gain"),
    A("5000", "Cost of goods sold", "expense", "Cost of goods sold", "purchases"),
    A("6000", "Salaries and wages", "expense", "Operating expenses"),
    A("6100", "Payroll taxes", "expense", "Operating expenses"),
    A("6200", "Rent", "expense", "Operating expenses"),
    A("6300", "Professional fees", "expense", "Operating expenses"),
    A("6400", "Travel", "expense", "Operating expenses"),
    A("6500", "Office expenses", "expense", "Operating expenses"),
    A("6600", "Depreciation", "expense", "Operating expenses"),
    A("7000", "Interest expense", "expense", "Other expenses"),
    A("7100", "Exchange losses", "expense", "Other expenses", "fx_loss"),
    A("7200", "Rounding", "expense", "Other expenses", "round_off"),
    A("7210", "Exchange rounding", "expense", "Other expenses", "fx_rounding"),
    A("8000", "Income tax expense", "expense", "Income tax expense"),
  ],
  tax: {
    name: T,
    pattern: "no_credit",
    companyRates: true,
    rates: [{ from: "1900-01-01", rates: [0] }],
    regionRates: [...US_STATES.map((s) => ({ region: s.code, from: FROM, rate: thousandths(s.rate) })), ...CHANGES],
    nexus: true,
    split: [
      { place: "same_region", parts: [tax] },
      { place: "other_region", parts: [tax] },
    ],
    lineRounding: 1,
    totalRounding: 1,
    roundRole: "round_off",
    itemCode: null,
  },
  withholding: null,
  numbers: { company: { name: "EIN", check: "ein" }, party: { name: "Tax ID", check: "any" } },
  returns: [{ id: "sales_tax", name: "Sales tax report", boxes: [{ id: "collected", label: "Sales tax collected", tags: ["sale:sales_tax"], side: "sale" }] }],
  examples: [
    {
      name: "a sale in the company's own state: California's 7.25%",
      input: { date: "2026-06-10", side: "sale", place: "same_region", region: "CA", lines: [{ quantity: 10, price: 120_00, rate: 7250 }] },
      expect: { taxable: 1200_00, parts: { [T]: 87_00 }, total: 1287_00 },
    },
    {
      name: "New Jersey's 6.625%, each line rounded to the cent",
      input: {
        date: "2026-06-10",
        side: "sale",
        place: "other_region",
        region: "NJ",
        nexus: ["NJ"],
        lines: [
          { quantity: 1, price: 199_99, rate: 6625 },
          { quantity: 1, price: 1_10, rate: 6625 },
          { quantity: 1, price: 1_10, rate: 6625 },
          { quantity: 1, price: 1_10, rate: 6625 },
        ],
      },
      // 13.2493 → 13.25 and 0.0729 → 0.07 three times: 13.46, where the total at once would be 13.47.
      expect: {
        lines: [
          { taxable: 199_99, [T]: 13_25 },
          { taxable: 1_10, [T]: 7 },
          { taxable: 1_10, [T]: 7 },
          { taxable: 1_10, [T]: 7 },
        ],
        parts: { [T]: 13_46 },
        total: 216_75,
      },
    },
    {
      name: "Oregon has no sales tax",
      input: { date: "2026-06-10", side: "sale", place: "other_region", region: "OR", nexus: ["OR"], lines: [{ quantity: 2, price: 50_00, rate: 0 }] },
      expect: { parts: { [T]: 0 }, total: 100_00 },
    },
    {
      name: "a sale into a state where the company doesn't collect carries none",
      input: { date: "2026-06-10", side: "sale", place: "other_region", region: "TX", nexus: ["NJ"], lines: [{ quantity: 1, price: 500_00, rate: 6250 }] },
      expect: { refused: "Line 1: the company doesn't collect sales tax in Texas, so the rate is 0%." },
    },
    {
      name: "the same sale at 0%",
      input: { date: "2026-06-10", side: "sale", place: "other_region", region: "TX", nexus: ["NJ"], lines: [{ quantity: 1, price: 500_00, rate: 0 }] },
      expect: { parts: { [T]: 0 }, total: 500_00 },
    },
    {
      name: "a purchase: the sales tax charged is part of its cost, not reclaimed",
      input: { date: "2026-06-10", side: "purchase", place: "same_region", lines: [{ quantity: 1, price: 1000_00, rate: 7250 }] },
      expect: { taxable: 1000_00, parts: { [T]: 72_50 }, total: 1072_50 },
    },
    {
      name: "the company's own combined rate in New York City, 8.875%, half a cent rounded up",
      input: { date: "2026-06-10", side: "sale", place: "same_region", region: "NY", lines: [{ quantity: 1, price: 100_00, rate: 8875 }] },
      own: [8875],
      expect: { parts: { [T]: 8_88 }, total: 108_88 },
    },
    {
      name: "South Dakota's 4.2% holds until 30 June 2027",
      input: { date: "2027-06-30", side: "sale", place: "same_region", region: "SD", lines: [{ quantity: 1, price: 100_00, rate: 4200 }] },
      expect: { parts: { [T]: 4_20 }, total: 104_20 },
    },
    {
      name: "and is 4.5% from 1 July 2027",
      input: { date: "2027-07-01", side: "sale", place: "same_region", region: "SD", lines: [{ quantity: 1, price: 100_00, rate: 4200 }] },
      expect: { refused: "Line 1: Sales tax in South Dakota is one of 0%, 4.5% on that date." },
    },
    {
      name: "an export carries no sales tax",
      input: { date: "2026-06-10", side: "sale", place: "abroad", lines: [{ quantity: 1, price: 300_00, rate: 0 }] },
      expect: { taxable: 300_00, total: 300_00 },
    },
  ],
};
