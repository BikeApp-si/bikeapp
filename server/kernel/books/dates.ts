// The financial year and month a date falls in (0.7, A1). Dates are YYYY-MM-DD; yearStart is the year's first month.

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(d: unknown): d is string {
  if (typeof d !== "string" || !ISO.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}

// The year the financial year starts in: 2026 for 2027-01-15 when the year starts in April.
export function yearOf(d: string, yearStart: number) {
  const y = Number(d.slice(0, 4));
  const m = Number(d.slice(5, 7));
  return m >= yearStart ? y : y - 1;
}

// How a number series names the year: "26-27" for April to March, "2026" for a calendar year.
export function yearLabel(year: number, yearStart: number) {
  return yearStart === 1 ? String(year) : `${String(year % 100).padStart(2, "0")}-${String((year + 1) % 100).padStart(2, "0")}`;
}

// The first day of the month a date is in.
export const monthOf = (d: string) => `${d.slice(0, 7)}-01`;

// The first and last day of a financial year.
export function yearSpan(year: number, yearStart: number) {
  const from = `${year}-${String(yearStart).padStart(2, "0")}-01`;
  const end = new Date(Date.UTC(year + 1, yearStart - 1, 1) - 86_400_000).toISOString().slice(0, 10);
  return { from, to: end };
}
