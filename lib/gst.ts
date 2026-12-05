// The GST arithmetic on a document's lines (0.7, A3), pure, so the form shows as you type exactly what the kernel
// will post. Safe in the browser.

// Quantity in thousandths, so 1.5 hours × ₹2,000.00 is exactly ₹3,000.00.
export function milli(q: number | string): number | null {
  const s = String(q).trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  return Math.round(Number(s) * 1000);
}

export type TaxedLine = { taxable: number; cgst: number; sgst: number; igst: number };

// The pure GST arithmetic: the same lines and states always give the same figures.
export function taxLines(lines: { quantity: number | string; rate: number; gstRate: number }[], sameState: boolean) {
  const out: TaxedLine[] = lines.map((l) => {
    const taxable = Math.round(((milli(l.quantity) ?? 0) * l.rate) / 1000);
    if (sameState) {
      const half = Math.round((taxable * l.gstRate) / 20000);
      return { taxable, cgst: half, sgst: half, igst: 0 };
    }
    return { taxable, cgst: 0, sgst: 0, igst: Math.round((taxable * l.gstRate) / 10000) };
  });
  const sum = (k: keyof TaxedLine) => out.reduce((n, l) => n + l[k], 0);
  const exact = sum("taxable") + sum("cgst") + sum("sgst") + sum("igst");
  const total = Math.round(exact / 100) * 100;
  return { lines: out, taxable: sum("taxable"), cgst: sum("cgst"), sgst: sum("sgst"), igst: sum("igst"), roundOff: total - exact, total };
}

