import { datedOf, type Sheet } from "../../appfile/file.ts";
import { formatDay, type Formats } from "../../lib/format.ts";
import { cn } from "../kit.tsx";
import type { ViewRow } from "../pages/sheet.ts";
import { Pill } from "./grid.tsx";

// A dated sheet's row "In force" today or "From Nov 1" while still to come (M30); a ledger's entry another reverses,
// "Reversed" (M29).
export function RowTag({ sheet, row, f, large }: { sheet: Sheet; row: ViewRow; f: Formats; large?: boolean }) {
  const size = large ? "h-[22px] text-[13.5px]" : "h-[18px] text-[12px]";
  if (row.reversed) return <span class={cn("inline-flex shrink-0 items-center rounded-[4px] bg-fill px-1.5 font-medium text-muted", size)}>Reversed</span>;
  const d = datedOf(sheet);
  if (!d || !row.dated || row.dated === "past") return null;
  if (row.dated === "now") return <Pill tone="green" class={cn("shrink-0 font-medium", size)}>In force</Pill>;
  const from = row.cells.find((x) => x.column.id === d.from)?.value;
  return typeof from === "string" ? <Pill tone="blue" class={cn("shrink-0 font-medium", size)}>From {formatDay(from, f)}</Pill> : null;
}

