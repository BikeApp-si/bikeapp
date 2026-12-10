// The Data tab's toolbar (F10, T1): the saved views, the sheets as words, Search, Filter and Options (layout, group,
// columns) as quiet words, the filter chips on their own line, and what picked rows can do (7d). Menus open with
// Alpine; every choice is an address or a form, so the table is drawn again on the server.
import type { Column, Sheet } from "../../appfile/file.ts";
import type { SavedView } from "../../kernel/saved-views.ts";
import type { Filter } from "../../kernel/query.ts";
import { formatDate, formatMoney, formatNumber, US, type Formats } from "../../lib/format.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { QUIET } from "../table/grid.tsx";
import { queryString } from "./sheet-state.ts";
import { columnRank, type SheetView } from "./sheet.ts";

const MENU = "absolute top-full z-30 mt-1 flex min-w-52 flex-col rounded-[8px] border border-line bg-white p-1 text-[14.5px] shadow-[0_4px_16px_rgba(15,23,43,.08)]";
const ITEM = "flex h-8 cursor-pointer items-center gap-2 rounded-[6px] px-2 text-left text-ink hover:bg-fill";
// A column's move up or down in Options › Columns: quiet until its line is under the mouse.
const MOVE = "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-muted opacity-0 group-hover/col:opacity-100 focus-visible:opacity-100 hover:bg-fill hover:text-ink";
const LABEL = "px-2 pt-2 pb-1 text-[12.5px] font-medium text-muted";
const SMALL_INPUT = "h-8 w-full rounded-[6px] border border-line bg-white px-2 text-[14.5px] outline-none focus:border-primary";

const PICKED = new Set(["step", "choice", "person"]);
const TEXT = new Set(["text", "long_text", "email", "phone", "url"]);
const RANGE = new Set(["number", "money", "percent", "days", "date", "datetime"]);
export const filterable = (c: Column) => PICKED.has(c.type) || TEXT.has(c.type) || RANGE.has(c.type);

function Menu({ label, icon, children, right, active, open }: { label: string; icon: string; children?: unknown; right?: boolean; active?: boolean; open?: boolean }) {
  return (
    <span class="relative inline-flex" x-data={`{ open: ${open ? "true" : "false"} }`} {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
      <button type="button" aria-haspopup="menu" class={cn(QUIET, active && "text-ink")} {...{ "@click": "open = !open", ":aria-expanded": "open" }}>
        <Icon name={icon} size={15} />
        {label}
      </button>
      <div x-cloak x-show="open" role="menu" class={cn(MENU, right ? "right-0" : "left-0")}>
        {children as never}
      </div>
    </span>
  );
}

// The state a form keeps when it changes one thing (hidden fields), so nothing else is lost.
function Keep({ v, without = [] }: { v: SheetView; without?: string[] }) {
  const p = new URLSearchParams(queryString(v));
  return (
    <>
      {[...p]
        .filter(([k]) => !without.includes(k))
        .map(([k, x]) => (
          <input type="hidden" name={k} value={x} />
        ))}
    </>
  );
}

// "All contracts · 12 ⌄": the sheet's shared views, then the person's own; Save view… keeps what the table shows now.
export function ViewPicker({ v, base, views, canShare }: { v: SheetView; base: string; views: SavedView[]; canShare: boolean }) {
  const current = views.find((x) => x.id === v.view);
  const all = `All ${v.sheet.name.toLowerCase()}`;
  return (
    <span class="relative inline-flex" x-data="{ open: false, saving: false }" {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
      {/* The list icon on the icon line (20 px in), the view's name on the content line (40 px in), as T1 has them. */}
      <button type="button" aria-haspopup="menu" aria-label="Views" class="inline-flex h-7 shrink-0 cursor-pointer items-center gap-3 rounded-[6px] px-2 text-[14.5px] font-medium text-ink hover:bg-active-nav" {...{ "@click": "open = !open" }}>
        <Icon name="list" size={16} class="shrink-0 text-icon" />
        <span class="inline-flex items-center gap-1.5">
          {current?.name ?? all}
          <span class="font-normal text-muted">· {v.count}</span>
          <Icon name="chevron-down" size={14} class="text-muted" />
        </span>
      </button>
      <div x-cloak x-show="open" role="menu" class={cn(MENU, "left-0 min-w-64")}>
        <a href={`${base}?sheet=${v.sheet.id}`} class={cn(ITEM, !current && "font-medium")}>
          {all}
        </a>
        {views.map((x) => (
          <div class="group/v flex items-center">
            <a href={`${base}?sheet=${v.sheet.id}&view=${x.id}`} class={cn(ITEM, "flex-1", x.id === v.view && "font-medium")}>
              {x.name}
              {x.shared ? <span class="text-[12.5px] text-muted">Shared</span> : null}
            </a>
            {x.mine || (x.shared && canShare) ? (
              <form hx-post={`${base}/views/delete`} hx-swap="none" class="contents">
                <input type="hidden" name="id" value={x.id} />
                <input type="hidden" name="sheet" value={v.sheet.id} />
                <button type="submit" aria-label={`Delete the view ${x.name}`} class="inline-flex size-7 cursor-pointer items-center justify-center rounded-[6px] text-muted opacity-0 group-hover/v:opacity-100 hover:bg-fill">
                  <Icon name="x" size={14} />
                </button>
              </form>
            ) : null}
          </div>
        ))}
        <div class="my-1 h-px bg-line" />
        <button type="button" x-show="!saving" class={ITEM} {...{ "@click": "saving = true; $nextTick(() => $refs.name.focus())" }}>
          <Icon name="plus" size={14} />
          Save view…
        </button>
        <form x-show="saving" hx-post={`${base}/views`} hx-swap="none" class="flex flex-col gap-2 p-2">
          <Keep v={v} without={["view"]} />
          <input x-ref="name" name="name" required maxlength={60} placeholder="Name of the view" aria-label="Name of the view" class={SMALL_INPUT} />
          {canShare ? (
            <label class="flex items-center gap-2 text-[14px] text-nav">
              <input type="checkbox" name="shared" value="1" class="accent-primary" />
              Share with everyone who can see {v.sheet.name}
            </label>
          ) : null}
          <button type="submit" class="h-8 cursor-pointer rounded-[6px] bg-primary px-3 text-[14.5px] font-medium text-white hover:bg-primary-hover">
            Save view
          </button>
        </form>
      </div>
    </span>
  );
}

// words (F16 · filter words): the box for filters in plain words above the columns, what the last request couldn't
// use (said, which opens the menu), and whether there is a model to ask.
export function FilterMenu({ v, base, people, words }: { v: SheetView; base: string; people: { id: string; name: string }[]; words?: { said: string[]; model: boolean } }) {
  const columns = v.sheet.columns.filter((c) => filterable(c) && !c.hintFor);
  const choicesOf = (c: Column) => (c.type === "step" ? (v.sheet.steps ?? []) : c.type === "choice" ? (c.options ?? []) : people);
  const now = (c: Column) => v.filters.find((f) => f.column === c.id);
  return (
    <Menu label="Filter" icon="list-filter" right active={!!v.filters.length} open={!!words?.said.length}>
      {words ? <FilterWords v={v} base={base} said={words.said} model={words.model} /> : null}
      <form method="get" action={base} class="flex max-h-[60vh] w-72 flex-col overflow-y-auto">
        <Keep v={v} />
        {columns.map((c) => {
          const f = now(c);
          return (
            <details class="border-b border-fill last:border-b-0" open={!!f}>
              <summary class={cn(ITEM, "list-none")}>
                <Icon name="chevron-right" size={13} color="#90A1B9" />
                {c.name}
              </summary>
              <div class="flex flex-col gap-1 px-2 pb-2">
                {PICKED.has(c.type)
                  ? choicesOf(c).map((o) => (
                      <label class="flex h-7 items-center gap-2 text-[14px]">
                        <input type="checkbox" name={`add.in.${c.id}`} value={o.id} checked={f?.op === "in" && f.values.includes(o.id)} class="accent-primary" />
                        {o.name}
                      </label>
                    ))
                  : TEXT.has(c.type) ? (
                    <input name={`add.has.${c.id}`} value={f?.op === "contains" ? f.text : ""} placeholder="Contains" aria-label={`${c.name} contains`} class={SMALL_INPUT} />
                  ) : (
                    <div class="flex items-center gap-1.5">
                      <input name={`add.from.${c.id}`} placeholder="From" aria-label={`${c.name} from`} class={SMALL_INPUT} />
                      <input name={`add.to.${c.id}`} placeholder="To" aria-label={`${c.name} to`} class={SMALL_INPUT} />
                    </div>
                  )}
              </div>
            </details>
          );
        })}
        <div class="sticky bottom-0 bg-white p-2">
          <button type="submit" class="h-8 w-full cursor-pointer rounded-[6px] bg-primary text-[14.5px] font-medium text-white hover:bg-primary-hover">
            Apply
          </button>
        </div>
      </form>
    </Menu>
  );
}

// F16 · filter words: "Describe the contracts…", sent with the table's state; what couldn't be used shows under it.
function FilterWords({ v, base, said, model }: { v: SheetView; base: string; said: string[]; model: boolean }) {
  if (!model) return <div role="note" class="w-72 border-b border-line px-2 pt-1 pb-2.5 text-[14.5px] leading-normal text-muted">Filters in plain words need an AI model. Pick a question below to filter by hand.</div>;
  return (
    <form method="get" action={`${base}/filter-words`} class="flex w-72 flex-col gap-1.5 border-b border-line p-1 pb-2">
      <Keep v={v} />
      <label class="flex h-8 items-center gap-1.5 rounded-[6px] border border-line px-2 focus-within:border-primary">
        <span class="inline-flex shrink-0 text-primary-text">
          <Icon name="sparkles" size={14} />
        </span>
        <input name="words" required maxlength={300} autocomplete="off" aria-label="Describe the rows" placeholder={`Describe the ${v.sheet.row?.many ?? "rows"}…`} class="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#90A1B9]" />
      </label>
      {said.length ? (
        <div role="status" class="flex flex-col gap-0.5 px-1 text-[13.5px] text-nav">
          {said.map((x) => (
            <span>{x}</span>
          ))}
        </div>
      ) : null}
    </form>
  );
}

// A filter as words: "Status: Draft, Signed", "Customer contains north", "Value a year from $10,000".
export function filterWords(sheet: Sheet, f: Filter, people: { id: string; name: string }[], fmt: Formats = US): string {
  const c = sheet.columns.find((x) => x.id === f.column);
  if (!c) return "";
  if (f.op === "in") {
    const names = f.values.map((id) => (c.type === "step" ? sheet.steps?.find((s) => s.id === id)?.name : c.type === "choice" ? c.options?.find((o) => o.id === id)?.name : people.find((p) => p.id === id)?.name) ?? id);
    return `${c.name}: ${names.join(", ")}`;
  }
  if (f.op === "contains") return `${c.name} contains ${f.text}`;
  const show = (x: number | string | null | undefined) =>
    x === null || x === undefined ? "" : typeof x === "string" ? formatDate(x, fmt) : c.type === "money" ? formatMoney(x, fmt) : formatNumber(x, fmt);
  const from = show(f.from);
  const to = show(f.to);
  return from && to ? `${c.name} ${from} – ${to}` : from ? `${c.name} from ${from}` : `${c.name} up to ${to}`;
}

// The chips line, only when there are filters: each with × to take it off.
export function Chips({ v, base, people }: { v: SheetView; base: string; people: { id: string; name: string }[] }) {
  if (!v.filters.length) return null;
  return (
    <div class="flex min-h-11 flex-wrap items-center gap-1.5 border-b border-line py-1.5 pr-4 pl-10">
      {v.filters.map((f) => (
        <span class="inline-flex h-7 items-center gap-1 rounded-[6px] bg-primary-light pr-1 pl-2.5 text-[14px] text-primary-deep">
          {filterWords(v.sheet, f, people, v.formats)}
          <a href={`${base}?${queryString({ ...v, filters: v.filters.filter((x) => x !== f) })}`} aria-label={`Remove ${filterWords(v.sheet, f, people, v.formats)}`} class="inline-flex size-5 items-center justify-center rounded-[4px] hover:bg-primary-border/50">
            <Icon name="x" size={13} />
          </a>
        </span>
      ))}
      <a href={`${base}?${queryString({ ...v, filters: [] })}`} class="ml-1 text-[14px] text-muted hover:text-ink">
        Clear
      </a>
    </div>
  );
}

// Options: Layout (Table or Board, when the sheet has steps), Group (by a step, choice, person or linked row, a
// person's team, or a date's month)
// and Columns (which to show, kept for this person).
export function OptionsMenu({ v, base }: { v: SheetView; base: string }) {
  const groupable = v.sheet.columns.filter((c) => !c.hintFor && (PICKED.has(c.type) || c.type === "link" || c.type === "date"));
  return (
    <Menu label="Options" icon="sliders-horizontal" right>
      <div class="w-64">
        {v.sheet.steps?.length ? (
          <>
            <div class={LABEL}>Layout</div>
            <div class="flex gap-1 px-1">
              {(["table", "board"] as const).map((l) => (
                <a href={`${base}?${queryString({ ...v, layout: l })}`} class={cn("inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[6px] border text-[14px]", v.layout === l ? "border-primary-border bg-primary-light text-primary-deep" : "border-line hover:bg-fill")}>
                  <Icon name={l === "table" ? "table" : "columns-3"} size={14} />
                  {l === "table" ? "Table" : "Board"}
                </a>
              ))}
            </div>
          </>
        ) : null}
        {v.layout === "table" ? (
          <>
            <div class={LABEL}>Group</div>
            <a href={`${base}?${queryString({ ...v, group: null })}`} class={cn(ITEM, !v.group && "font-medium")}>
              No grouping
            </a>
            {groupable.map((c) => (
              <>
                <a href={`${base}?${queryString({ ...v, group: c.type === "date" ? { column: c.id, by: "month" } : { column: c.id } })}`} class={cn(ITEM, v.group?.column === c.id && v.group.by !== "team" && "font-medium")}>
                  {c.type === "date" ? `${c.name}, by month` : c.name}
                </a>
                {/* A person's own row in People: their team. */}
                {c.type === "person" ? (
                  <a href={`${base}?${queryString({ ...v, group: { column: c.id, by: "team" } })}`} class={cn(ITEM, v.group?.column === c.id && v.group.by === "team" && "font-medium")}>
                    Team (of {c.name})
                  </a>
                ) : null}
              </>
            ))}
          </>
        ) : null}
        <div class={LABEL}>Columns</div>
        {/* Saved at once, as a dragged width is: each change sends the whole list, in its order. */}
        <form hx-post={`${base}/columns?${queryString(v)}`} hx-trigger="change, bike:moved" hx-swap="none" class="flex flex-col px-2 pb-2">
          {/* Each column in the person's order: shown or not, moved up or down. */}
          {[...v.sheet.columns]
            .filter((c) => !c.hintFor && c.id !== v.sheet.titleColumn)
            .sort((a, b) => columnRank(v.sheet, v.order)(a.id) - columnRank(v.sheet, v.order)(b.id))
            .map((c) => (
              <div data-col class="group/col flex h-7 items-center gap-1 text-[14px]">
                <input type="hidden" name="order" value={c.id} />
                <label class="flex min-w-0 flex-1 items-center gap-2">
                  <input type="checkbox" name="show" value={c.id} checked={!v.hidden.includes(c.id)} class="accent-primary" />
                  <span class="truncate">{c.name}</span>
                </label>
                <button type="button" aria-label={`Move ${c.name} up`} class={MOVE} {...{ "@click": "const r = $el.closest('[data-col]'); if (r.previousElementSibling?.matches('[data-col]')) { r.previousElementSibling.before(r); $el.focus(); $dispatch('bike:moved') }" }}>
                  <Icon name="arrow-up" size={13} />
                </button>
                <button type="button" aria-label={`Move ${c.name} down`} class={MOVE} {...{ "@click": "const r = $el.closest('[data-col]'); if (r.nextElementSibling?.matches('[data-col]')) { r.nextElementSibling.after(r); $el.focus(); $dispatch('bike:moved') }" }}>
                  <Icon name="arrow-down" size={13} />
                </button>
              </div>
            ))}
          <label class="mt-1 flex h-7 items-center gap-2 border-t border-fill pt-1 text-[14px]">
            <input type="checkbox" name="frozen" value="1" checked={v.frozen} class="accent-primary" />
            Freeze the first column
          </label>
        </form>
        <a href={`${base}/export`} class={cn(ITEM, "border-t border-fill")}>
          Export as CSV
        </a>
      </div>
    </Menu>
  );
}

// 7d: what picked rows can do besides Delete: Move to step (the moves every picked row can make, read when opened) and
// a change to a person column.
export function BulkActions({ v, base, people }: { v: SheetView; base: string; people: { id: string; name: string }[] }) {
  const personCols = v.sheet.columns.filter((c) => c.type === "person" && v.rows.some((r) => r.cells.some((x) => x.column.id === c.id && x.editable)));
  const state = queryString(v);
  return (
    <>
      {v.sheet.steps?.length ? (
        <span class="relative inline-flex" x-data="{ open: false }" {...{ "@click.outside": "open = false" }}>
          <button type="button" class={QUIET} hx-post={`${base}/bulk/moves?${state}`} hx-include="#table [name=row]:checked" hx-target="next [role=menu]" {...{ "@click": "open = !open" }}>
            <Icon name="arrow-right" size={15} />
            Move to step
          </button>
          <div x-cloak x-show="open" role="menu" class={cn(MENU, "right-0")} />
        </span>
      ) : null}
      {personCols.map((c) => (
        <span class="relative inline-flex" x-data="{ open: false }" {...{ "@click.outside": "open = false" }}>
          <button type="button" class={QUIET} {...{ "@click": "open = !open" }}>
            <Icon name="user" size={15} />
            Change {c.name.toLowerCase()}
          </button>
          <div x-cloak x-show="open" role="menu" class={cn(MENU, "right-0 max-h-72 overflow-y-auto")}>
            {people.map((p) => (
              <button type="button" class={ITEM} hx-post={`${base}/bulk?${state}&col=${c.id}&value=${p.id}`} hx-include="#table [name=row]:checked" hx-target="#table" hx-swap="outerHTML" {...{ "@click": "open = false" }}>
                {p.name}
              </button>
            ))}
          </div>
        </span>
      ))}
    </>
  );
}

export function MoveChoices({ base, state, moves }: { base: string; state: string; moves: { id: string; name: string }[] }) {
  if (!moves.length) return <div class="px-2 py-1.5 text-muted">No step they can all move to</div>;
  return (
    <>
      {moves.map((m) => (
        <button type="button" class={ITEM} hx-post={`${base}/bulk?${state}&step=${m.id}`} hx-include="#table [name=row]:checked" hx-target="#table" hx-swap="outerHTML">
          {m.name}
        </button>
      ))}
    </>
  );
}
