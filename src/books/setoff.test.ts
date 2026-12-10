import { describe, expect, it } from "vitest";
import { packOf } from "./packs/index.ts";
import { setOff, setOffRule } from "./setoff.ts";

// Setting off input tax credit against the tax on sales (India: CGST Act sections 49 and 49A, rule 88A). IGST credit
// goes first to IGST, then to CGST and SGST, and all of it before any CGST or SGST credit; CGST credit to CGST, then
// IGST; SGST credit to SGST, then IGST; CGST credit never to SGST, nor SGST credit to CGST. Amounts in paise.
const india = setOffRule(packOf("india"));
const of = (igst: number, cgst: number, sgst: number) => ({ igst, cgst, sgst });

// Every figure adds up: each head's tax is paid by credit or in cash, each credit is used or carried forward.
function adds(r: ReturnType<typeof setOff>) {
  for (const h of Object.keys(r.liability)) {
    const usedFrom = Object.values(r.used[h] ?? {}).reduce((n, x) => n + x, 0);
    const usedFor = Object.values(r.used).reduce((n, to) => n + (to[h] ?? 0), 0);
    expect(usedFor + r.cash[h]!).toBe(r.liability[h]);
    expect(usedFrom + r.carried[h]!).toBe(r.credit[h]);
    expect(r.paidByCredit[h]).toBe(usedFor);
  }
}

describe("setting off input tax credit (India)", () => {
  it("reads its order from the India pack", () => {
    expect(india).toEqual({ first: ["igst"], uses: { igst: ["igst", "cgst", "sgst"], cgst: ["cgst", "igst"], sgst: ["sgst", "igst"] } });
  });

  it("Malabar's November: IGST credit left over after IGST (₹4,896) pays part of CGST; ₹4,194 CGST and ₹9,090 SGST are left to pay", () => {
    // As the trading seed posts it: IGST ₹16,704 on sales to other states and ₹21,600 credit on Kitchenline's bill from
    // Maharashtra; CGST and SGST ₹9,090 each on sales in Kerala, with no CGST or SGST credit.
    const r = setOff(india, of(16_704_00, 9_090_00, 9_090_00), of(21_600_00, 0, 0));
    expect(r.used.igst).toEqual({ igst: 16_704_00, cgst: 4_896_00 });
    expect(r.cash).toEqual(of(0, 4_194_00, 9_090_00));
    expect(r.carried).toEqual(of(0, 0, 0));
    adds(r);
  });

  it("the same with CGST and SGST credit of their own: it pays their own tax after the IGST credit", () => {
    // IGST ₹10,000 on sales and ₹14,896 credit; CGST and SGST ₹20,000 each on sales and ₹10,910 credit each.
    const r = setOff(india, of(10_000_00, 20_000_00, 20_000_00), of(14_896_00, 10_910_00, 10_910_00));
    expect(r.used.igst).toEqual({ igst: 10_000_00, cgst: 4_896_00 });
    expect(r.used.cgst).toEqual({ cgst: 10_910_00 });
    expect(r.used.sgst).toEqual({ sgst: 10_910_00 });
    expect(r.cash).toEqual(of(0, 4_194_00, 9_090_00));
    expect(r.carried).toEqual(of(0, 0, 0));
    expect(r.paidByCredit).toEqual(of(10_000_00, 15_806_00, 10_910_00));
    adds(r);
  });

  it("Bike 1's April: IGST of ₹1,800 is paid from CGST credit; the rest of the CGST and SGST credit is carried forward", () => {
    const r = setOff(india, of(1800_00, 2025_00, 2025_00), of(0, 6300_00, 6300_00));
    expect(r.used.cgst).toEqual({ cgst: 2025_00, igst: 1800_00 });
    expect(r.used.sgst).toEqual({ sgst: 2025_00 });
    expect(r.cash).toEqual(of(0, 0, 0));
    expect(r.carried).toEqual(of(0, 2475_00, 4275_00));
    adds(r);
  });

  it("CGST credit never pays SGST, nor SGST credit CGST", () => {
    const r = setOff(india, of(0, 0, 3000_00), of(0, 5000_00, 0));
    expect(r.cash).toEqual(of(0, 0, 3000_00));
    expect(r.carried).toEqual(of(0, 5000_00, 0));
    const back = setOff(india, of(0, 3000_00, 0), of(0, 0, 5000_00));
    expect(back.cash).toEqual(of(0, 3000_00, 0));
    expect(back.carried).toEqual(of(0, 0, 5000_00));
  });

  it("CGST and SGST credit pay IGST after their own tax", () => {
    const r = setOff(india, of(5000_00, 1000_00, 1000_00), of(0, 1500_00, 4000_00));
    expect(r.used.cgst).toEqual({ cgst: 1000_00, igst: 500_00 });
    expect(r.used.sgst).toEqual({ sgst: 1000_00, igst: 3000_00 });
    expect(r.cash).toEqual(of(1500_00, 0, 0));
    adds(r);
  });

  it("IGST credit goes where CGST or SGST credit falls short, so none is stranded", () => {
    // CGST has its own credit for all its tax; SGST has none. IGST credit pays SGST and CGST credit pays CGST.
    const r = setOff(india, of(0, 5000_00, 5000_00), of(5000_00, 5000_00, 0));
    expect(r.used.igst).toEqual({ sgst: 5000_00 });
    expect(r.used.cgst).toEqual({ cgst: 5000_00 });
    expect(r.cash).toEqual(of(0, 0, 0));
    expect(r.carried).toEqual(of(0, 0, 0));
    adds(r);
  });

  it("IGST credit is used up before CGST or SGST credit, even where that leaves theirs to carry forward", () => {
    const r = setOff(india, of(0, 10_000_00, 10_000_00), of(30_000_00, 4000_00, 4000_00));
    expect(r.used.igst).toEqual({ cgst: 10_000_00, sgst: 10_000_00 });
    expect(r.used.cgst).toEqual({});
    expect(r.cash).toEqual(of(0, 0, 0));
    expect(r.carried).toEqual(of(10_000_00, 4000_00, 4000_00));
    adds(r);
  });

  it("with more credit notes than sales in a head, the tax given back is credit of that head", () => {
    const r = setOff(india, of(-2000_00, 3000_00, 3000_00), of(0, 0, 0));
    expect(r.liability).toEqual(of(0, 3000_00, 3000_00));
    expect(r.credit).toEqual(of(2000_00, 0, 0));
    expect(r.cash).toEqual(of(0, 1000_00, 3000_00));
    adds(r);
  });

  it("a credit given back to a supplier (a debit note) is tax to pay in its head", () => {
    const r = setOff(india, of(0, 0, 0), of(0, -500_00, -500_00));
    expect(r.cash).toEqual(of(0, 500_00, 500_00));
    adds(r);
  });

  it("is the same every time, whatever order the heads come in", () => {
    const a = setOff(india, { sgst: 20_000_00, igst: 10_000_00, cgst: 20_000_00 }, { cgst: 10_910_00, sgst: 10_910_00, igst: 14_896_00 });
    expect(a.cash).toEqual(of(0, 4_194_00, 9_090_00));
  });
});

describe("setting off where a pack says nothing (one tax, as VAT)", () => {
  it("each head's credit pays only its own tax", () => {
    const rule = setOffRule(packOf("everywhere"));
    const parts = Object.keys(rule.uses);
    expect(parts.length).toBeGreaterThan(0);
    for (const h of parts) expect(rule.uses[h]).toEqual([h]);
    const h = parts[0]!;
    const r = setOff(rule, { [h]: 1000_00 }, { [h]: 1500_00 });
    expect(r.cash).toEqual({ [h]: 0 });
    expect(r.carried).toEqual({ [h]: 500_00 });
  });
});
