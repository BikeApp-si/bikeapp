// India's GST state codes and the checks on a GSTIN and a TAN (0.7, A2). Safe in the browser: the Accounts setup
// shows the states, and the kernel checks what is saved.

// The GST state and union territory codes, as the GST portal lists them (25, Daman and Diu, became part of 26 in
// 2020; 28 is the old Andhra Pradesh and 97 is for other territories).
export const GST_STATES: { code: string; name: string }[] = [
  { code: "01", name: "Jammu and Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman and Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
  { code: "97", name: "Other Territory" },
];

export const stateName = (code: string) => GST_STATES.find((s) => s.code === code)?.name ?? null;

const CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

// The GSTIN's last character, worked out from the first 14 (the GST network's mod-36 check).
export function gstinCheckChar(first14: string) {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = CHARS.indexOf(first14[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36]!;
}

// What's wrong with a GSTIN, in plain words, or null when it's right: 15 characters, a state code, the PAN, the
// entity number, Z, and the check character.
export function gstinProblem(raw: string): string | null {
  const g = raw.trim().toUpperCase();
  if (!/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(g)) return "A GSTIN is 15 characters: the state's two digits, the PAN, then three more, such as 29ABCDE1234F1ZW.";
  if (!stateName(g.slice(0, 2))) return `A GSTIN starts with a state's code; ${g.slice(0, 2)} isn't one.`;
  if (gstinCheckChar(g.slice(0, 14)) !== g[14]) return "That GSTIN's last character doesn't match the rest. Check it for a typo.";
  return null;
}

// A TAN: four letters, five digits, a letter.
export const tanProblem = (raw: string) => (/^[A-Z]{4}\d{5}[A-Z]$/.test(raw.trim().toUpperCase()) ? null : "A TAN is four letters, five digits and a letter, such as BLRA12345B.");

// GST rates, in hundredths of a per cent (1800 is 18%), as data. From 22 September 2025 (the GST Council's two-rate
// structure): nil, 5%, 18% and 40%, with the special rates for precious stones (0.25%), gold and silver (3%) and
// supplies to merchant exporters (0.1%). Before that day 12% and 28% were rates too, so an older document keeps them.
// Checked Dec 5, 2026 against the Council's 22 Sept 2025 rates; the chartered accountant reviews them (plan.md §9c).
export const GST_TWO_RATES_FROM = "2025-09-22";
const SPECIAL = [10, 25, 300];
export function gstRatesOn(date: string): number[] {
  const main = date >= GST_TWO_RATES_FROM ? [0, 500, 1800, 4000] : [0, 500, 1200, 1800, 2800];
  return [...new Set([...main, ...SPECIAL])].sort((a, b) => a - b);
}
export const rateLabel = (hundredths: number) => `${hundredths / 100}%`;

// An HSN code (goods) or SAC (services, 99…): 4, 6 or 8 digits.
export const hsnProblem = (raw: string) => (/^(\d{4}|\d{6}|\d{8})$/.test(raw.trim()) ? null : "An HSN or SAC code is 4, 6 or 8 digits.");
