// An app's Data tab (F9, screens 6a, 7d, 7e, T1): its sheets as one table each, read with the person's own access.
// Cells change in place, a new row is added as a row of the table, rows move on from their status, and picked rows
// are deleted as one change; each write goes through the kernel and leaves an Undo bar. Every part re-reads the
// table with the person's access, also when another person's change arrives (live updates).
import { ledgerOf, type Column, type Sheet } from "../../appfile/file.ts";
import { RowTag } from "../table/row-tag.tsx";
import { HoverCardBox, LinkedCard, LinkedHover, LinkedName } from "../table/linked-card.tsx";
import { companyFormats } from "../../kernel/settings.ts";
import { findRow } from "../../kernel/reads.ts";
import { StepMenu } from "../table/step-menu.tsx";
import { forEachAdd, ForEachDialog, forEachState } from "./for-each.tsx";
import { KernelError } from "../../kernel/company.ts";
import { canAtAll } from "../../kernel/call.ts";
import { asPerson } from "../../kernel/reads.ts";
import { undo, write, type Ctx as WriteCtx, type Op } from "../../kernel/write.ts";
import { dayIn, displayValue, formatMoney, US, type Formats } from "../../lib/format.ts";
import { inputText, parseInput } from "../../lib/parse.ts";
import { Icon } from "../icons.tsx";
import { Button, cn, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import type { JSX } from "hono/jsx/jsx-runtime";
import { AllCheck, CHECK, FOOT, Grid, Head, Pill, PersonChip, QUIET, ROW, RowCheck, stepTone, TitleTile, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { COLUMN_ICONS, hasTile, numeric } from "../table/look.ts";
import { shellFor } from "./frame.tsx";
import { editChoicesFor, FieldEditor, HistoryList, readRecord, RecordPanel, RelatedTable, type RowRecord } from "./record.tsx";
import { exportApp } from "../../kernel/export.ts";
import { deletePreview, type DeletePreview } from "../../kernel/delete-preview.ts";
import { saveUpload } from "../../kernel/uploads.ts";
import { appsFor } from "../../kernel/reads.ts";
import { FileField } from "../record/file-question.tsx";
import { asPills, DateInput, GrowingNote, moneyAttrs, Pills } from "../record/inputs.tsx";
import { deleteApp, deleteImpact } from "../../kernel/delete-app.ts";
import { AppMenu, DeleteAppDialog } from "./app-menu.tsx";
import { rowHistory } from "../../kernel/history.ts";
import { addNote } from "../../kernel/notes.ts";
import { addedFilters, hasAdded, queryFrom, queryString } from "./sheet-state.ts";
import { AppTabs } from "./customize.tsx";
import { BulkActions, Chips, FilterMenu, MoveChoices, OptionsMenu, ViewPicker } from "./toolbar.tsx";
import { deleteView, saveTablePrefs, saveView, tablePrefsFor, viewsFor, type SavedView } from "../../kernel/saved-views.ts";
import { movesForAll } from "../../kernel/reads.ts";
import { choicesFor, laneCards, namesFor, sheetView, viewRow, type Cell, type RowGroup, type SheetQuery, type SheetView, type ViewRow } from "./sheet.ts";
// F16 · filter words: the Filter menu's words box.
import { hasModel } from "../../ai/settings.ts";
import { saidOf } from "./filter-words.tsx";
import { HelpButton, HelpCardSlot, helpRoutes } from "./help.tsx";

const PAGE = "/a/:app";
const CELL_INPUT = "h-8 w-full min-w-36 rounded-[6px] border border-primary bg-white px-2 text-[15px] outline-none shadow-[0_0_0_3px_#DCEEFF]";

// The table's state, kept in the address of every part so a write redraws the same table (sheet-state.ts).
const queryOf = (c: Ctx): SheetQuery => queryFrom(c.req.queries());
const stateOf = (v: Pick<SheetView, "sheet" | "sort" | "search" | "filters" | "group" | "layout" | "view">, extra: Record<string, string> = {}) => queryString(v, extra);

const read = <T,>(c: Ctx, d: Deps, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(d.sql, company(c).address, person(c).id, d.now(), fn);
const writeCtx = (c: Ctx, d: Deps): WriteCtx => {
  const now = d.now();
  return { company: company(c).address, person: person(c).id, way: "screen", today: dayIn(now, company(c).timeZone), now };
};
const whoOf = (c: Ctx, d: Deps) => ({ company: company(c).address, person: person(c).id, now: d.now() });
// After a form's change, the page at its new address (HTMX follows HX-Redirect).
const goTo = (c: Ctx, url: string) => (c.header("HX-Redirect", url), c.body(null, 200));
const pickedOf = async (c: Ctx) => {
  const ids = (await c.req.parseBody({ all: true })).row;
  return (Array.isArray(ids) ? ids : ids ? [ids] : []).map(String);
};
const viewOf = (c: Ctx, d: Deps, qy: SheetQuery) => read<SheetView>(c, d, (call) => sheetView(call, c.req.param("app")!, qy));

// ---- Drawing ----

function StepCell({ v, row, base }: { v: SheetView; row: ViewRow; base: string }) {
  if (!row.step) return null;
  return <StepMenu steps={v.sheet.steps ?? []} at={row.step} moves={row.moves} title={row.title} label={`Move ${row.title} on`} action={(step) => `${base}/move?row=${row.id}&step=${step}`} target="#table" />;
}

function CellText({ cell, base }: { cell: Cell; base?: string }) {
  const c = cell.column;
  if (c.type === "step") return null;
  if (!cell.text) return <span class="text-[#90A1B9]">—</span>;
  if (c.type === "person") return <PersonChip name={cell.text} />;
  if (c.type === "link" && base && typeof cell.value === "string") return <LinkedName base={base} id={cell.value} link={!cell.editable}>{cell.text}</LinkedName>;
  if (c.type === "file" && typeof cell.value === "string")
    return (
      <a href={`/files/${cell.value}`} target="_blank" rel="noreferrer" class="inline-flex">
        <Icon name="file" size={15} color="#62748E" label={cell.text} />
      </a>
    );
  if (c.type === "date" || c.type === "datetime") return <span class="text-nav">{cell.text}</span>;
  return <>{cell.text}</>;
}

// A tree's row (M28): set in by its level, with a fold that hides the rows under it (table-keys.js).
function TreeFold({ row }: { row: ViewRow }) {
  return (
    <span class="-mr-1 inline-flex shrink-0 items-center" style={`padding-left:${(row.level ?? 0) * 18}px`}>
      {row.branch ? (
        <button type="button" data-fold aria-label="Hide the rows under it" aria-expanded="true" class="inline-flex size-5 cursor-pointer items-center justify-center rounded-[4px] text-muted transition-transform hover:bg-fill hover:text-ink aria-[expanded=false]:-rotate-90">
          <Icon name="chevron-down" size={14} />
        </button>
      ) : (
        <span class="inline-block size-5" />
      )}
    </span>
  );
}

// How wide a column's text may grow before it ends in "…" (the whole of it is on the row's panel), so one long note
// doesn't stretch the table past the window: the name 360 px, words 320, names and choices 200; dates, numbers, money
// and steps keep their own width. A width the person dragged wins (table-keys.js moves it as they drag).
function capOf(c: Column, sheet: Sheet): number | null {
  if (c.id === sheet.titleColumn) return 360;
  if (c.type === "text" || c.type === "long_text" || c.type === "email" || c.type === "url" || c.type === "computed") return 320;
  if (c.type === "link" || c.type === "choice" || c.type === "person" || c.type === "phone") return 200;
  return null;
}
// Each column's limit, as a variable on the table its cells read: --cap-<column id>.
const capVar = (c: Column) => `--cap-${c.id}`;
const capStyle = (c: Column) => `max-width:var(${capVar(c)},none)`;
function capsOf(v: SheetView) {
  return v.columns
    .map((c) => {
      const own = v.widths[c.id];
      const cap = own ? own - 20 : capOf(c, v.sheet);
      return cap ? `${capVar(c)}:${cap}px` : "";
    })
    .filter(Boolean)
    .join(";");
}

function TableRow({ v, row, base, state }: { v: SheetView; row: ViewRow; base: string; state: string }) {
  return (
    <tr class={ROW} data-row={row.id} {...(row.level !== undefined ? { "data-level": row.level } : {})}>
      <td class={CHECK}>{v.canPick ? <RowCheck id={row.id} label={`Pick ${row.title}`} /> : null}</td>
      {row.cells.map((cell, i) => {
        const c = cell.column;
        // An editable cell opens its editor on a click or Enter, not on one inside the editor itself.
        const edit = cell.editable
          ? { tabindex: 0, "hx-get": `${base}/cell?${state}&row=${row.id}&col=${c.id}`, "hx-trigger": "click[!target.closest('input,select,button')], keydown[key=='Enter'&&target.tagName=='TD']", "hx-swap": "innerHTML" }
          : {};
        return (
          <td id={`cell-${row.id}-${c.id}`} data-cell class={cn("focus:outline-2 focus:-outline-offset-2 focus:outline-primary",numeric(c) && "text-right tabular-nums", cell.editable && "cursor-text")} {...edit}>
            {c.type === "step" ? (
              <StepCell v={v} row={row} base={base} />
            ) : c.id === v.sheet.titleColumn ? (
              <span class="flex min-w-0 items-center gap-2" style={capStyle(c)}>
              {row.level !== undefined ? <TreeFold row={row} /> : null}
              <LinkedHover base={base} id={c.type === "link" && typeof cell.value === "string" ? cell.value : null}>
                <a href={`${base}?${state}&row=${row.id}`} class="block min-w-0 flex-1 cursor-pointer" hx-get={`${base}/row?${state}&row=${row.id}`} hx-target="#panel" hx-swap="outerHTML" hx-push-url={`${base}?${state}&row=${row.id}`}>
                  {i === 0 && hasTile(c) ? <TitleTile id={row.id} name={row.title || cell.text} /> : <CellText cell={cell} />}
                </a>
              </LinkedHover>
              <RowTag sheet={v.sheet} row={row} f={v.formats} />
              </span>
            ) : c.id === ledgerOf(v.sheet)?.amount && typeof cell.value === "number" && cell.value > 0 ? (
              // A ledger's amount above zero reads "+3 days", so entries in and out read apart (M29).
              <>+{cell.text}</>
            ) : capOf(c, v.sheet) ? (
              <div class="truncate" style={capStyle(c)}>
                <CellText cell={cell} base={base} />
              </div>
            ) : (
              <CellText cell={cell} base={base} />
            )}
          </td>
        );
      })}
    </tr>
  );
}

// A group's heading row, and its subtotal after its last row (Options › Group). A count that is about leaves its sums out.
function GroupHead({ v, g }: { v: SheetView; g: RowGroup }) {
  return (
    <tr class="h-9 border-b border-line bg-hover" data-group={g.key}>
      <td class={CHECK} />
      <td colspan={v.columns.length} class="font-medium">
        {g.label}
        <span class="ml-2 font-normal text-muted">{countWords(g.count, g.about)}</span>
      </td>
    </tr>
  );
}

function GroupFoot({ v, g }: { v: SheetView; g: RowGroup }) {
  return (
    <tr class="h-9 border-b border-line text-[14px] text-muted">
      <td class={CHECK} />
      {v.columns.map((c, i) => (
        <td class={cn(numeric(c) && "text-right tabular-nums")}>{i === 0 ? `Count ${countWords(g.count, g.about)}` : c.type === "money" && c.id in g.sums ? `Sum ${formatMoney(g.sums[c.id]!, v.formats)}` : ""}</td>
      ))}
    </tr>
  );
}

// A page of the table's body, and the row that asks for the next page as it scrolls into view (G4).
function Items({ v, base, state }: { v: SheetView; base: string; state: string }) {
  return (
    <>
      {v.items.map((it) => (it.kind === "row" ? <TableRow v={v} row={it.row} base={base} state={state} /> : it.kind === "group" ? <GroupHead v={v} g={it.group} /> : <GroupFoot v={v} g={it.group} />))}
      {v.next ? (
        <tr data-more aria-hidden="true" hx-get={`${base}/rows?${state}&at=${v.next}${v.lastGroup !== null ? `&after=${encodeURIComponent(v.lastGroup)}` : ""}`} hx-trigger="intersect once" hx-swap="outerHTML">
          <td colspan={v.columns.length + 1} class="!h-px !border-0 !p-0" />
        </tr>
      ) : null}
    </>
  );
}

// "10.2M" for an estimate (G4): a million and more to one decimal, else three figures, with "about" before it.
export function countWords(n: number, about: boolean): string {
  if (!about) return String(n);
  if (n >= 1_000_000) return `about ${(Math.round(n / 100_000) / 10).toLocaleString("en-US")}M`;
  const step = 10 ** Math.max(0, String(Math.round(n)).length - 3);
  return `about ${(Math.round(n / step) * step).toLocaleString("en-US")}`;
}

// The board (Options › Layout): a column per step, sharing the width (at least 180 px each, as Bike 1's), a card per
// row; drag a card to move it (board.js).
function Board({ v, base, state }: { v: SheetView; base: string; state: string }) {
  const lanes = v.sheet.steps ?? [];
  return (
    <div class="flex min-h-[60vh] gap-3 overflow-x-auto p-4 pl-10" data-board={`${base}/move?${state}`} aria-label={`${v.sheet.name} as a board`}>
      {lanes.map((s) => {
        const lane = v.lanes?.find((l) => l.step.id === s.id);
        return (
          <section class="flex min-w-[180px] flex-1 basis-0 flex-col gap-2 rounded-[8px] border border-line p-2 transition-colors" data-lane={s.id} aria-label={s.name}>
            <h3 class="flex h-7 items-center gap-2 px-1 text-[14.5px]">
              <Pill tone={stepTone(s)}>{s.name}</Pill>
              <span class="text-muted">{countWords(lane?.count ?? 0, lane?.about ?? false)}</span>
            </h3>
            <Cards v={v} cards={lane?.cards ?? []} next={lane?.next ?? null} step={s.id} base={base} state={state} />
          </section>
        );
      })}
    </div>
  );
}

// A board column's cards, and the one that asks for its next cards as it scrolls into view (G4).
function Cards({ v, cards, next, step, base, state }: { v: Pick<SheetView, "columns" | "sheet">; cards: ViewRow[]; next: string | null; step: string; base: string; state: string }) {
  const extra = v.columns.filter((c) => c.id !== v.sheet.titleColumn && c.type !== "step").slice(0, 3);
  return (
    <>
      {cards.map((r) => (
        <article draggable="true" data-card={r.id} aria-label={r.title || "New row"} class="cursor-grab rounded-[6px] border border-line bg-white p-2.5 text-[14.5px] hover:border-primary-border active:cursor-grabbing">
          <a href={`${base}?${state}&row=${r.id}`} class="block font-medium" hx-get={`${base}/row?${state}&row=${r.id}`} hx-target="#panel" hx-swap="outerHTML" hx-push-url={`${base}?${state}&row=${r.id}`}>
            {r.title || "New row"}
          </a>
          {extra.map((c) => {
            const cell = r.cells.find((x) => x.column.id === c.id);
            return cell?.text ? (
              <div class="mt-1 flex justify-between gap-2 text-[13.5px]">
                <span class="text-muted">{c.name}</span>
                <span class="truncate text-nav">{cell.text}</span>
              </div>
            ) : null;
          })}
        </article>
      ))}
      {next ? <div data-more aria-hidden="true" class="h-px" hx-get={`${base}/lane?${state}&lane=${encodeURIComponent(step)}&at=${next}`} hx-trigger="intersect once" hx-swap="outerHTML" /> : null}
    </>
  );
}

// Freeze the first column (Options › Columns): the check column and the name stay in view while the table scrolls
// sideways, on the row's own white.
const FROZEN = cn(
  "[&_tr>:nth-child(-n+2)]:sticky [&_tr>:nth-child(-n+2)]:z-[1] [&_tr>:nth-child(-n+2)]:bg-inherit [&_thead_tr>:nth-child(-n+2)]:z-[2]",
  "[&_tr>:nth-child(1)]:left-0 [&_tr>:nth-child(2)]:left-10 [&_tr>:nth-child(2)]:shadow-[1px_0_0_#E3E6EA]",
);

// The table and its totals: the part every write and every live update redraws.
export function SheetTable({ v, base, open }: { v: SheetView; base: string; open?: boolean | string }) {
  const state = stateOf(v);
  const sortHref = (col: Column) => {
    const dir = v.sort?.column === col.id && v.sort.dir === "asc" ? "desc" : "asc";
    return `${base}?${stateOf({ ...v, sort: { column: col.id, dir } })}`;
  };
  // Another person's change doesn't redraw the table while a new row is being typed (it would wipe it); adding the row
  // or putting it away redraws it anyway.
  const refresh = { "hx-get": `${base}/table?${state}`, "hx-trigger": "bike:changed[!document.querySelector('#new-row input, #new-row select')] from:body, bike:table from:body", "hx-swap": "outerHTML" };
  if (v.layout === "board")
    return (
      <div id="table" {...refresh}>
        <Board v={v} base={base} state={state} />
      </div>
    );
  return (
    <div id="table" {...refresh} style={UNDER_TOOLBAR} {...{ "x-init": "picked = []" }}>
      <Grid label={v.sheet.name} class={cn(v.frozen && FROZEN)} style={capsOf(v)}>
        <thead>
          <tr class="group/head">
            <th class={CHECK}>{v.canPick ? <AllCheck /> : null}</th>
            {v.columns.map((c) => (
              // The name column takes the room the others leave; each other column is as wide as what it shows.
              <Head icon={COLUMN_ICONS[c.type]} right={numeric(c)} sorted={v.sort?.column === c.id ? v.sort.dir : null} href={sortHref(c)} width={v.widths[c.id]} resize={`${base}/width?${state}&col=${c.id}`} cap={capVar(c)} class={cn(c.id !== v.sheet.titleColumn && "w-px")}>
                {c.name}
              </Head>
            ))}
            {v.admin ? (
              <th class="w-10 !px-0">
                <a href={`${base}/customize?say=${encodeURIComponent(`Add a column to ${v.sheet.name}: `)}`} aria-label={`Add a column to ${v.sheet.name}`} class="mx-auto inline-flex size-7 items-center justify-center rounded-[6px] text-muted hover:bg-active-nav hover:text-ink">
                  <Icon name="plus" size={15} />
                </a>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody data-keys>
          <Items v={v} base={base} state={state} />
          {v.canAdd ? <AddRowButton v={v} base={base} state={state} open={open} /> : null}
        </tbody>
        <tfoot>
          <tr class={FOOT}>
            <td class={CHECK} />
            {v.columns.map((c, i) => (
              <td class={cn(numeric(c) && "text-right")}>{i === 0 ? countText(v) : c.id in v.sums ? `Sum ${c.type === "money" ? formatMoney(v.sums[c.id]!, v.formats) : displayValue(c, v.sums[c.id], {}, v.formats)}` : ""}</td>
            ))}
          </tr>
        </tfoot>
      </Grid>
    </div>
  );
}

// "Count 12", and "Count 12 · showing 4" while a filter or a search hides rows (Bike 1's footer, Oct 27); "Count about
// 10.2M" when counting every row would be slow (G4).
function countText(v: SheetView) {
  const tab = v.tabs.find((t) => t.id === v.sheet.id);
  const all = tab ? countWords(tab.count, tab.about) : countWords(v.count, v.about);
  return v.filters.length || v.search ? `Count ${all} · showing ${countWords(v.count, v.about)}` : `Count ${countWords(v.count, v.about)}`;
}

// open: the form opens as soon as the table is drawn (the Do it yourself link, ?new=1).
function AddRowButton({ v, base, state, open }: { v: SheetView; base: string; state: string; open?: boolean | string }) {
  return (
    <tr id="new-row" {...(open ? { "hx-get": `${base}/new?${state}${typeof open === "string" ? open : ""}`, "hx-trigger": "load", "hx-swap": "outerHTML" } : {})}>
      <td class={CHECK} />
      <td colspan={v.columns.length}>
        <button type="button" class="-ml-2 inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-fill hover:text-ink" hx-get={`${base}/new?${state}`} hx-target="#new-row" hx-swap="outerHTML">
          <Icon name="plus" size={14} />
          {v.sheet.addAction ?? `New ${v.rowOne}`}
        </button>
      </td>
    </tr>
  );
}

// An input for one value: a list for choices, people and links, text for the rest (typed as the table reads it).
// typed: what was typed before a refusal, shown as it was (a stored value is read as the table reads it).
// form: a new row's question (pills for a few choices, a calendar beside a date), not a cell's editor.
export function ValueInput({ column, value, choices, attrs, typed, f = US, form }: { column: Column; value: unknown; choices: { id: string; name: string }[] | null; attrs?: Record<string, unknown>; typed?: string; f?: Formats; form?: boolean }) {
  if (form && choices && asPills(column, choices)) {
    const { autofocus, ...rest } = attrs ?? {};
    return <Pills column={column} value={value} choices={choices} autofocus={!!autofocus} extra={rest} />;
  }
  if (form && column.type === "long_text") return <GrowingNote column={column} text={typed ?? inputText(column.type, value, f)} class={CELL_INPUT.replace("h-8 ", "")} {...(attrs ? { attrs } : {})} />;
  if (form && column.type === "date") return <DateInput column={column} text={typed ?? inputText(column.type, value, f)} f={f} class={CELL_INPUT} {...(attrs ? { attrs } : {})} />;
  if (choices)
    return (
      <select name={`v.${column.id}`} aria-label={column.name} class={CELL_INPUT} {...attrs}>
        <option value="">—</option>
        {choices.map((o) => (
          <option value={o.id} selected={o.id === value}>
            {o.name}
          </option>
        ))}
      </select>
    );
  return <input name={`v.${column.id}`} aria-label={column.name} value={typed ?? inputText(column.type, value, f)} autocomplete="off" class={CELL_INPUT} {...moneyAttrs(column, f)} {...attrs} />;
}

function Problem({ text, colspan }: { text: string; colspan?: number }) {
  return colspan ? (
    <tr>
      <td colspan={colspan} role="alert" class="text-[13.5px] text-danger">
        {text}
      </td>
    </tr>
  ) : (
    <div role="alert" class="mt-0.5 text-[13.5px] whitespace-normal text-danger">
      {text}
    </div>
  );
}

// "Changed Start on Northwind · Undo", for 8 seconds. Undo is a change of its own, with its own Audit entry.
function UndoBar({ text, changeSet, base, state }: { text: string; changeSet?: string; base: string; state: string }) {
  return (
    <div id="toast" hx-swap-oob="true">
      <div role="status" x-data="{ on: true }" x-show="on" {...{ "x-init": "setTimeout(() => on = false, 8000)" }} class="fixed bottom-6 left-1/2 z-30 flex h-10 -translate-x-1/2 items-center gap-4 rounded-[8px] bg-ink pr-2 pl-4 text-[14.5px] text-white shadow-[0_12px_32px_rgba(15,23,43,.24)]">
        {text}
        {changeSet ? (
          <button type="button" class="h-7 cursor-pointer rounded-[6px] px-2.5 font-medium text-primary-border hover:bg-white/10" hx-post={`${base}/undo?${state}&set=${changeSet}`} hx-target="#table" hx-swap="outerHTML">
            Undo
          </button>
        ) : null}
      </div>
    </div>
  );
}

function SheetToolbar({ v, base, views, words }: { v: SheetView; base: string; views: SavedView[]; words?: { said: string[]; model: boolean } | undefined }) {
  return (
    <div class={TOOLBAR}>
      <ViewPicker v={v} base={base} views={views} canShare={v.canShare} />
      {v.tabs.length > 1
        ? v.tabs
            .filter((t) => t.id !== v.sheet.id)
            .map((t) => (
              <a href={`${base}?sheet=${t.id}`} class={cn(QUIET, "gap-1.5")}>
                {t.name}
                <span>{t.count}</span>
              </a>
            ))
        : null}
      {/* An admin's + for a sheet: Customize, with "Add a sheet to …" typed in, not sent (as the + for a column). */}
      {v.admin ? (
        <a href={`${base}/customize?say=${encodeURIComponent(`Add a sheet to ${v.app.file.name}: `)}`} aria-label="Add a sheet" class="inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] text-muted hover:bg-active-nav hover:text-ink">
          <Icon name="plus" size={14} />
        </a>
      ) : null}
      <span class="flex-1" />
      <span x-show="!picked.length" class="inline-flex items-center gap-0.5">
        <label class="inline-flex h-7 w-52 shrink-0 items-center gap-2 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav focus-within:text-ink focus-within:ring-1 focus-within:ring-line">
          <Icon name="search" size={15} />
          <input
            id="search"
            type="search"
            name="q"
            value={v.search}
            aria-label={`Search ${v.sheet.name}`}
            placeholder="Search"
            autocomplete="off"
            class="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
            hx-get={`${base}/table?${stateOf({ ...v, search: "" })}`}
            hx-trigger="input changed delay:250ms, search"
            hx-target="#table"
            hx-swap="outerHTML"
          />
          <kbd class="rounded-[4px] border border-line px-1 text-[12px] leading-4 text-muted">/</kbd>
        </label>
        <FilterMenu v={v} base={base} people={v.people} {...(words ? { words } : {})} />
        <OptionsMenu v={v} base={base} />
      </span>
      <span x-cloak x-show="picked.length" class="inline-flex items-center gap-0.5">
        <span class="mr-2 text-[14.5px] font-medium" x-text="picked.length + ' selected'" />
        <BulkActions v={v} base={base} people={v.people} />
        {v.admin ? (
          <button type="button" class={QUIET} hx-post={`${base}/for-each?${stateOf(v)}`} hx-include="#table [name=row]:checked" hx-target="#dialog" hx-swap="innerHTML">
            <Icon name="copy-plus" size={15} />
            Add one for each
          </button>
        ) : null}
        {v.canDelete ? (
          <button type="button" class={QUIET.replace("text-muted", "text-danger").replace("hover:text-ink", "")} hx-post={`${base}/delete/ask?${stateOf(v)}`} hx-include="#table [name=row]:checked" hx-target="#dialog" hx-swap="innerHTML">
            <Icon name="trash-2" size={15} />
            Delete
          </button>
        ) : null}
        <button type="button" class={QUIET} aria-label="Clear selection" {...{ "@click": "picked = []" }}>
          <Icon name="x" size={15} />
        </button>
      </span>
    </div>
  );
}

function DataPage({ v, base, color, open, panel, views, words }: { v: SheetView; base: string; color: string; open: boolean | string; panel?: JSX.Element | null; views: SavedView[]; words?: { said: string[]; model: boolean } }) {
  return (
    <>
      <TopBar title={v.app.file.name} icon={<Icon name={v.app.file.icon} color={color} />}>
        {v.admin ? <AppTabs base={base} on="data" /> : null}
        {v.canAdd ? (
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[15px] font-medium text-white shadow-[0_1px_2px_rgba(15,92,168,.25)] hover:bg-primary-hover" hx-get={`${base}/new?${stateOf(v)}`} hx-target="#new-row" hx-swap="outerHTML">
            <Icon name="plus" size={15} />
            {v.sheet.addAction ?? `New ${v.rowOne}`}
          </button>
        ) : null}
        {words?.model ? <HelpButton base={base} /> : null}
        {v.admin ? <AppMenu base={base} name={v.app.file.name} sheetCount={v.tabs.length} importInto={v.canAdd && words?.model ? { app: v.app.key, sheet: v.sheet.id, name: v.sheet.name } : null} /> : null}
      </TopBar>
      <div class="relative min-h-0 flex-1 overflow-auto" x-data="{ picked: [] }" {...{ "@keydown.window.slash": "if (!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)) { $event.preventDefault(); document.getElementById('search').focus() }" }}>
        <SheetToolbar v={v} base={base} views={views} words={words} />
        <Chips v={v} base={base} people={v.people} />
        {words?.model ? <HelpCardSlot base={base} /> : null}
        <SheetTable v={v} base={base} open={open} />
        <HoverCardBox />
        <div id="dialog" />
        <div id="toast" />
        {panel ?? <div id="panel" />}
      </div>
    </>
  );
}

// ---- Writes ----

// Runs a write and redraws the table with its Undo bar; a refusal comes back in plain words.
// need: the rows the write names, read wherever they are in the table (it is read a page at a time).
async function written(c: Ctx, d: Deps, ops: (v: SheetView) => Op[] | Promise<Op[]>, words: (v: SheetView) => string | Promise<string>, onRefused?: (text: string, v: SheetView) => Response | Promise<Response>, need: string[] = []) {
  const base = `/a/${c.req.param("app")}`;
  const before = await viewOf(c, d, { ...queryOf(c), rows: need });
  let set: string;
  let text: string;
  try {
    text = await words(before);
    set = (await write(d.sql, writeCtx(c, d), await ops(before))).changeSet;
  } catch (e) {
    if (!(e instanceof KernelError)) throw e;
    if (onRefused) return onRefused(e.errors.join(" "), before);
    return c.html(
      <>
        <SheetTable v={before} base={base} />
        <UndoBar text={e.errors.join(" ")} base={base} state={stateOf(before)} />
      </>,
    );
  }
  const after = await viewOf(c, d, queryOf(c));
  c.header("HX-Trigger", "bike:row");
  return c.html(
    <>
      <SheetTable v={after} base={base} />
      <UndoBar text={text} changeSet={set} base={base} state={stateOf(after)} />
    </>,
  );
}

// The typed values of a form, by column, read as the table reads them; the first problem, if any.
export function valuesFrom(form: Record<string, unknown>, columns: Column[], f: Formats = US): { values: Record<string, unknown> } | { problem: string } {
  const values: Record<string, unknown> = {};
  for (const col of columns) {
    const raw = form[`v.${col.id}`];
    if (typeof raw !== "string") continue;
    if (col.type === "choice" || col.type === "person" || col.type === "link" || col.type === "file") {
      values[col.id] = raw || null;
      continue;
    }
    const p = parseInput(col.type, raw, col.name, f);
    if (!p.ok) return { problem: p.error };
    values[col.id] = p.value;
  }
  return { values };
}

// The check route on an answer, as it is typed or picked, its words into `target`.
const checkAttrs = (base: string, sheet: string, col: string, target: string) => ({ "hx-post": `${base}/check?sheet=${sheet}&col=${col}`, "hx-trigger": "input changed delay:300ms, change", "hx-target": target, "hx-swap": "innerHTML" });

// One answer's problem as typed: a required one left empty, or text that doesn't read as its type; else nothing.
function problemOf(col: Column, raw: unknown, f: Formats): string {
  const text = typeof raw === "string" ? raw : "";
  if (!text.trim()) return col.required ? `${col.name} is needed.` : "";
  if (col.type === "choice" || col.type === "person" || col.type === "link" || col.type === "file") return "";
  const p = parseInput(col.type, text, col.name, f);
  return p.ok ? "" : p.error;
}

// A new row's link given in the address (a record's "Add renewal"): "&v.<column>=<row>", passed on to its form.
const prefillOf = (c: Ctx) =>
  Object.entries(c.req.query())
    .filter(([k]) => /^v\.[\w-]+$/.test(k))
    .map(([k, x]) => `&${k}=${encodeURIComponent(x)}`)
    .join("");
const givenOf = (c: Ctx, v: SheetView): Record<string, string> =>
  Object.fromEntries(v.sheet.columns.filter((x) => x.type === "link" && c.req.query(`v.${x.id}`)).map((x) => [`v.${x.id}`, c.req.query(`v.${x.id}`)!]));
// The links a new row's form carries without asking them (kept in hidden inputs); the kernel checks them as any value.
const givenLinks = (v: SheetView, form: Record<string, unknown>) => v.sheet.columns.filter((x) => x.type === "link" && !v.quick.some((q) => q.id === x.id) && typeof form[`v.${x.id}`] === "string");

const rowOf = (v: SheetView, id: string | undefined) => {
  const r = v.rows.find((x) => x.id === id);
  if (!r) throw new KernelError("That row doesn't exist, or you can't see it.");
  return r;
};

// Add one for every picked row (0.7, S2): the dialog, drawn again as a sheet is picked or an answer typed; then Add.
const forEachRoutes: RouteDef[] = [
  {
    method: "post",
    path: `${PAGE}/for-each`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const v = await viewOf(c, d, queryOf(c));
      const s = await forEachState(c, d, writeCtx(c, d), (fn) => read(c, d, fn));
      return c.html(<ForEachDialog v={v} base={`/a/${c.req.param("app")}`} state={stateOf(v)} s={s} />);
    },
  },
  {
    method: "post",
    path: `${PAGE}/for-each/add`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      const v = await viewOf(c, d, queryOf(c));
      const s = await forEachState(c, d, writeCtx(c, d), (fn) => read(c, d, fn));
      let out: Awaited<ReturnType<typeof forEachAdd>>;
      try {
        out = await forEachAdd(d, writeCtx(c, d), s);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        c.header("HX-Retarget", "#dialog");
        c.header("HX-Reswap", "innerHTML");
        return c.html(<ForEachDialog v={v} base={base} state={stateOf(v)} s={{ ...s, error: e.errors.join(" ") }} />);
      }
      const after = await viewOf(c, d, queryOf(c));
      c.header("HX-Trigger", "bike:row");
      return c.html(
        <>
          <SheetTable v={after} base={base} />
          <div id="dialog" hx-swap-oob="true" />
          <UndoBar text={out.text} changeSet={out.changeSet} base={base} state={stateOf(after)} />
        </>,
      );
    },
  },
];

const dataRoutes: RouteDef[] = [
  {
    method: "get",
    path: PAGE,
    access: "person",
    handle: async (c, d) => {
      const shell = await shellFor(c, d);
      const key = c.req.param("app")!;
      const v = await viewOf(c, d, queryOf(c)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!v) return c.notFound();
      // The Filter menu's choices, read into the filters list, so the address is one that can be linked.
      if (hasAdded(c.req.queries())) return c.redirect(`/a/${key}?${stateOf({ ...v, filters: addedFilters(v.sheet, c.req.queries(), v.filters) })}`, 303);
      const views = await viewsFor(d.sql, whoOf(c, d), key, v.sheet.id);
      const color = shell.apps.find((a) => a.id === key)?.color ?? "currentColor";
      const rowId = c.req.query("row");
      const rec = rowId ? await read(c, d, (call) => readRecord(call, key, rowId)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e))) : null;
      return c.html(
        <Shell shell={shell} title={v.app.file.name} scripts={["table-keys.js", "board.js", "table-pages.js", "inputs.js"]}>
          <DataPage v={v} views={views} base={`/a/${key}`} color={color} open={c.req.query("new") === "1" && v.canAdd && (prefillOf(c) || true)} panel={rec ? <RecordPanel rec={rec} base={`/a/${key}`} state={stateOf(v)} /> : null} words={{ said: saidOf(c), model: await hasModel(d.sql, company(c).address) }} />
        </Shell>,
      );
    },
  },
  {
    method: "get",
    path: `${PAGE}/table`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => c.html(<SheetTable v={await viewOf(c, d, queryOf(c))} base={`/a/${c.req.param("app")}`} />),
  },
  {
    // The table's next page as it scrolls (G4): its rows, group headings and subtotals, and the row that asks for more.
    method: "get",
    path: `${PAGE}/rows`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const qy = queryOf(c);
      if (!qy.at) return c.body(null, 400);
      const v = await viewOf(c, d, { ...qy, layout: "table" });
      return c.html(<Items v={v} base={`/a/${c.req.param("app")}`} state={stateOf(v)} />);
    },
  },
  {
    // A board column's next cards as it scrolls (G4).
    method: "get",
    path: `${PAGE}/lane`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      const out = await read(c, d, (call) => laneCards(call, c.req.param("app")!, queryOf(c), c.req.query("lane") ?? ""));
      return c.html(<Cards v={out.v} cards={out.cards} next={out.next} step={out.step.id} base={base} state={stateOf({ ...out.v, layout: "board" })} />);
    },
  },
  {
    // A linked row's hover card: read as this person, so a row they can't see shows nothing of it.
    method: "get",
    path: `${PAGE}/card`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const out = await read(c, d, async (call) => {
        const found = await findRow(call, c.req.query("row") ?? "", await appsFor(call));
        const { names, load } = await namesFor(call, found.app, found.sheet);
        await load([found.row]);
        const row = await viewRow(call, found.app, found.sheet, found.row, names, await companyFormats(call.tx, call.ctx.company));
        return { row, href: `/a/${found.app.key}?sheet=${found.sheet.id}&row=${found.row.id}`, sheetName: found.sheet.name, titleColumn: found.sheet.titleColumn };
      }).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!out) return c.html(<span class="text-muted">That row doesn't exist, or you can't see it.</span>);
      return c.html(<LinkedCard {...out} />);
    },
  },
  {
    // Checks as you type (Bike 1's M16): what is wrong with one answer, in the words the save would refuse it with,
    // before anything is sent; nothing when it reads. Nothing is written.
    method: "post",
    path: `${PAGE}/check`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const out = await read(c, d, async (call) => {
        const app = (await appsFor(call)).find((a) => a.key === c.req.param("app"));
        const sheet = app?.file.sheets.find((s) => s.id === c.req.query("sheet"));
        const col = sheet?.columns.find((x) => x.id === c.req.query("col"));
        if (!app || !sheet || !col || !(await canAtAll(call, app, sheet, "see"))) return "";
        return problemOf(col, form[`v.${col.id}`], await companyFormats(call.tx, call.ctx.company));
      });
      return c.html(<>{out}</>);
    },
  },
  {
    // A linked row's name: its own app's page, with the row open.
    method: "get",
    path: `${PAGE}/linked`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const to = await read(c, d, async (call) => {
        const found = await findRow(call, c.req.query("row") ?? "", await appsFor(call));
        return `/a/${found.app.key}?sheet=${found.sheet.id}&row=${found.row.id}`;
      }).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      return to ? c.redirect(to, 303) : c.notFound();
    },
  },
  {
    // A cell's editor: its value as typed, Enter saves, Esc puts it back.
    method: "get",
    path: `${PAGE}/cell`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      const { row: rowId, col } = c.req.query();
      const out = await read(c, d, async (call) => {
        const v = await sheetView(call, c.req.param("app")!, { ...queryOf(c), rows: rowId ? [rowId] : [] });
        const cell = rowOf(v, rowId).cells.find((x) => x.column.id === col && x.editable);
        if (!cell) throw new KernelError("You can't change that here.");
        return { v, cell, choices: await choicesFor(call, v.app, cell.column) };
      });
      return c.html(<CellEditor base={base} state={stateOf(out.v)} rowId={rowId!} cell={out.cell} choices={out.choices} f={out.v.formats} />);
    },
  },
  {
    method: "post",
    path: `${PAGE}/cell`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const { row: rowId, col } = c.req.query();
      const base = `/a/${c.req.param("app")}`;
      let problem: string | null = null;
      return written(
        c,
        d,
        (v) => {
          const r = rowOf(v, rowId);
          const cell = r.cells.find((x) => x.column.id === col && x.editable);
          if (!cell) throw new KernelError("You can't change that here.");
          const got = valuesFrom(form, [cell.column], v.formats);
          if ("problem" in got) throw new KernelError((problem = got.problem));
          return [{ kind: "change", app: v.app.key, sheet: v.sheet.id, row: r.id, values: got.values }];
        },
        (v) => {
          const r = rowOf(v, rowId);
          return `Changed ${r.cells.find((x) => x.column.id === col)?.column.name ?? ""} on ${r.title}`;
        },
        async (text, v) => {
          const cell = rowOf(v, rowId).cells.find((x) => x.column.id === col)!;
          const choices = await read(c, d, (call) => choicesFor(call, v.app, cell.column));
          const typed = form[`v.${col}`];
          c.header("HX-Retarget", `#cell-${rowId}-${col}`);
          c.header("HX-Reswap", "innerHTML");
          return c.html(<CellEditor base={base} state={stateOf(v)} rowId={rowId!} cell={cell} choices={choices} typed={typeof typed === "string" && !choices ? typed : undefined} problem={problem ?? text} f={v.formats} />);
        },
        rowId ? [rowId] : [],
      );
    },
  },
  {
    method: "post",
    path: `${PAGE}/move`,
    access: "person",
    partOf: PAGE,
    handle: (c, d) => {
      const { row: rowId, step } = c.req.query();
      if (c.req.query("panel") === "1")
        return panelWritten(
          c,
          d,
          (rec) => [{ kind: "move", app: rec.app.key, sheet: rec.sheet.id, row: rec.row.id, step: step ?? "" }],
          (rec) => `Moved ${rec.row.title} to ${rec.sheet.steps?.find((s) => s.id === step)?.name ?? ""}`,
        );
      return written(
        c,
        d,
        (v) => [{ kind: "move", app: v.app.key, sheet: v.sheet.id, row: rowOf(v, rowId).id, step: step ?? "" }],
        (v) => `Moved ${rowOf(v, rowId).title} to ${v.sheet.steps?.find((s) => s.id === step)?.name ?? ""}`,
        undefined,
        rowId ? [rowId] : [],
      );
    },
  },
  {
    // "+ New contract": the questions asked when a row is added, as inputs in their cells; Enter adds it, Esc puts it away.
    method: "get",
    path: `${PAGE}/new`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const out = await read(c, d, async (call) => {
        const v = await sheetView(call, c.req.param("app")!, queryOf(c));
        const choices: Record<string, { id: string; name: string }[] | null> = {};
        for (const col of v.quick) choices[col.id] = await choicesFor(call, v.app, col);
        return { v, choices };
      });
      const given = givenOf(c, out.v);
      return c.html(<NewRow v={out.v} base={`/a/${c.req.param("app")}`} choices={out.choices} {...(Object.keys(given).length ? { typed: given } : {})} />);
    },
  },
  {
    method: "post",
    path: `${PAGE}/add`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const base = `/a/${c.req.param("app")}`;
      let values: Record<string, unknown> = {};
      return written(
        c,
        d,
        (v) => {
          const got = valuesFrom(form, [...v.quick, ...givenLinks(v, form)], v.formats);
          if ("problem" in got) throw new KernelError(got.problem);
          values = got.values;
          return [{ kind: "add", app: v.app.key, sheet: v.sheet.id, values }];
        },
        async (v) => {
          const got = valuesFrom(form, v.quick, v.formats);
          const title = v.sheet.columns.find((x) => x.id === v.sheet.titleColumn);
          if (!title || "problem" in got) return `Added a ${v.rowOne}`;
          const names = await read(c, d, async (call) => (await namesFor(call, v.app, v.sheet)).names);
          return `Added ${displayValue(title, got.values[title.id], names, v.formats) || `a ${v.rowOne}`}`;
        },
        async (text, v) => {
          const choices = await read(c, d, async (call) => {
            const out: Record<string, { id: string; name: string }[] | null> = {};
            for (const col of v.quick) out[col.id] = await choicesFor(call, v.app, col);
            return out;
          });
          c.header("HX-Retarget", "#new-row");
          c.header("HX-Reswap", "outerHTML");
          return c.html(<NewRow v={v} base={base} choices={choices} typed={form} problem={text} />);
        },
      );
    },
  },
  {
    // Export (9c): every sheet the person can see, one CSV each, zipped when there are several.
    method: "get",
    path: `${PAGE}/export`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      // An app that isn't there, or that this person can't see, is not found (as its page is), not an error.
      const out = await read(c, d, (call) => exportApp(call, c.req.param("app")!)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!out) return c.notFound();
      return c.body(out.body as Uint8Array<ArrayBuffer>, 200, { "Content-Type": out.mime, "Content-Disposition": `attachment; filename="${out.name}"` });
    },
  },
  {
    // Delete (7e): the picked rows by name, what happens, and Delete N rows. Every change can be undone.
    method: "post",
    path: `${PAGE}/delete/ask`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const ids = (await c.req.parseBody({ all: true })).row;
      const picked = (Array.isArray(ids) ? ids : ids ? [ids] : []).map(String);
      const v = await viewOf(c, d, { ...queryOf(c), rows: picked });
      const rows = v.rows.filter((r) => picked.includes(r.id));
      // What goes with them and what stays with a pick emptied, or why they can't go (Bike 1's 7e).
      let preview: DeletePreview | null = null;
      let refused: string | null = null;
      try {
        preview = await deletePreview(d.sql, writeCtx(c, d), rows.map((r) => r.id));
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        refused = e.errors.join(" ");
      }
      return c.html(<DeleteDialog v={v} rows={rows} base={`/a/${c.req.param("app")}`} preview={preview} refused={refused} />);
    },
  },
  {
    method: "post",
    path: `${PAGE}/delete`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const ids = (await c.req.parseBody({ all: true })).row;
      const picked = (Array.isArray(ids) ? ids : ids ? [ids] : []).map(String);
      const res = await written(
        c,
        d,
        (v) => {
          if (!picked.length) throw new KernelError("Pick at least one row.");
          return picked.map((id) => ({ kind: "delete" as const, app: v.app.key, sheet: v.sheet.id, row: rowOf(v, id).id }));
        },
        (v) => (picked.length === 1 ? `Deleted ${rowOf(v, picked[0]).title}` : `Deleted ${picked.length} ${v.sheet.row?.many ?? "rows"}`),
        undefined,
        picked,
      );
      return res;
    },
  },
  {
    method: "post",
    path: `${PAGE}/undo`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      let text = "Undone";
      try {
        await undo(d.sql, writeCtx(c, d), c.req.query("set") ?? "");
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        text = e.message;
      }
      const v = await viewOf(c, d, queryOf(c));
      c.header("HX-Trigger", "bike:row");
      return c.html(
        <>
          <SheetTable v={v} base={base} />
          <UndoBar text={text} base={base} state={stateOf(v)} />
        </>,
      );
    },
  },
  {
    // Save view…: what the table shows now, under a name; shared with everyone who can see the sheet when an admin asks.
    method: "post",
    path: `${PAGE}/views`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const key = c.req.param("app")!;
      const v = await viewOf(c, d, queryFrom(Object.fromEntries(Object.entries(form).map(([k, x]) => [k, String(x)]))));
      const saved = await saveView(d.sql, whoOf(c, d), key, v.sheet.id, {
        name: String(form.name ?? ""),
        filters: v.filters,
        sort: v.sort,
        columns: v.hidden.length ? { order: [], hidden: v.hidden } : null,
        shared: form.shared === "1",
        layout: v.layout,
        groupBy: v.group,
      });
      return goTo(c, `/a/${key}?sheet=${v.sheet.id}&view=${saved.id}`);
    },
  },
  {
    method: "post",
    path: `${PAGE}/views/delete`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      await deleteView(d.sql, whoOf(c, d), String(form.id ?? ""));
      return goTo(c, `/a/${c.req.param("app")}?sheet=${encodeURIComponent(String(form.sheet ?? ""))}`);
    },
  },
  {
    // Options › Columns: which columns this person sees, in what order, and whether the name column stays in view;
    // kept for them.
    method: "post",
    path: `${PAGE}/columns`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const body = await c.req.parseBody({ all: true });
      const list = (x: unknown) => (Array.isArray(x) ? x : x ? [x] : []).map(String);
      const show = new Set(list(body.show));
      const v = await viewOf(c, d, queryOf(c));
      const hidden = v.sheet.columns.filter((x) => !x.hintFor && x.id !== v.sheet.titleColumn && !show.has(x.id)).map((x) => x.id);
      const before = await tablePrefsFor(d.sql, whoOf(c, d), key, v.sheet.id);
      const order = list(body.order).filter((id) => v.sheet.columns.some((x) => x.id === id));
      await saveTablePrefs(d.sql, whoOf(c, d), key, v.sheet.id, { order: order.length ? order : (before?.order ?? []), widths: before?.widths ?? {}, frozen: body.frozen === "1", hidden });
      // Saved at once from the open menu: the table redraws under it, the menu stays open.
      if (c.req.header("hx-request")) return c.body(null, 204, { "HX-Trigger": "bike:table" });
      return goTo(c, `/a/${key}?${stateOf(v)}`);
    },
  },
  {
    // A column widened (or narrowed) by its header's edge: kept for this person.
    method: "post",
    path: `${PAGE}/width`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const v = await viewOf(c, d, queryOf(c));
      const col = v.sheet.columns.find((x) => x.id === c.req.query("col"));
      const px = Math.round(Number(c.req.query("px")));
      if (!col || !Number.isFinite(px)) return c.body(null, 400);
      const before = await tablePrefsFor(d.sql, whoOf(c, d), key, v.sheet.id);
      const widths = { ...(before?.widths ?? {}), [col.id]: Math.min(800, Math.max(60, px)) };
      await saveTablePrefs(d.sql, whoOf(c, d), key, v.sheet.id, { order: before?.order ?? [], hidden: before?.hidden ?? v.hidden, frozen: before?.frozen ?? false, widths });
      return c.body(null, 204);
    },
  },
  {
    // Move to step, for picked rows: the steps every one of them can move to now.
    method: "post",
    path: `${PAGE}/bulk/moves`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const picked = await pickedOf(c);
      const moves = picked.length ? await read(c, d, (call) => movesForAll(call, picked)) : [];
      return c.html(<MoveChoices base={`/a/${c.req.param("app")}`} state={stateQ(c)} moves={moves} />);
    },
  },
  {
    // The picked rows moved to a step, or a person column set on each, as one change (one Undo).
    method: "post",
    path: `${PAGE}/bulk`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const picked = await pickedOf(c);
      const { step, col, value } = c.req.query();
      return written(
        c,
        d,
        (v) => {
          if (!picked.length) throw new KernelError("Pick at least one row.");
          const rows = picked.map((id) => rowOf(v, id));
          if (step) return rows.map((r) => ({ kind: "move" as const, app: v.app.key, sheet: v.sheet.id, row: r.id, step }));
          const column = v.sheet.columns.find((x) => x.id === col && x.type === "person");
          if (!column || !value || !v.people.some((p) => p.id === value)) throw new KernelError("You can't change that here.");
          return rows.map((r) => ({ kind: "change" as const, app: v.app.key, sheet: v.sheet.id, row: r.id, values: { [column.id]: value } }));
        },
        (v) => {
          const what = picked.length === 1 ? rowOf(v, picked[0]).title : `${picked.length} ${v.sheet.row?.many ?? "rows"}`;
          if (step) return `Moved ${what} to ${v.sheet.steps?.find((s) => s.id === step)?.name ?? ""}`;
          const column = v.sheet.columns.find((x) => x.id === col);
          return `Changed ${column?.name ?? ""} on ${what}`;
        },
        undefined,
        picked,
      );
    },
  },
];

// ---- The record panel's parts ----

// The table's state as the request gave it, for a part that doesn't read the table.
function stateQ(c: Ctx) {
  const qy = queryFrom(c.req.queries());
  return queryString({ ...qy, sheet: qy.sheet ?? "" });
}
const recordOf = (c: Ctx, d: Deps) => read<RowRecord>(c, d, (call) => readRecord(call, c.req.param("app")!, c.req.query("row") ?? ""));

// Runs a write from the panel and draws the panel again with its Undo bar; the table redraws itself (bike:table).
async function panelWritten(c: Ctx, d: Deps, ops: (rec: RowRecord) => Op[], words: (rec: RowRecord) => string, onRefused?: (text: string, rec: RowRecord) => Response | Promise<Response>) {
  const base = `/a/${c.req.param("app")}`;
  const state = stateQ(c);
  const rec = await recordOf(c, d);
  let set: string;
  let text: string;
  try {
    text = words(rec);
    set = (await write(d.sql, writeCtx(c, d), ops(rec))).changeSet;
  } catch (e) {
    if (!(e instanceof KernelError)) throw e;
    if (onRefused) return onRefused(e.errors.join(" "), rec);
    return c.html(<RecordPanel rec={rec} base={base} state={state} problem={e.errors.join(" ")} />);
  }
  c.header("HX-Trigger", "bike:table");
  const after = await recordOf(c, d).catch(() => null);
  return c.html(
    <>
      {after ? <RecordPanel rec={after} base={base} state={state} /> : <div id="panel" />}
      <UndoBar text={text} changeSet={set} base={base} state={state} />
    </>,
  );
}

const cellOf = (rec: RowRecord, col: string | undefined) => {
  const cell = rec.sections.flatMap((s) => s.cells).find((x) => x.column.id === col && x.editable);
  if (!cell) throw new KernelError("You can't change that here.");
  return cell;
};

// The file question a form's upload is for: a file column of a sheet in an app the person can see.
async function fileColumn(c: Ctx, d: Deps): Promise<Column> {
  return read(c, d, async (call) => {
    const app = (await appsFor(call)).find((a) => a.key === c.req.param("app"));
    const col = app?.file.sheets.find((s) => s.id === c.req.query("sheet"))?.columns.find((x) => x.id === c.req.query("col") && x.type === "file");
    if (!col) throw new KernelError("You can't change that here.");
    return col;
  });
}

// One uploaded file from a form's body, kept (checked by kind and, with a scanner, for viruses); its id and name.
async function uploaded(c: Ctx, d: Deps, body: Record<string, unknown>): Promise<{ id: string; name: string }> {
  const f = body.file;
  if (!(f instanceof File) || !f.name) throw new KernelError("Pick a file to attach.");
  const bytes = new Uint8Array(await f.arrayBuffer());
  return d.sql.begin((tx) => saveUpload(tx, whoOf(c, d), { name: f.name, body: bytes }));
}

const panelRoutes: RouteDef[] = [
  {
    // A form's file question (7b, a new row): the file is kept and comes back as the question's value, written when
    // the form is saved. A refusal keeps the value it had.
    method: "post",
    path: `${PAGE}/upload`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const column = await fileColumn(c, d);
      const action = `/a/${c.req.param("app")}/upload?sheet=${encodeURIComponent(c.req.query("sheet") ?? "")}&col=${column.id}`;
      const body = await c.req.parseBody();
      try {
        const up = await uploaded(c, d, body);
        return c.html(<FileField column={column} value={up.id} name={up.name} action={action} flat />);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        const was = body[`v.${column.id}`];
        return c.html(<FileField column={column} value={typeof was === "string" && was ? was : null} name={null} action={action} problem={e.message} flat />);
      }
    },
  },
  {
    // A file question in the record's Details: Choose a file or Replace keeps the file and puts it in the row, Remove
    // empties it; each one change, with its Undo.
    method: "post",
    path: `${PAGE}/file`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const col = c.req.query("col");
      let upload: string | null = null;
      if (c.req.query("remove") !== "1") {
        try {
          upload = (await uploaded(c, d, await c.req.parseBody())).id;
        } catch (e) {
          if (!(e instanceof KernelError)) throw e;
          return c.html(<RecordPanel rec={await recordOf(c, d)} base={`/a/${c.req.param("app")}`} state={stateQ(c)} problem={e.message} />);
        }
      }
      return panelWritten(
        c,
        d,
        (rec) => {
          const cell = cellOf(rec, col);
          if (cell.column.type !== "file") throw new KernelError("You can't change that here.");
          return [{ kind: "change", app: rec.app.key, sheet: rec.sheet.id, row: rec.row.id, values: { [cell.column.id]: upload } }];
        },
        (rec) => `Changed ${cellOf(rec, col).column.name} on ${rec.row.title}`,
      );
    },
  },
  {
    method: "get",
    path: `${PAGE}/row`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      const out = await read(c, d, async (call) => {
        const rec = await readRecord(call, c.req.param("app")!, c.req.query("row") ?? "");
        return { rec, edit: c.req.query("edit") === "1" && rec.canEdit ? await editChoicesFor(call, rec) : null };
      }).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      // A row gone (deleted, or no longer this person's) closes the panel.
      if (!out) return c.html(<div id="panel" />);
      return c.html(<RecordPanel rec={out.rec} base={base} state={stateQ(c)} edit={out.edit} />);
    },
  },
  {
    method: "get",
    path: `${PAGE}/row/history`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const row = c.req.query("row") ?? "";
      const items = await read(c, d, (call) => rowHistory(call, row, { timeZone: company(c).timeZone }));
      return c.html(<HistoryList items={items} note={{ action: `/a/${c.req.param("app")}/row/note?row=${row}` }} />);
    },
  },
  {
    // Notes on a row (F12): anyone who may see it posts one; History shows it at once.
    method: "post",
    path: `${PAGE}/row/note`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const row = c.req.query("row") ?? "";
      const form = await c.req.parseBody();
      const action = `/a/${c.req.param("app")}/row/note?row=${row}`;
      const now = d.now();
      let problem: string | undefined;
      await read(c, d, (call) => addNote({ ...call, ctx: { ...call.ctx, now } }, row, typeof form.text === "string" ? form.text : "")).catch((e) => {
        if (!(e instanceof KernelError)) throw e;
        problem = e.errors.join(" ");
      });
      const items = await read(c, d, (call) => rowHistory(call, row, { timeZone: company(c).timeZone }));
      return c.html(<HistoryList items={items} note={{ action, ...(problem ? { problem } : {}) }} />);
    },
  },
  {
    method: "get",
    path: `${PAGE}/row/related`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const rec = await recordOf(c, d);
      const rel = rec.related.find((r) => `${r.app.key}/${r.sheet.id}/${r.column.id}` === c.req.query("in"));
      if (!rel) throw new KernelError("That sheet doesn't exist, or you can't see it.");
      return c.html(<RelatedTable rel={rel} rowId={rec.row.id} />);
    },
  },
  {
    method: "get",
    path: `${PAGE}/field`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const out = await read(c, d, async (call) => {
        const rec = await readRecord(call, c.req.param("app")!, c.req.query("row") ?? "");
        const cell = cellOf(rec, c.req.query("col"));
        return { rec, cell, choices: await choicesFor(call, rec.app, cell.column) };
      });
      return c.html(<FieldEditor cell={out.cell} choices={out.choices} base={`/a/${c.req.param("app")}`} state={stateQ(c)} rowId={out.rec.row.id} f={out.rec.formats} />);
    },
  },
  {
    method: "post",
    path: `${PAGE}/field`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      const col = c.req.query("col");
      let problem: string | null = null;
      return panelWritten(
        c,
        d,
        (rec) => {
          const cell = cellOf(rec, col);
          const got = valuesFrom(form, [cell.column], rec.formats);
          if ("problem" in got) throw new KernelError((problem = got.problem));
          return [{ kind: "change", app: rec.app.key, sheet: rec.sheet.id, row: rec.row.id, values: got.values }];
        },
        (rec) => `Changed ${cellOf(rec, col).column.name} on ${rec.row.title}`,
        async (text, rec) => {
          const cell = cellOf(rec, col);
          const choices = await read(c, d, (call) => choicesFor(call, rec.app, cell.column));
          const typed = form[`v.${col}`];
          c.header("HX-Retarget", `#field-${col}`);
          c.header("HX-Reswap", "outerHTML");
          return c.html(<FieldEditor cell={cell} choices={choices} base={`/a/${c.req.param("app")}`} state={stateQ(c)} rowId={rec.row.id} typed={typeof typed === "string" && !choices ? typed : undefined} problem={problem ?? text} f={rec.formats} />);
        },
      );
    },
  },
  {
    // A ledger's entry reversed (M29): an equal and opposite entry, once; the kernel refuses anything else.
    method: "post",
    path: `${PAGE}/reverse`,
    access: "person",
    partOf: PAGE,
    handle: (c, d) =>
      panelWritten(
        c,
        d,
        (rec) => [{ kind: "reverse", app: rec.app.key, sheet: rec.sheet.id, row: rec.row.id }],
        (rec) => `Reversed ${rec.row.title}`,
      ),
  },
  {
    // 7b's Save: every changed question, as one change.
    method: "post",
    path: `${PAGE}/save`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const form = await c.req.parseBody();
      return panelWritten(
        c,
        d,
        (rec) => {
          const asked = rec.sections.flatMap((s) => s.cells).filter((x) => x.editable || x.column.id === rec.sheet.titleColumn);
          const got = valuesFrom(form, asked.map((x) => x.column));
          if ("problem" in got) throw new KernelError(got.problem);
          const changed = Object.fromEntries(Object.entries(got.values).filter(([k, v]) => JSON.stringify(v ?? null) !== JSON.stringify(rec.data[k] ?? null)));
          return Object.keys(changed).length ? [{ kind: "change", app: rec.app.key, sheet: rec.sheet.id, row: rec.row.id, values: changed }] : [];
        },
        (rec) => `Saved ${rec.row.title}`,
        async (text, rec) => {
          const choices = await read(c, d, (call) => editChoicesFor(call, rec));
          return c.html(<RecordPanel rec={rec} base={`/a/${c.req.param("app")}`} state={stateQ(c)} edit={choices} problem={text} typed={form} />);
        },
      );
    },
  },
];

function CellEditor({ base, state, rowId, cell, choices, typed, problem, f = US }: { base: string; state: string; rowId: string; cell: Cell; choices: { id: string; name: string }[] | null; typed?: string; problem?: string; f?: Formats }) {
  const save = { "hx-post": `${base}/cell?${state}&row=${rowId}&col=${cell.column.id}`, "hx-target": "#table", "hx-swap": "outerHTML", "hx-include": "this" };
  return (
    <div hx-get={`${base}/table?${state}`} hx-trigger="keydown[key=='Escape']" hx-target="#table" hx-swap="outerHTML">
      {choices ? (
        <ValueInput column={cell.column} value={cell.value} choices={choices} attrs={{ ...save, "hx-trigger": "change, keydown[key=='Enter']", autofocus: true }} />
      ) : (
        <input name={`v.${cell.column.id}`} aria-label={cell.column.name} value={typed ?? inputText(cell.column.type, cell.value, f)} autocomplete="off" autofocus class={CELL_INPUT} {...save} hx-trigger="keydown[key=='Enter']" />
      )}
      {problem ? <Problem text={problem} /> : null}
    </div>
  );
}

function NewRow({ v, base, choices, typed, problem }: { v: SheetView; base: string; choices: Record<string, { id: string; name: string }[] | null>; typed?: Record<string, unknown>; problem?: string }) {
  const state = stateOf(v);
  const start = v.sheet.steps?.find((s) => s.start);
  const asked = new Set(v.quick.map((q) => q.id));
  return (
    <tr id="new-row" aria-label={`New ${v.rowOne}`} class="bg-primary-light/40" hx-post={`${base}/add?${state}`} hx-trigger="keydown[key=='Enter'&&!shiftKey]" hx-include="this" hx-target="#table" hx-swap="outerHTML">
      <td class={CHECK}>
        {givenLinks(v, typed ?? {}).map((x) => (
          <input type="hidden" name={`v.${x.id}`} value={String(typed![`v.${x.id}`])} />
        ))}
      </td>
      {v.columns.map((col, i) => (
        <td class="!py-1" {...(i === 0 ? { "hx-get": `${base}/table?${state}`, "hx-trigger": "keydown[key=='Escape'] from:closest tr", "hx-target": "#table", "hx-swap": "outerHTML" } : {})}>
          {asked.has(col.id) && col.type === "file" ? (
            <FileField column={col} value={typeof typed?.[`v.${col.id}`] === "string" && typed[`v.${col.id}`] ? String(typed[`v.${col.id}`]) : null} name={null} action={`${base}/upload?sheet=${v.sheet.id}&col=${col.id}`} flat />
          ) : asked.has(col.id) ? (
            <ValueInput column={col} value={typed ? typed[`v.${col.id}`] : undefined} {...(typed && typeof typed[`v.${col.id}`] === "string" ? { typed: typed[`v.${col.id}`] as string } : {})} choices={choices[col.id] ?? null} attrs={{ ...(i === 0 ? { autofocus: true } : {}), ...checkAttrs(base, v.sheet.id, col.id, "#new-row-problem") }} f={v.formats} form />
          ) : col.type === "step" && start ? (
            <Pill tone={stepTone(start)}>{start.name}</Pill>
          ) : null}
        </td>
      ))}
      <ProblemCell text={problem ?? ""} />
    </tr>
  );
}

// A refusal under the new row would need a row of its own, which would leave the table's form; it sits after the
// row's last cell instead, on the same line.
function ProblemCell({ text }: { text: string }) {
  return (
    <td id="new-row-problem" data-problem role="alert" class="!border-r-0 text-[13.5px] whitespace-normal text-danger">
      {text}
    </td>
  );
}

function DeleteDialog({ v, rows, base, preview, refused }: { v: SheetView; rows: ViewRow[]; base: string; preview?: DeletePreview | null; refused?: string | null }) {
  const n = rows.length;
  const words = n === 1 ? v.rowOne : (v.sheet.row?.many ?? "rows");
  const amount = v.columns.findIndex((c) => c.type === "money");
  const also = preview?.alsoDeleted.map((a) => `${a.count} ${a.count === 1 ? a.one : a.many}`).join(" and ");
  const alsoCount = preview?.alsoDeleted.reduce((s, a) => s + a.count, 0) ?? 0;
  // A pick from a list (G1): "3 expenses stay, with Cost centre left empty."
  const kept = preview?.alsoEmptied.map((e) => `${e.count} ${e.count === 1 ? e.one : e.many} ${e.count === 1 ? "stays" : "stay"}, with ${e.column} left empty. `).join("") ?? "";
  return (
    <div x-data="{ open: true }" x-show="open" class="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(15,23,43,.32)]" {...{ "@keydown.escape.window": "open = false" }}>
      <div role="dialog" aria-modal="true" aria-labelledby="delete-title" class="flex w-[440px] flex-col gap-3.5 rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)]">
        <h2 id="delete-title" class="m-0 text-base font-semibold">
          Delete {n} {words}?
        </h2>
        <div class="rounded-[8px] border border-line px-3 py-1 text-[15px]">
          {rows.map((r, i) => (
            <div class={cn("flex py-1.5", i < rows.length - 1 && "border-b border-fill")}>
              <span class="flex-1 font-medium">{r.title}</span>
              {amount >= 0 ? <span class="text-muted">{r.cells[amount]!.text}</span> : null}
            </div>
          ))}
        </div>
        {also || kept ? (
          <p class="m-0 text-[15px] leading-[1.55] text-nav">
            {also ? `${n === 1 ? "Its" : "Their"} ${also} ${alsoCount === 1 ? "is" : "are"} deleted with ${n === 1 ? "it" : "them"}. ` : ""}
            {kept.trim()}
          </p>
        ) : null}
        {refused ? <p class="m-0 text-[15px] leading-[1.55] text-danger">{refused}</p> : <p class="m-0 text-[15px] leading-[1.55] text-nav">The deletion is recorded in the Audit log, and can be undone.</p>}
        <form class="flex justify-end gap-2" hx-post={`${base}/delete?${stateOf(v)}`} hx-target="#table" hx-swap="outerHTML" {...{ "@htmx:after-request": "open = false" }}>
          {rows.map((r) => (
            <input type="hidden" name="row" value={r.id} />
          ))}
          <Button {...{ "@click": "open = false" }}>Cancel</Button>
          <button type="submit" disabled={!!refused} class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-danger px-3 text-[15px] font-medium text-white hover:bg-[#B91C1C] disabled:cursor-default disabled:opacity-50">
            Delete {n} {words}
          </button>
        </form>
      </div>
    </div>
  );
}

// Deleting the app (9d, X7): what goes, then Delete once its name is typed. The kernel checks that the person is an
// admin, and everything again on Delete; afterwards Home.
const deleteAppRoutes: RouteDef[] = [
  {
    method: "post",
    path: `${PAGE}/delete-app/ask`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      try {
        const impact = await read(c, d, (call) => deleteImpact(call, c.req.param("app")!));
        return c.html(<DeleteAppDialog impact={impact} base={base} />);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        return c.html(<UndoBar text={e.message} base={base} state="" />);
      }
    },
  },
  {
    method: "post",
    path: `${PAGE}/delete-app`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const key = c.req.param("app")!;
      const typed = String((await c.req.parseBody()).typed ?? "");
      try {
        await deleteApp(d.sql, writeCtx(c, d), key, typed);
      } catch (e) {
        if (!(e instanceof KernelError)) throw e;
        const impact = await read(c, d, (call) => deleteImpact(call, key));
        return c.html(<DeleteAppDialog impact={impact} base={`/a/${key}`} typed={typed} error={e.message} />);
      }
      return goTo(c, "/home");
    },
  },
];

export const appRoutes: RouteDef[] = [...dataRoutes, ...forEachRoutes, ...panelRoutes, ...deleteAppRoutes, ...helpRoutes];
