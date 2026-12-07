import { describe, expect, it } from "vitest";
import { knownCheck } from "./checks.ts";
import { Pack } from "./packs/format.ts";
import { INDIA } from "./packs/india.ts";
import { PACKS, packForCountry } from "./packs/index.ts";
import { computeTax, runExamples, sectionRef, taxPostings } from "./tax.ts";

// The tax engine and the packs (plan §9j, Accounts): one engine for every country, each country's law as data, and
// every pack's example cases run on every change. Bike 1's GST and TDS tests are India's example cases now.

const india = Pack.parse(INDIA);
const consulting = { quantity: "10", price: 2500_00, rate: 1800 };
const travel = { quantity: 1, price: 1234_56, rate: 500 };

describe("every pack", () => {
  it("reads as a pack, names only checks and roles that exist, and passes its example cases", () => {
    for (const pack of Object.values(PACKS)) {
      expect(runExamples(pack), pack.id).toEqual([]);
      const roles = new Set(pack.chart.map((a) => a.role).filter(Boolean));
      const named = [...pack.tax.split.flatMap((s) => s.parts.flatMap((p) => [p.sale, p.purchase])), pack.tax.roundRole, pack.withholding?.payable, pack.withholding?.receivable];
      for (const r of named) if (r) expect(roles.has(r), `${pack.id}: ${r}`).toBe(true);
      for (const c of [pack.tax.itemCode?.check, pack.numbers.company?.check, pack.numbers.party?.check]) if (c) expect(knownCheck(c), c).toBe(true);
      expect(new Set(pack.chart.map((a) => a.code)).size).toBe(pack.chart.length);
    }
  });

  it("is refused when its example cases don't hold", () => {
    const wrong = Pack.parse({ ...india, examples: [{ ...india.examples[0]!, expect: { total: 1 } }] });
    expect(runExamples(wrong)).toEqual([`${india.examples[0]!.name}: total 3079600`]);
  });
});

describe("the pack a company starts on", () => {
  it("is its country's, else Everywhere", () => {
    expect(packForCountry("IN").id).toBe("india");
    expect(packForCountry("DE").id).toBe("everywhere");
    expect(packForCountry(null).id).toBe("everywhere");
  });
});

describe("a company's own rates", () => {
  it("are allowed where the pack lets the company set them, and nowhere else", () => {
    const vat = (pack: Pack, own: number[]) => computeTax(pack, { date: "2026-06-10", side: "sale", place: "same_region", lines: [{ quantity: 1, price: 100_00, rate: 2000 }] }, own);
    expect(vat(PACKS.everywhere!, [2000])).toMatchObject({ parts: { Tax: 20_00 }, total: 120_00 });
    expect(() => vat(india, [2000])).toThrow(/GST is one of/);
  });
});

describe("GST on a tax invoice", () => {
  it("is CGST and SGST in the company's state, IGST outside it, rounded per line and to the rupee in total", () => {
    const same = computeTax(india, { date: "2026-06-10", side: "sale", place: "same_region", lines: [consulting, travel] });
    expect(same.lines).toEqual([
      { taxable: 25000_00, parts: { CGST: 2250_00, SGST: 2250_00 } },
      { taxable: 1234_56, parts: { CGST: 30_86, SGST: 30_86 } },
    ]);
    expect(same).toMatchObject({ taxable: 26234_56, parts: { CGST: 2280_86, SGST: 2280_86 }, roundOff: -28, total: 30796_00 });
    expect(computeTax(india, { date: "2026-06-10", side: "sale", place: "other_region", lines: [{ quantity: "1.5", price: 2000_00, rate: 1800 }] })).toMatchObject({ taxable: 3000_00, parts: { IGST: 540_00 }, total: 3540_00 });
    // Same lines, same figures.
    expect(computeTax(india, { date: "2026-06-10", side: "sale", place: "same_region", lines: [consulting, travel] })).toEqual(same);
  });

  it("rounds the total to the rupee only in rupees; in another currency, to the cent", () => {
    const usd = computeTax(india, { date: "2026-06-10", side: "sale", place: "abroad", lines: [{ quantity: 1, price: 333_33, rate: 0 }], foreign: true });
    expect(usd).toMatchObject({ total: 333_33, roundOff: 0 });
  });

  it("takes the rates in force on its date", () => {
    expect(() => computeTax(india, { date: "2026-06-10", side: "sale", place: "same_region", lines: [{ ...consulting, rate: 1200 }] })).toThrow("Line 1: GST is one of 0%, 0.1%, 0.25%, 3%, 5%, 18%, 40% on that date.");
    expect(computeTax(india, { date: "2025-08-01", side: "sale", place: "same_region", lines: [{ ...consulting, rate: 1200 }] }).total).toBe(28000_00);
  });

  it("posts each part to its account by role, tagged for the returns", () => {
    const t = computeTax(india, { date: "2026-06-10", side: "purchase", place: "same_region", lines: [consulting] });
    expect(taxPostings(india, "purchase", "same_region", t)).toEqual([
      { role: "input_cgst", amount: 2250_00, tag: "purchase:cgst", part: "CGST" },
      { role: "input_sgst", amount: 2250_00, tag: "purchase:sgst", part: "SGST" },
    ]);
  });
});

describe("TDS by section", () => {
  it("is the section's rate on the taxable value, to the rupee", () => {
    const tds = (price: number, section?: string) => computeTax(india, { date: "2026-06-05", side: "purchase", place: "same_region", lines: [{ quantity: 1, price, rate: 0 }], ...(section ? { withholding: { section } } : {}) }).withheld;
    expect(tds(50000_00, "professional")).toBe(5000_00);
    expect(tds(12345_67, "contractor")).toBe(247_00);
    expect(tds(12345_67)).toBe(0);
  });

  it("names the law in force on the date", () => {
    expect(sectionRef(india, "professional", "2026-03-31")).toBe("Section 194J");
    expect(sectionRef(india, "professional", "2026-04-01")).toBe("Section 393(1) table 6(iii)(b)");
  });
});
