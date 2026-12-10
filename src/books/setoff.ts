// Setting off input tax credit against the tax on sales, for a tax return's span: how much of each part's tax is paid
// from credit, which credit pays it, what is left to pay in cash and what credit is carried forward. Pure, by the
// pack's rule (tax.setOff), so the same figures always give the same result. It reads the books, never writes them:
// the set-off is worked out for the return, not posted.
//
// The order (India: CGST Act sections 49(5) and 49A, rule 88A):
//   1. the parts named first (IGST) use up their credit before any other part's: their own tax, then the other parts
//      they may pay. Where the law leaves the order and proportion open (IGST credit across CGST and SGST), it goes
//      first where a part's own credit falls short, in the rule's order (CGST, then SGST), so no CGST or SGST credit is
//      left stranded that could have paid; anything still left goes on in the same order.
//   2. every other part's credit, in the rule's order: its own tax, then the parts it may pay (CGST, then IGST).
// A part with more given back on credit notes than charged has that tax as credit; a part with more credit given back
// to suppliers than taken has it as tax to pay.
import type { Pack } from "./packs/format.ts";

export type SetOffRule = { first: string[]; uses: Record<string, string[]> };
type Parts = Record<string, number>;
export type SetOffResult = {
  liability: Parts; // each part's tax on sales
  credit: Parts; // each part's input tax credit
  used: Record<string, Parts>; // used[from][to]: credit of `from` that pays tax of `to` (only what is used)
  paidByCredit: Parts; // each part's tax paid from credit, of any part
  cash: Parts; // each part's tax left to pay
  carried: Parts; // each part's credit left, carried forward
};

// The pack's rule; without one, each part's credit pays only its own tax.
export function setOffRule(pack: Pack): SetOffRule {
  const tags = [...new Set(pack.tax.split.flatMap((s) => s.parts.map((p) => p.tag)))];
  const given = pack.tax.setOff;
  const uses: Record<string, string[]> = {};
  for (const t of Object.keys(given?.uses ?? {})) uses[t] = given!.uses[t]!;
  for (const t of tags) uses[t] ??= [t];
  return { first: given?.first ?? [], uses };
}

export function setOff(rule: SetOffRule, sales: Parts, purchases: Parts): SetOffResult {
  const heads = [...new Set([...Object.keys(rule.uses), ...Object.keys(sales).sort(), ...Object.keys(purchases).sort()])];
  const each = (f: (h: string) => number): Parts => Object.fromEntries(heads.map((h) => [h, f(h)]));
  const out = (h: string) => sales[h] ?? 0;
  const inp = (h: string) => purchases[h] ?? 0;
  const liability = each((h) => Math.max(0, out(h)) + Math.max(0, -inp(h)));
  const credit = each((h) => Math.max(0, inp(h)) + Math.max(0, -out(h)));
  const left = { ...liability };
  const avail = { ...credit };
  const used: Record<string, Parts> = Object.fromEntries(heads.map((h) => [h, {}]));
  const give = (from: string, to: string, amount: number) => {
    if (amount <= 0) return;
    used[from]![to] = (used[from]![to] ?? 0) + amount;
    left[to]! -= amount;
    avail[from]! -= amount;
  };
  const usesOf = (h: string) => (rule.uses[h] ?? [h]).filter((t) => t in left);
  const first = rule.first.filter((h) => h in avail);
  for (const f of first) {
    // Where its own credit falls short: what a part's own (not first) credit can't pay.
    const short = (t: string) => (t === f || first.includes(t) ? left[t]! : Math.max(0, left[t]! - avail[t]!));
    for (const t of usesOf(f)) give(f, t, Math.min(avail[f]!, short(t)));
    for (const t of usesOf(f)) give(f, t, Math.min(avail[f]!, left[t]!));
  }
  for (const h of heads.filter((x) => !first.includes(x))) for (const t of usesOf(h)) give(h, t, Math.min(avail[h]!, left[t]!));
  return { liability, credit, used, paidByCredit: each((h) => liability[h]! - left[h]!), cash: left, carried: avail };
}
