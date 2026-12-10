// A country pack (plan §9j, Accounts): a country's tax law as versioned data, never code. The ledger and the tax engine
// (books/tax.ts) are the same everywhere; a pack gives them the chart of accounts with its roles, the tax rates in
// force on each date, how a tax splits by place of supply, withholding sections, the checks on tax numbers, the
// return boxes (each a sum of tagged lines) and example cases (a document in, figures out) that must pass on every
// change. Checked by an accountant in that country before it is marked so.
import { z } from "zod";

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const role = z.string().regex(/^[a-z][a-z0-9_]*$/);

export const ChartAccount = z.object({
  code: z.string(),
  name: z.string(),
  kind: z.enum(["asset", "liability", "equity", "income", "expense"]),
  grp: z.string(),
  role: role.optional(),
});
export type ChartAccount = z.infer<typeof ChartAccount>;

// One part of a tax (CGST, SGST, IGST; VAT; a state's sales tax), and the accounts it goes to on each side. A part's
// share is a fraction of the rate: CGST is 1/2 of 18%. A purchase part with no account is a cost (tax without credit).
const Part = z.object({
  name: z.string(),
  share: z.tuple([z.number().int().positive(), z.number().int().positive()]).default([1, 1]),
  sale: role,
  purchase: role.nullable(),
  tag: z.string(),
});
export type Part = z.infer<typeof Part>;

// Where the supply is, seen from the company: in its own region (state), another region of the country, or abroad.
export const Place = z.enum(["same_region", "other_region", "abroad"]);
export type Place = z.infer<typeof Place>;

const span = z.tuple([z.number().int().min(0), z.number().int().positive()]);
const TaxNumber = z.object({ name: z.string(), check: z.string(), regionFrom: span.optional(), ownFrom: span.optional() });

export const Pack = z.object({
  id: z.string(),
  version: z.number().int().positive(),
  name: z.string(),
  currency: z.string().length(3),
  yearStart: z.number().int().min(1).max(12),
  grouping: z.enum(["standard", "indian"]).default("standard"),
  checked: z.object({ by: z.string(), on: day }).nullable(),
  // What 100% is in the pack's rates: 10000 counts in hundredths of a per cent (1800 is 18%); 100000 in thousandths,
  // for rates like New Jersey's 6.625% (6625). Every rate in the pack, a document's and the company's own use it.
  rateScale: z.number().int().refine((n) => [10000, 100000, 1000000].includes(n), "A rate scale is 10000, 100000 or 1000000.").default(10000),
  // The country's two-letter code, for telling a party abroad from one at home.
  country: z.string().length(2).optional(),
  // The country's regions (India's states with their GST codes); empty where place doesn't change the tax.
  regions: z.array(z.object({ code: z.string(), name: z.string() })).default([]),
  // What a region is called in plain words: "state" in India.
  regionWord: z.string().default("region"),
  // How the start of the books names its chart: "a chart of accounts under Schedule III".
  chartName: z.string().default("a standard chart of accounts"),
  chart: z.array(ChartAccount).min(1),
  tax: z.object({
    name: z.string(), // "GST", "VAT", "Sales tax"
    pattern: z.enum(["credit", "no_credit", "none"]),
    // The company sets its own rates (the Everywhere pack): they are allowed besides the pack's.
    companyRates: z.boolean().default(false),
    // The rates allowed on a date, in the pack's rate scale; the newest period that has begun applies.
    rates: z.array(z.object({ from: day, rates: z.array(z.number().int().min(0)) })).default([]),
    // Where the rate is set by where the customer is (US sales tax): each region's rate from a date, the newest that
    // has begun applying. A sale into a region takes that region's rate (or 0, or one of the company's own rates).
    regionRates: z.array(z.object({ region: z.string(), from: day, rate: z.number().int().min(0) })).default([]),
    // Tax is collected only where the company must collect it: its own region and the regions it names (TaxIn's
    // nexus). A sale into any other region carries none.
    nexus: z.boolean().default(false),
    // How the tax splits by place; a place not listed is taxed as abroad, and abroad with no row is untaxed.
    split: z.array(z.object({ place: Place, parts: z.array(Part).min(1) })).default([]),
    lineRounding: z.number().int().positive().default(1), // each part of each line, in minor units
    totalRounding: z.number().int().positive().default(1), // the document's total; the difference is kept as round off
    roundRole: role.optional(),
    itemCode: z.object({ name: z.string(), check: z.string() }).nullable().default(null), // HSN or SAC
    // Lines the law asks for on every invoice, printed under its totals (India: "Tax payable on reverse charge: No").
    invoiceLines: z.array(z.string()).default([]),
    // How input tax credit pays the tax on sales, by part's tag, where one part's credit may pay another's (India's
    // IGST, CGST and SGST). uses: each part's credit pays these parts' tax, its own first; first: the parts whose
    // credit is used up before any other's. Left out, each part's credit pays only its own tax (books/setoff.ts).
    setOff: z.object({ first: z.array(z.string()).default([]), uses: z.record(z.string(), z.array(z.string()).min(1)) }).nullable().default(null),
  }),
  withholding: z
    .object({
      name: z.string(), // "TDS"
      sections: z.array(z.object({ id: z.string(), label: z.string(), rate: z.number().int().min(0), refs: z.array(z.object({ from: day, ref: z.string() })) })),
      rounding: z.number().int().positive().default(1),
      payable: role, // what the company holds back from a supplier
      receivable: role, // what a customer holds back from the company
    })
    .nullable()
    .default(null),
  // The tax numbers: the company's and a party's (GSTIN), a party's own number (PAN) and the company's number for
  // what it withholds (TAN). regionFrom: the characters of a tax number that name its region (a GSTIN's first two);
  // ownFrom: those that are the party's own number (a GSTIN's PAN).
  numbers: z
    .object({
      company: TaxNumber.nullable().default(null),
      party: TaxNumber.nullable().default(null),
      partyOwn: TaxNumber.nullable().default(null),
      withholding: TaxNumber.nullable().default(null),
    })
    .default({ company: null, party: null, partyOwn: null, withholding: null }),
  // Each return box is a sum of the tagged tax lines posted in a span, on one side.
  returns: z.array(z.object({ id: z.string(), name: z.string(), boxes: z.array(z.object({ id: z.string(), label: z.string(), tags: z.array(z.string()), side: z.enum(["sale", "purchase"]) })) })).default([]),
  examples: z.array(z.lazy(() => Example)).default([]),
});
export type Pack = z.infer<typeof Pack>;
// A pack as written in its file: defaults may be left out.
export type PackInput = z.input<typeof Pack>;

export const TaxLineIn = z.object({ quantity: z.union([z.number(), z.string()]), price: z.number().int(), rate: z.number().int() });
export const TaxIn = z.object({
  date: day,
  side: z.enum(["sale", "purchase"]),
  place: Place,
  lines: z.array(TaxLineIn),
  withholding: z.object({ section: z.string(), amount: z.number().int().optional() }).optional(),
  // In another currency than the pack's: the total isn't rounded to the pack's rounding, only to the minor unit.
  foreign: z.boolean().optional(),
  // The region of supply's code (where the customer is), where the pack's rates are by region.
  region: z.string().optional(),
  // The other regions where the company collects tax, where the pack's tax.nexus is on; it always does in its own.
  nexus: z.array(z.string()).optional(),
});
export type TaxIn = z.infer<typeof TaxIn>;

const Example = z.object({
  name: z.string(),
  input: TaxIn,
  own: z.array(z.number().int().min(0)).optional(), // the company's own rates, where the pack lets it set them
  expect: z.object({
    lines: z.array(z.record(z.string(), z.number())).optional(), // per line: taxable and each part
    parts: z.record(z.string(), z.number()).optional(),
    taxable: z.number().optional(),
    roundOff: z.number().optional(),
    total: z.number().optional(),
    withheld: z.number().optional(),
    refused: z.string().optional(),
  }),
});
export type Example = z.infer<typeof Example>;
