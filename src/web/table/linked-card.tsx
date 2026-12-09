// A linked row in a table cell (Bike 1's M18 chips and cards): its name, and on hover a small card with its status and
// first few values, read with the person's own access, and Open. The card is drawn into one box beside the table
// (#hover-card), placed under the name by table-keys.js, so it is never part of the cell's text.
import type { Child } from "hono/jsx";
import { Pill, stepTone } from "./grid.tsx";
import type { ViewRow } from "../pages/sheet.ts";

// In a cell the person can change, a click opens the cell's editor, so the name isn't a link there; the card's Open is.
export function LinkedName({ base, id, link, children }: { base: string; id: string; link: boolean; children?: Child }) {
  const name = "truncate text-ink underline decoration-line underline-offset-[3px] hover:decoration-muted";
  const card = { "data-linked": true, "hx-get": `${base}/card?row=${id}`, "hx-trigger": "mouseenter delay:250ms", "hx-target": "#hover-card", "hx-swap": "innerHTML" };
  return link ? (
    <a href={`${base}/linked?row=${id}`} class={name} {...card}>
      {children}
    </a>
  ) : (
    <span class={name} {...card}>
      {children}
    </span>
  );
}

// A row whose title is a link (a renewal named by its contract): its name opens the row, and the card on hover is the
// linked row's. No link: the name as it is.
export function LinkedHover({ base, id, children }: { base: string; id: string | null; children?: Child }) {
  if (!id) return <>{children}</>;
  return (
    <span class="flex min-w-0 flex-1" data-linked hx-get={`${base}/card?row=${id}`} hx-trigger="mouseenter delay:250ms" hx-target="#hover-card" hx-swap="innerHTML">
      {children}
    </span>
  );
}

// The one box the cards are drawn into.
export function HoverCardBox() {
  return <div id="hover-card" hidden role="tooltip" class="fixed z-30 w-[280px] rounded-[8px] border border-line bg-white p-3 text-[14px] whitespace-normal shadow-[0_8px_24px_rgba(15,23,43,.12)]" />;
}

// The card's inside: the row's name and status, up to four values that are filled in, and Open.
export function LinkedCard({ row, href, sheetName, titleColumn }: { row: ViewRow; href: string; sheetName: string; titleColumn: string }) {
  const values = row.cells.filter((c) => c.text && c.column.id !== titleColumn && c.column.type !== "step" && c.column.type !== "file").slice(0, 4);
  return (
    <div class="flex flex-col">
      <div class="flex items-center gap-2">
        <span class="min-w-0 flex-1 truncate font-semibold">{row.title || "—"}</span>
        {row.step ? <Pill tone={stepTone(row.step)}>{row.step.name}</Pill> : null}
      </div>
      <div class="mt-0.5 text-[13px] text-muted">{sheetName}</div>
      <div class="mt-2 flex flex-col gap-1">
        {values.map((c) => (
          <div class="flex justify-between gap-3">
            <span class="text-muted">{c.column.name}</span>
            <span class="truncate text-nav">{c.text}</span>
          </div>
        ))}
      </div>
      <a href={href} class="mt-2.5 inline-flex h-7 w-fit items-center rounded-[6px] border border-line px-2.5 text-[13.5px] font-medium hover:bg-fill">
        Open
      </a>
    </div>
  );
}
