// A small PDF writer: A4 pages of text and lines in Helvetica, with no browser and no package, so the open Bike can
// print on any server. Text is kept as written (streams aren't compressed), so tests can read it back. Characters
// outside Windows' Latin set print as "?".

export type Font = "regular" | "bold";
export type Op = { text: string; x: number; y: number; size: number; font?: Font; color?: string; align?: "left" | "right" } | { line: [number, number, number, number]; color?: string; width?: number };

export const A4 = { width: 595.28, height: 841.89 };

// Windows-1252 for the few characters above Latin-1 that reports use.
const WIN: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };

function encode(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = WIN[ch] ?? ch.codePointAt(0)!;
    const b = code < 256 && (code >= 32 || code === 9) ? code : 63;
    out += b === 40 || b === 41 || b === 92 ? `\\${String.fromCharCode(b)}` : b > 126 ? `\\${b.toString(8).padStart(3, "0")}` : String.fromCharCode(b);
  }
  return out;
}

// Helvetica's widths, near enough to right-align numbers and cut long cells: digits and most letters.
export function textWidth(s: string, size: number, font: Font = "regular"): number {
  let w = 0;
  for (const ch of s) w += /[0-9]/.test(ch) ? 0.556 : /[iljI.,:;'!|]/.test(ch) ? 0.26 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z]/.test(ch) ? 0.68 : ch === " " ? 0.278 : 0.53;
  return w * size * (font === "bold" ? 1.05 : 1);
}

// Cut to fit a width, ending in an ellipsis.
export function fit(s: string, width: number, size: number, font: Font = "regular"): string {
  if (textWidth(s, size, font) <= width) return s;
  let t = s;
  while (t && textWidth(`${t}…`, size, font) > width) t = t.slice(0, -1);
  return `${t}…`;
}

const rgb = (hex = "#0F172B") => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(" ");

function stream(ops: Op[]): string {
  return ops
    .map((o) => {
      if ("line" in o) {
        const [x1, y1, x2, y2] = o.line;
        return `${rgb(o.color)} RG ${o.width ?? 0.5} w ${x1} ${A4.height - y1} m ${x2} ${A4.height - y2} l S`;
      }
      const x = o.align === "right" ? o.x - textWidth(o.text, o.size, o.font) : o.x;
      return `BT /${o.font === "bold" ? "F2" : "F1"} ${o.size} Tf ${rgb(o.color)} rg ${x.toFixed(2)} ${(A4.height - o.y).toFixed(2)} Td (${encode(o.text)}) Tj ET`;
    })
    .join("\n");
}

// Each page's ops, with y measured from the top.
export function pdf(pages: Op[][], title: string): Uint8Array {
  const objs: string[] = [];
  const add = (s: string) => objs.push(s);
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const first = 5;
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${first + i * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  for (const [i, ops] of pages.entries()) {
    const content = stream(ops);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${first + i * 2 + 1} 0 R >>`);
    add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
  }
  add(`<< /Title (${encode(title)}) /Producer (Bike) >>`);
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, "latin1"));
}

// The text a PDF made here shows, in order: for tests.
export function pdfText(bytes: Uint8Array): string[] {
  const raw = Buffer.from(bytes).toString("latin1");
  return [...raw.matchAll(/\((.*?)(?<!\\)\) Tj/g)].map((m) =>
    m[1]!.replace(/\\([0-7]{3}|.)/g, (_, c: string) => {
      if (c.length === 1) return c;
      const b = parseInt(c, 8);
      return Object.entries(WIN).find(([, v]) => v === b)?.[0] ?? String.fromCharCode(b);
    }),
  );
}
