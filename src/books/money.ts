// Money in the books: whole minor units (paise, cents, yen) of a currency, and turning an amount in one currency into
// another at a rate, exactly (no floating point), rounding half away from zero.

// How many minor digits each currency has (ISO 4217); the common ones.
export const DECIMALS: Record<string, number> = {
  AED: 2, ARS: 2, AUD: 2, BDT: 2, BHD: 3, BRL: 2, CAD: 2, CHF: 2, CLP: 0, CNY: 2, COP: 2, CZK: 2, DKK: 2, EGP: 2,
  EUR: 2, GBP: 2, HKD: 2, HUF: 2, IDR: 2, ILS: 2, INR: 2, ISK: 0, JOD: 3, JPY: 0, KES: 2, KRW: 0, KWD: 3, LKR: 2,
  MXN: 2, MYR: 2, NGN: 2, NOK: 2, NPR: 2, NZD: 2, OMR: 3, PHP: 2, PKR: 2, PLN: 2, QAR: 2, RON: 2, RUB: 2, SAR: 2,
  SEK: 2, SGD: 2, THB: 2, TND: 3, TRY: 2, TWD: 2, UAH: 2, USD: 2, VND: 0, ZAR: 2,
};

export const isKnownCurrency = (c: unknown): c is string => typeof c === "string" && Object.hasOwn(DECIMALS, c);
export const decimalsOf = (c: string) => DECIMALS[c] ?? 2;

// What a minor unit is called in a refusal: paise for rupees (as Bike 1 says), cents otherwise.
export const minorWord = (currency: string) => (currency === "INR" ? "paise" : "cents");

// A rate as people write it, "83.25": above zero, digits and at most one point.
const RATE = /^\d+(\.\d+)?$/;
export function readRate(rate: unknown): { num: bigint; scale: number } | null {
  if (typeof rate !== "string" || !RATE.test(rate.trim())) return null;
  const [whole, frac = ""] = rate.trim().split(".") as [string, string?];
  const num = BigInt(whole + frac);
  return num > 0n ? { num, scale: frac.length } : null;
}

// An amount in `from`'s minor units, in `to`'s minor units at a rate (units of `to` per one unit of `from`).
export function convert(amount: number, rate: string, from: string, to: string): number {
  const r = readRate(rate);
  if (!r) throw new Error(`Not a rate: ${rate}`);
  const top = BigInt(amount) * r.num * 10n ** BigInt(decimalsOf(to));
  const bottom = 10n ** BigInt(r.scale + decimalsOf(from));
  const neg = top < 0n;
  const abs = neg ? -top : top;
  const q = (abs * 2n + bottom) / (bottom * 2n); // half away from zero
  return Number(neg ? -q : q);
}

// "₹500", "$12.50", "¥1,200": whole amounts without their minor digits, as formatMoney writes them.
export function moneyText(minor: number, currency: string, grouping: "standard" | "indian" = "standard"): string {
  const d = decimalsOf(currency);
  const value = minor / 10 ** d;
  const whole = Number.isInteger(value);
  return new Intl.NumberFormat(grouping === "indian" ? "en-IN" : "en-US", { style: "currency", currency, minimumFractionDigits: whole ? 0 : d, maximumFractionDigits: d }).format(value);
}
