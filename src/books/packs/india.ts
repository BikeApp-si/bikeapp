// India (plan §9j: Bike 1's Accounts moved into a pack). GST by place of supply: CGST and SGST in the company's own
// state, IGST to another state or abroad; input tax credit on purchases; HSN or SAC on every line; each tax rounded to
// the paisa per line and the total to the rupee. TDS on what the company pays suppliers, by section, to the rupee.
//
// Rates, as Bike 1 checked them on Dec 5, 2026: from 22 September 2025 (the GST Council's two-rate structure) nil, 5%,
// 18% and 40%, with the special rates 0.1%, 0.25% and 3%; before that day 12% and 28% too. TDS from 1 April 2026 is
// in section 393(1) of the Income-tax Act, 2025, the 1961 Act's sections before; the rates stayed as they were. A
// chartered accountant reviews the pack before it is marked checked.
import { GST_STATES } from "../../lib/india.ts";
import type { PackInput } from "./format.ts";
import { INDIA_CHART } from "./india-chart.ts";

const SPECIAL = [10, 25, 300];
const OLD_ACT = "1961-04-01";
const NEW_ACT = "2026-04-01";
const tds = (id: string, label: string, rate: number, act1961: string, act2025: string) => ({
  id,
  label,
  rate,
  refs: [
    { from: OLD_ACT, ref: `Section ${act1961}` },
    { from: NEW_ACT, ref: `Section ${act2025}` },
  ],
});
const igst = { name: "IGST", share: [1, 1] as [number, number], sale: "output_igst", purchase: "input_igst", tag: "igst" };

// Bike 1's sales test, a month worked by hand: 10 hours of consulting at ₹2,500 and travel of ₹1,234.56.
const consulting = { quantity: "10", price: 2500_00, rate: 1800 };
const travel = { quantity: 1, price: 1234_56, rate: 500 };

export const INDIA: PackInput = {
  id: "india",
  version: 1,
  name: "India",
  currency: "INR",
  yearStart: 4,
  grouping: "indian",
  checked: null,
  country: "IN",
  regions: GST_STATES,
  regionWord: "state",
  chartName: "a chart of accounts under Schedule III",
  chart: INDIA_CHART,
  tax: {
    name: "GST",
    pattern: "credit",
    rates: [
      { from: "2017-07-01", rates: [0, 500, 1200, 1800, 2800, ...SPECIAL] },
      { from: "2025-09-22", rates: [0, 500, 1800, 4000, ...SPECIAL] },
    ],
    split: [
      {
        place: "same_region",
        parts: [
          { name: "CGST", share: [1, 2], sale: "output_cgst", purchase: "input_cgst", tag: "cgst" },
          { name: "SGST", share: [1, 2], sale: "output_sgst", purchase: "input_sgst", tag: "sgst" },
        ],
      },
      { place: "other_region", parts: [igst] },
      { place: "abroad", parts: [igst] },
    ],
    lineRounding: 1,
    totalRounding: 100,
    roundRole: "round_off",
    itemCode: { name: "HSN or SAC", check: "hsn" },
    invoiceLines: ["Tax payable on reverse charge: No"],
    // Input tax credit, set off as the CGST Act's sections 49(5) and 49A and rule 88A say: IGST credit pays IGST, then
    // CGST and SGST, and is used up before any CGST or SGST credit; CGST credit pays CGST, then IGST; SGST credit pays
    // SGST, then IGST. CGST credit never pays SGST, nor SGST credit CGST.
    setOff: { first: ["igst"], uses: { igst: ["igst", "cgst", "sgst"], cgst: ["cgst", "igst"], sgst: ["sgst", "igst"] } },
  },
  withholding: {
    name: "TDS",
    sections: [
      tds("contractor_individual", "Contractor, an individual or HUF (1%)", 100, "194C", "393(1) table 6(i)"),
      tds("contractor", "Contractor, any other (2%)", 200, "194C", "393(1) table 6(i)"),
      tds("professional", "Professional fees (10%)", 1000, "194J", "393(1) table 6(iii)(b)"),
      tds("technical", "Technical services (2%)", 200, "194J", "393(1) table 6(iii)(a)"),
      tds("rent_building", "Rent of land, building or furniture (10%)", 1000, "194-I", "393(1) table 2(ii)(b)"),
      tds("rent_machinery", "Rent of plant or machinery (2%)", 200, "194-I", "393(1) table 2(ii)(a)"),
      tds("commission", "Commission or brokerage (2%)", 200, "194H", "393(1) table 1(ii)"),
    ],
    rounding: 100,
    payable: "tds_payable",
    receivable: "tds_receivable",
  },
  numbers: {
    company: { name: "GSTIN", check: "gstin", regionFrom: [0, 2] },
    party: { name: "GSTIN", check: "gstin", regionFrom: [0, 2], ownFrom: [2, 12] },
    partyOwn: { name: "PAN", check: "pan" },
    withholding: { name: "TAN", check: "tan" },
  },
  returns: [
    {
      id: "gstr3b",
      name: "GSTR-3B",
      boxes: [
        { id: "3.1a_cgst", label: "3.1(a) Outward taxable supplies: central tax", tags: ["sale:cgst"], side: "sale" },
        { id: "3.1a_sgst", label: "3.1(a) Outward taxable supplies: state tax", tags: ["sale:sgst"], side: "sale" },
        { id: "3.1a_igst", label: "3.1(a) Outward taxable supplies: integrated tax", tags: ["sale:igst"], side: "sale" },
        { id: "4a5_cgst", label: "4(A)(5) All other input tax credit: central tax", tags: ["purchase:cgst"], side: "purchase" },
        { id: "4a5_sgst", label: "4(A)(5) All other input tax credit: state tax", tags: ["purchase:sgst"], side: "purchase" },
        { id: "4a5_igst", label: "4(A)(5) All other input tax credit: integrated tax", tags: ["purchase:igst"], side: "purchase" },
      ],
    },
  ],
  examples: [
    {
      name: "CGST and SGST in the company's state, rounded per line and to the rupee in total",
      input: { date: "2026-06-10", side: "sale", place: "same_region", lines: [consulting, travel] },
      expect: {
        lines: [
          { taxable: 25000_00, CGST: 2250_00, SGST: 2250_00 },
          { taxable: 1234_56, CGST: 30_86, SGST: 30_86 },
        ],
        taxable: 26234_56,
        parts: { CGST: 2280_86, SGST: 2280_86, IGST: 0 },
        roundOff: -28,
        total: 30796_00,
      },
    },
    {
      name: "IGST to another state, on an hour and a half",
      input: { date: "2026-06-10", side: "sale", place: "other_region", lines: [{ quantity: "1.5", price: 2000_00, rate: 1800 }] },
      expect: { taxable: 3000_00, parts: { IGST: 540_00 }, total: 3540_00 },
    },
    {
      name: "the rates in force on the date: 12% is gone from 22 September 2025",
      input: { date: "2026-06-10", side: "sale", place: "same_region", lines: [{ ...consulting, rate: 1200 }] },
      expect: { refused: "Line 1: GST is one of 0%, 0.1%, 0.25%, 3%, 5%, 18%, 40% on that date." },
    },
    {
      name: "an older invoice keeps 12%",
      input: { date: "2025-08-01", side: "sale", place: "same_region", lines: [{ ...consulting, rate: 1200 }] },
      expect: { parts: { CGST: 1500_00, SGST: 1500_00 }, total: 28000_00 },
    },
    {
      name: "a lawyer's bill: input tax in the state, TDS at 10% of the taxable value",
      input: { date: "2026-06-05", side: "purchase", place: "same_region", lines: [{ quantity: 1, price: 50000_00, rate: 1800 }], withholding: { section: "professional" } },
      expect: { parts: { CGST: 4500_00, SGST: 4500_00 }, total: 59000_00, withheld: 5000_00 },
    },
    {
      name: "TDS is to the rupee",
      input: { date: "2026-06-05", side: "purchase", place: "same_region", lines: [{ quantity: 1, price: 12345_67, rate: 0 }], withholding: { section: "contractor" } },
      expect: { withheld: 247_00 },
    },
    {
      name: "exempt and nil-rated lines carry no tax",
      input: { date: "2026-06-05", side: "sale", place: "other_region", lines: [{ quantity: 2, price: 100_00, rate: 0 }] },
      expect: { parts: { IGST: 0 }, total: 200_00 },
    },
  ],
};
