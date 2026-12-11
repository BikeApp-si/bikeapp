// The one table every page uses (T1), from Bike 1's components/table: full width with no card, 36 px rows, a line
// under each row and a lighter one between columns, a white header that stays put while the page scrolls. Its first
// column is the 40 px check column, so a checkbox's centre is 20 px in (on the top bar's icon); the next column has no
// left padding, so its content starts 40 px in (on the page name).
import type { Child } from "hono/jsx";
import type { Step } from "../../appfile/file.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { initials, tileOf } from "./look.ts";

export const GRID = cn(
  "w-full border-separate border-spacing-0 text-[15px]",
  "[&_td]:h-9 [&_td]:border-b [&_td]:border-r [&_td]:border-b-line [&_td]:border-r-[#EEF0F3] [&_td]:px-2.5 [&_td]:whitespace-nowrap",
  "[&_th]:h-9 [&_th]:border-b [&_th]:border-r [&_th]:border-b-line [&_th]:border-r-[#EEF0F3] [&_th]:px-2.5 [&_th]:text-left [&_th]:text-[14.5px] [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-muted",
  "[&_thead_th]:sticky [&_thead_th]:top-[var(--table-top,0px)] [&_thead_th]:z-[2] [&_thead_th]:bg-white",
  "[&_tr>:nth-child(2)]:pl-0 [&_tr>:last-child]:border-r-0",
);

export function Grid({ label, children, class: extra, style }: { label?: string; children?: Child; class?: string; style?: string }) {
  return (
    <table aria-label={label} class={cn(GRID, extra)} {...(style ? { style } : {})}>
      {children}
    </table>
  );
}

// The check column's cells: 40 px, centred, no line on their right.
export const CHECK = "w-10 min-w-10 !border-r-0 !px-0 text-center align-middle";
// A body row: white, the sidebar's grey on hover; the check column shows its box on hover.
export const ROW = "group/row bg-white hover:bg-page";
// The row a table's totals sit in: muted, no line under it.
export const FOOT = "bg-white text-[14.5px] text-muted [&>td]:border-b-0 [&>td]:border-r-0";
// The line above a table: 44 px, controls as quiet words; a table under it pins its header below it.
export const TOOLBAR = "sticky top-0 left-0 z-[3] flex h-11 shrink-0 items-center gap-0.5 border-b border-line bg-white pr-4 pl-1";
export const UNDER_TOOLBAR = "--table-top: 44px";
// A quiet word on the toolbar.
export const QUIET = "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav hover:text-ink";

// A header cell: the column type's grey icon, then its name; the sorted column in ink with its arrow. href: the
// address that sorts by it.
// width: the person's own width for it, in px; resize: the address its edge's drag saves the new width to (table-keys.js);
// cap: the table's variable its cells' text is held to, moved with a drag.
export function Head({ icon, sorted, right, href, children, class: extra, width, resize, cap }: { icon?: string | null; sorted?: "asc" | "desc" | null; right?: boolean; href?: string; children?: Child; class?: string; width?: number | undefined; resize?: string | undefined; cap?: string }) {
  const inner = (
    <span class={cn("flex items-center gap-1.5", right && "justify-end")}>
      {icon ? <Icon name={icon} size={14} color={sorted ? "#45556C" : "#90A1B9"} /> : null}
      {children}
      {sorted ? <Icon name={sorted === "desc" ? "arrow-up" : "arrow-down"} size={13} color="#62748E" /> : null}
    </span>
  );
  return (
    <th class={cn(sorted && "!text-ink", resize && "group/th", extra)} {...(cap ? { "data-cap": cap } : {})} {...(sorted ? { "aria-sort": sorted === "asc" ? "ascending" : "descending" } : {})} {...(width ? { style: `width:${width}px;min-width:${width}px;max-width:${width}px` } : {})}>
      {href ? (
        <a href={href} class="block hover:text-ink" hx-boost="true">
          {inner}
        </a>
      ) : (
        inner
      )}
      {resize ? <span role="separator" aria-orientation="vertical" data-resize={resize} class="absolute top-0 -right-1 z-[1] h-full w-2 cursor-col-resize opacity-0 group-hover/th:opacity-100 after:absolute after:inset-y-1.5 after:left-[3px] after:w-0.5 after:rounded-full after:bg-primary-border" /> : null}
    </th>
  );
}

// A row's checkbox: shown on the row under the mouse, and on every row once one is selected (Alpine's `picked`).
export function RowCheck({ id, label }: { id: string; label: string }) {
  return (
    <input
      type="checkbox"
      name="row"
      value={id}
      aria-label={label}
      x-model="picked"
      class="mx-auto block size-[15px] cursor-pointer rounded-[4px] border-[#CAD5E2] accent-primary opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
      {...{ ":class": "picked.length ? '!opacity-100' : ''" }}
    />
  );
}

// The header's box: picks every row shown (or none), and is ticked while they all are.
export function AllCheck() {
  const all = "[...$root.querySelectorAll('tbody [name=row]')].map((e) => e.value)";
  return (
    <input
      type="checkbox"
      aria-label="Select all"
      class="mx-auto block size-[15px] cursor-pointer rounded-[4px] border-[#CAD5E2] accent-primary opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100"
      {...{ "@change": `picked = $event.target.checked ? ${all} : []`, ":checked": `picked.length > 0 && picked.length === ${all}.length`, ":class": "picked.length ? '!opacity-100' : ''" }}
    />
  );
}

// A row's name with its initials tile, in a soft colour that stays with the row. The initials are drawn, not
// written, so they are never part of the row's text.
export function TitleTile({ id, name, children }: { id: string; name: string; children?: Child }) {
  const [bg, fg] = tileOf(id);
  return (
    <span class="inline-flex max-w-full items-center gap-2 font-medium">
      <span aria-hidden="true" data-initials={initials(name)} class="inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] text-[11px] font-semibold before:content-[attr(data-initials)]" style={`background:${bg};color:${fg}`} />
      <span class="truncate">{children ?? name}</span>
    </span>
  );
}

export type Tone = "grey" | "blue" | "green" | "orange" | "yellow" | "violet" | "done";

// Pill colours, from the screens (6a, 8a, 8d). violet reads as the light primary (blue).
const TONES: Record<Tone, string> = {
  grey: "bg-[#E2E8F0] text-[#62748E]",
  blue: "bg-[#E3EDFD] text-primary-text",
  green: "bg-[#DDF6E2] text-[#18794E]",
  orange: "bg-[#FDEBDD] text-[#B85C14]",
  yellow: "bg-[#FEF3C7] text-[#92400E]",
  violet: "bg-primary-light text-primary-hover",
  done: "bg-fill text-nav",
};

export function Pill({ tone, children, class: extra }: { tone: Tone; children?: Child; class?: string }) {
  return <span class={cn("inline-flex h-5 items-center whitespace-nowrap rounded-[4px] px-1.5 text-[15px]", TONES[tone], extra)}>{children}</span>;
}

// A step's tone: its own, else grey for the start, "done" for an end, violet for the rest.
export function stepTone(step: Pick<Step, "tone" | "start" | "end"> | undefined): Tone {
  if (!step) return "grey";
  return step.tone ?? (step.start ? "grey" : step.end ? "done" : "violet");
}

// "K Krishna" on a light fill, as in tables and panels.
export function PersonChip({ name }: { name: string }) {
  return (
    <span class="inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-[4px] bg-fill pr-1.5 pl-0.5 text-ink">
      <span class="inline-flex size-3.5 shrink-0 items-center justify-center rounded-full bg-[#45556C] text-[9px] text-white">{name.trim().charAt(0).toUpperCase()}</span>
      {name}
    </span>
  );
}
