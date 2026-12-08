// CSV in (Bike 1's lib/csv.ts parseCsv, unchanged): a small RFC 4180 reader, comma separated, double quotes around
// values that contain commas or quotes. Blank lines are left out.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { value += '"'; i++; }
      else if (ch === '"') quoted = false;
      else value += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(value); value = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(value); value = "";
      if (row.some((v) => v !== "")) rows.push(row);
      row = [];
    } else value += ch;
  }
  row.push(value);
  if (row.some((v) => v !== "")) rows.push(row);
  return rows;
}
