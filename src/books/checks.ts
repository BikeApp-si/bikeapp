// The checks a pack names for its tax numbers and item codes. A check is a format with its own arithmetic (a GSTIN's
// check character), so it lives in code by name; which one a country uses, and when, is the pack's.
import { gstinProblem, hsnProblem, tanProblem } from "../lib/india.ts";

const CHECKS: Record<string, (raw: string) => string | null> = {
  gstin: gstinProblem,
  hsn: hsnProblem,
  tan: tanProblem,
  pan: (raw) => (/^[A-Z]{5}\d{4}[A-Z]$/.test(raw.trim().toUpperCase()) ? null : "A PAN is five letters, four digits and a letter, such as ABCDE1234F."),
  ein: (raw) => (/^\d{2}-?\d{7}$/.test(raw.trim()) ? null : "An EIN is nine digits, such as 12-3456789."),
  any: (raw) => (raw.trim().length <= 40 ? null : "A tax number is at most 40 characters."),
};

export const knownCheck = (name: string) => name in CHECKS;

// What's wrong with a value under a named check, in plain words, or null when it's right.
export function checkProblem(name: string, raw: string): string | null {
  const check = CHECKS[name];
  if (!check) throw new Error(`No check called ${name}`);
  return check(raw);
}
