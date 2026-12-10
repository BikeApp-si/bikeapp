// A row in the side panel (F10, screens 7a, 7b, T1): 560 px from the right, the full window height, nothing dimmed.
// Its header names the app and sheet with Edit, Delete and Close; its title block has the step and the moves the person
// may make; then Details (the questions as 36 px rows, in sections that fold, each changed in place), History, and
// the rows of other sheets that point at it. Everything is read and written through the kernel as this person.
import { datedOf, keptByKernel, ledgerOf, type Column, type Sheet, type Step } from "../../appfile/file.ts";
import { canAtAll, linkTarget, may, type Call } from "../../kernel/call.ts";
import { withOtherRows } from "../../kernel/env.ts";
import { keptInForce } from "../../kernel/dated.ts";
import { reversedAmong } from "../../kernel/ledger.ts";
import { rowHistory } from "../../kernel/history.ts";
import { appsFor, findRow, listRows, type Row } from "../../kernel/reads.ts";
import { lineTotals } from "../../kernel/query.ts";
import { shown } from "../../kernel/values.ts";
import type { LoadedApp } from "../../kernel/setup.ts";
import { companyFormats } from "../../kernel/settings.ts";
import { displayValue, formatMoney, type Formats } from "../../lib/format.ts";
import { asPills, DateInput, GrowingNote, moneyAttrs, PersonPicker, Pills, type Choice } from "../record/inputs.tsx";
import { inputText } from "../../lib/parse.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { recordLayout, layoutOf } from "../record/layout.ts";
import { FileActions, FileField, FileLink } from "../record/file-question.tsx";
import { Grid, PersonChip, Pill, ROW, stepTone } from "../table/grid.tsx";
import { COLUMN_ICONS, numeric } from "../table/look.ts";
import { TOP_BAR_BG } from "../../lib/chrome.ts";
import { RowTag } from "../table/row-tag.tsx";
import { StepMenu } from "../table/step-menu.tsx";
import { choicesFor, namesFor, tableColumns, viewRow, type ViewRow } from "./sheet.ts";

export type Related = { app: LoadedApp; sheet: Sheet; column: Column; rows: ViewRow[]; columns: Column[]; canAdd: boolean };
export type RowRecord = {
  app: LoadedApp;
  sheet: Sheet;
  row: ViewRow;
  data: Row["data"];
  canEdit: boolean;
  canDelete: boolean;
  canReverse: boolean; // a ledger's entry not yet reversed, and not itself a reversal (M29)
  kept: string | null; // why a dated row in force has no Edit or Delete (M30)
  sections: { name: string | null; cells: ViewRow["cells"] }[];
  hints: Record<string, string>;
  lines: { sheet: Sheet; columns: Column[]; rows: ViewRow[]; sums: Record<string, number>; formats: Formats } | null;
  related: Related[];
  formats: Formats; // the company's own, as the table reads values
};

// Every sheet, in any app the person can see, with a link column that points at this sheet.
async function relatedTo(call: Call, app: LoadedApp, sheet: Sheet, rowId: string): Promise<Related[]> {
  const out: Related[] = [];
  for (const other of await appsFor(call))
    for (const s of other.file.sheets) {
      if (s.parentSheet && other.id === app.id && s.parentSheet === sheet.id) continue; // its lines, shown in Details
      for (const c of s.columns.filter((x) => x.type === "link")) {
        const t = linkTarget(call, other, c);
        if (!t || t.app.id !== app.id || t.sheet.id !== sheet.id) continue;
        if (!(await canAtAll(call, other, s, "see"))) continue;
        const found = await listRows(call, other.key, s.id, { filters: [{ column: c.id, op: "in", values: [rowId] }] });
        const { names, load } = await namesFor(call, other, s);
        await load(found);
        const rows: ViewRow[] = [];
        for (const r of found) rows.push(await viewRow(call, other, s, r, names));
        out.push({ app: other, sheet: s, column: c, rows, columns: tableColumns(s).filter((x) => x.id !== c.id).slice(0, 4), canAdd: await canAtAll(call, other, s, "add") });
      }
    }
  return out;
}

export async function readRecord(call: Call, appKey: string, rowId: string): Promise<RowRecord> {
  const apps = await appsFor(call);
  const found = await findRow(call, rowId, apps.filter((a) => a.key === appKey));
  const { app, sheet } = found;
  // In full, with what is worked out when read (days left, sums over other rows).
  const row = { ...found.row, data: await withOtherRows(call, app, sheet, found.row.id, found.row.data) };
  const { names, load } = await namesFor(call, app, sheet);
  await load([row]);
  // Values read in the company's own formats (Settings › Money and dates), as the table reads them.
  const f = await companyFormats(call.tx, call.ctx.company);
  const view = await viewRow(call, app, sheet, row, names, f);
  // A file question is answered in the record (an upload), never in a table cell.
  if ((await reversedAmong(call, app, sheet, [row.id])).has(row.id)) view.reversed = true;
  const ledger = ledgerOf(sheet);
  // A dated row that has started is kept as it is: only one still to come is changed or deleted (M30).
  const inForce = !!datedOf(sheet) && view.dated !== "later";
  const canEdit = !ledger && !inForce && (await may(call, app, sheet, "edit", row));
  const canDelete = !ledger && !inForce && (await may(call, app, sheet, "delete", row));
  for (const cell of view.cells)
    if (cell.column.type === "file") cell.editable = canEdit && !cell.column.replacedBy && !keptByKernel(sheet, cell.column.id) && shown(cell.column, row.data, call.ctx.today);
  const byId = new Map(view.cells.map((c) => [c.column.id, c]));
  const sections = recordLayout(layoutOf(sheet))
    .flatMap((t) => t.sections.map((s) => ({ name: s.name ?? (t.name === "Details" ? null : t.name), cells: s.columns.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => !!c && c.column.type !== "step") })))
    .filter((s) => s.cells.length);
  // A worked-out value shown beside another question ("30 days · notice date Oct 15").
  const hints: Record<string, string> = {};
  for (const c of sheet.columns.filter((x) => x.hintFor)) {
    const text = displayValue(c, row.data[c.id], names, f);
    if (text) hints[c.hintFor!] = `${c.name.toLowerCase()} ${text}`;
  }
  const lineSheet = app.file.sheets.find((s) => s.parentSheet === sheet.id);
  let lines: RowRecord["lines"] = null;
  if (lineSheet && (await canAtAll(call, app, lineSheet, "see"))) {
    const got = await listRows(call, app.key, lineSheet.id, { parent: row.id });
    const ln = await namesFor(call, app, lineSheet);
    await ln.load(got);
    const rows: ViewRow[] = [];
    for (const r of got) rows.push(await viewRow(call, app, lineSheet, r, ln.names, f));
    const sums: Record<string, number> = {};
    for (const c of lineTotals(sheet, lineSheet)) sums[c.id] = got.reduce((s, r) => s + (typeof r.data[c.id] === "number" ? (r.data[c.id] as number) : 0), 0);
    lines = { sheet: lineSheet, columns: tableColumns(lineSheet), rows, sums, formats: f };
  }
  return {
    app,
    sheet,
    row: view,
    data: row.data,
    canEdit,
    canDelete,
    canReverse: !!ledger && !view.reversed && typeof row.data[ledger.reverses] !== "string" && (await canAtAll(call, app, sheet, "add")),
    kept: inForce && ((await may(call, app, sheet, "edit", row)) || (await may(call, app, sheet, "delete", row))) ? keptInForce(sheet) : null,
    sections,
    hints,
    lines,
    related: await relatedTo(call, app, sheet, row.id),
    formats: f,
  };
}

// ---- Drawing ----

const ICON_BUTTON = "inline-flex size-8 cursor-pointer items-center justify-center rounded-[6px] text-icon hover:bg-fill";

function MoveButtons({ steps, moves, at, base, rowId, state }: { steps: Step[]; moves: Step[]; at: Step | null; base: string; rowId: string; state: string }) {
  if (!moves.length) return null;
  const here = at ? steps.findIndex((s) => s.id === at.id) : -1;
  const kind = (s: Step) => (s.end === "exit" ? "exit" : steps.findIndex((x) => x.id === s.id) < here ? "back" : "next");
  // Exits first, the next step last as the main button (X1).
  const order = [...moves].sort((a, b) => ["back", "exit", "next"].indexOf(kind(a)) - ["back", "exit", "next"].indexOf(kind(b)));
  return (
    <div class="flex h-7 items-center gap-2 overflow-x-auto">
      {order.map((s) => {
        const k = kind(s);
        return (
          <button
            type="button"
            hx-post={`${base}/move?${state}&row=${rowId}&step=${s.id}&panel=1`}
            hx-target="#panel"
            hx-swap="outerHTML"
            class={cn(
              "inline-flex h-7 shrink-0 cursor-pointer items-center rounded-[6px] px-3 text-[14.5px] font-medium",
              k === "next" ? "bg-primary text-white hover:bg-primary-hover" : k === "exit" ? "border border-line bg-white text-ink hover:bg-fill" : "text-nav hover:bg-fill",
            )}
          >
            {k === "back" ? `Back to ${s.name}` : (s.button ?? s.name)}
          </button>
        );
      })}
    </div>
  );
}

function Value({ cell, hint }: { cell: ViewRow["cells"][number]; hint?: string | undefined }) {
  const c = cell.column;
  return (
    <span class="flex min-w-0 flex-1 items-center gap-1.5">
      {!cell.text ? <span class="text-[#90A1B9]">—</span> : c.type === "file" && typeof cell.value === "string" ? <FileLink id={cell.value} name={cell.text} /> : c.type === "person" ? <PersonChip name={cell.text} /> : c.type === "long_text" ? <span class="whitespace-pre-wrap">{cell.text}</span> : <span class="truncate">{cell.text}</span>}
      {hint ? <span class="truncate text-[13.5px] text-muted">· {hint}</span> : null}
    </span>
  );
}

// One question as a 36 px row (Bike 1's question-row): its type's icon, the label, the value; the sidebar's grey on
// hover, with a copy button for a value and, when the person may change it, a pencil; a click on the value changes it
// too.
const HOVER_BUTTON = cn(ICON_BUTTON.replace("size-8", "size-7"), "shrink-0 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100");

function QuestionRow({ cell, hint, base, state, rowId }: { cell: ViewRow["cells"][number]; hint?: string | undefined; base: string; state: string; rowId: string }) {
  const c = cell.column;
  const change = { "hx-get": `${base}/field?${state}&row=${rowId}&col=${c.id}`, "hx-target": `#field-${c.id}`, "hx-swap": "outerHTML" };
  const inPlace = cell.editable && c.type !== "file";
  return (
    <div id={`field-${c.id}`} class="group/row flex min-h-9 items-center gap-2.5 rounded-[6px] px-2 text-[14.5px] hover:bg-page">
      <Icon name={COLUMN_ICONS[c.type]} size={15} color="#90A1B9" />
      <span class="w-40 shrink-0 truncate text-muted">{c.name}</span>
      {inPlace && cell.text ? (
        <button type="button" class="flex min-w-0 flex-1 cursor-text items-center text-left" {...change}>
          <Value cell={cell} hint={hint} />
        </button>
      ) : (
        <Value cell={cell} hint={hint} />
      )}
      {cell.text && c.type !== "file" ? (
        <button type="button" aria-label={`Copy ${c.name}`} class={HOVER_BUTTON} data-copy={cell.text} {...{ "@click": "navigator.clipboard.writeText($el.dataset.copy)" }}>
          <Icon name="copy" size={14} />
        </button>
      ) : null}
      {cell.editable && c.type === "file" ? (
        <FileActions column={c} value={typeof cell.value === "string" ? cell.value : null} action={`${base}/file?${state}&row=${rowId}&col=${c.id}`} />
      ) : inPlace ? (
        <button type="button" aria-label={`Change ${c.name}`} class={HOVER_BUTTON} {...change}>
          <Icon name="pencil" size={14} />
        </button>
      ) : null}
    </div>
  );
}

export function FieldEditor({ cell, choices, base, state, rowId, typed, problem, f }: { cell: ViewRow["cells"][number]; choices: { id: string; name: string }[] | null; base: string; state: string; rowId: string; typed?: string; problem?: string; f: Formats }) {
  const c = cell.column;
  const save = { "hx-post": `${base}/field?${state}&row=${rowId}&col=${c.id}`, "hx-target": "#panel", "hx-swap": "outerHTML" };
  const input = "h-8 min-w-0 flex-1 rounded-[6px] border border-primary bg-white px-2 text-[15px] outline-none shadow-[0_0_0_3px_#DCEEFF]";
  return (
    <div id={`field-${c.id}`} class="flex flex-col gap-1 rounded-[6px] bg-page px-2 py-1" hx-get={`${base}/row?${state}&row=${rowId}`} hx-trigger="keydown[key=='Escape']" hx-target="#panel" hx-swap="outerHTML">
      <div class="flex min-h-8 items-center gap-2.5 text-[14.5px]">
        <Icon name={COLUMN_ICONS[c.type]} size={15} color="#90A1B9" />
        <span class="w-40 shrink-0 truncate text-muted">{c.name}</span>
        {choices ? (
          <select name={`v.${c.id}`} aria-label={c.name} autofocus class={input} {...save} hx-trigger="change">
            <option value="">—</option>
            {choices.map((o) => (
              <option value={o.id} selected={o.id === cell.value}>
                {o.name}
              </option>
            ))}
          </select>
        ) : (
          <input name={`v.${c.id}`} aria-label={c.name} autofocus autocomplete="off" value={typed ?? inputText(c.type, cell.value, f)} class={input} {...save} hx-trigger="keydown[key=='Enter']" />
        )}
      </div>
      {problem ? (
        <div role="alert" class="pl-[190px] text-[13.5px] text-danger">
          {problem}
        </div>
      ) : null}
    </div>
  );
}

function Lines({ lines }: { lines: NonNullable<RowRecord["lines"]> }) {
  return (
    <section class="mt-3">
      <div class="px-2 pb-1 text-[13.5px] font-medium text-muted">{lines.sheet.name}</div>
      <Grid label={lines.sheet.name} class="[&_tr>:nth-child(2)]:pl-2.5">
        <thead>
          <tr>
            {lines.columns.map((c) => (
              <th class={cn(numeric(c) && "text-right")}>{c.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.rows.map((r) => (
            <tr class={ROW}>
              {r.cells.map((cell) => (
                <td class={cn(numeric(cell.column) && "text-right tabular-nums")}>{cell.text || <span class="text-[#90A1B9]">—</span>}</td>
              ))}
            </tr>
          ))}
          <tr class="text-muted">
            {lines.columns.map((c, i) => (
              <td class={cn(numeric(c) && "text-right")}>{i === 0 ? `${lines.rows.length} ${lines.rows.length === 1 ? (lines.sheet.row?.one ?? "line") : (lines.sheet.row?.many ?? "lines")}` : c.id in lines.sums ? formatMoney(lines.sums[c.id]!, lines.formats) : ""}</td>
            ))}
          </tr>
        </tbody>
      </Grid>
    </section>
  );
}

function Details({ rec, base, state }: { rec: RowRecord; base: string; state: string }) {
  return (
    <div class="flex flex-col gap-1 p-3">
      {rec.sections.map((s) =>
        s.name ? (
          <section x-data="{ open: true }">
            <button type="button" class="flex h-9 w-full cursor-pointer items-center gap-1.5 px-2 text-left text-[13.5px] font-medium text-muted hover:text-ink" {...{ "@click": "open = !open", ":aria-expanded": "open" }} aria-expanded="true">
              <span class="inline-flex transition-transform" {...{ ":class": "open ? 'rotate-90' : ''" }}>
                <Icon name="chevron-right" size={14} />
              </span>
              {s.name}
            </button>
            <div x-show="open">
              {s.cells.map((cell) => (
                <QuestionRow cell={cell} hint={rec.hints[cell.column.id]} base={base} state={state} rowId={rec.row.id} />
              ))}
            </div>
          </section>
        ) : (
          <div>
            {s.cells.map((cell) => (
              <QuestionRow cell={cell} hint={rec.hints[cell.column.id]} base={base} state={state} rowId={rec.row.id} />
            ))}
          </div>
        ),
      )}
      {rec.lines ? <Lines lines={rec.lines} /> : null}
    </div>
  );
}

// The rows of another sheet that point at this one, as a table, with a link to add one already pointing here.
export function RelatedTable({ rel, rowId }: { rel: Related; rowId: string }) {
  return (
    <div class="p-3">
      {rel.canAdd ? (
        <div class="flex justify-end pb-2">
          <a href={`/a/${rel.app.key}?sheet=${rel.sheet.id}&new=1&v.${rel.column.id}=${rowId}`} class="inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-fill hover:text-ink">
            <Icon name="plus" size={14} />
            Add {rel.sheet.row?.one ?? "row"}
          </a>
        </div>
      ) : null}
      <Grid label={rel.sheet.name} class="[&_tr>:nth-child(2)]:pl-2.5">
        <thead>
          <tr>
            <th>{rel.sheet.columns.find((c) => c.id === rel.sheet.titleColumn)?.name ?? rel.sheet.name}</th>
            {rel.columns
              .filter((c) => c.id !== rel.sheet.titleColumn)
              .slice(0, 3)
              .map((c) => (
                <th class={cn(numeric(c) && "text-right")}>{c.name}</th>
              ))}
          </tr>
        </thead>
        <tbody>
          {rel.rows.map((r) => (
            <tr class={ROW}>
              <td>
                <a href={`/a/${rel.app.key}?sheet=${rel.sheet.id}&row=${r.id}`} class="font-medium text-ink hover:underline">
                  {r.title || "—"}
                </a>
              </td>
              {rel.columns
                .filter((c) => c.id !== rel.sheet.titleColumn)
                .slice(0, 3)
                .map((c) => {
                  const cell = r.cells.find((x) => x.column.id === c.id);
                  return <td class={cn(numeric(c) && "text-right tabular-nums")}>{c.type === "step" && r.step ? <Pill tone={stepTone(r.step)}>{r.step.name}</Pill> : cell?.text || <span class="text-[#90A1B9]">—</span>}</td>;
                })}
            </tr>
          ))}
        </tbody>
      </Grid>
    </div>
  );
}

export function HistoryList({ items, note }: { items: Awaited<ReturnType<typeof rowHistory>>; note?: { action: string; problem?: string } }) {
  return (
    <>
    {note ? (
      <form class="flex flex-col gap-1.5 px-5 pt-4" hx-post={note.action} hx-target="#panel-body" hx-swap="innerHTML">
        <textarea name="text" rows={2} aria-label="Add a note" placeholder="Add a note" class="w-full resize-y rounded-[6px] border border-line px-2.5 py-2 text-[14.5px] outline-none focus:border-primary" />
        {note.problem ? <span class="text-[13.5px] text-[#B42318]">{note.problem}</span> : null}
        <button type="submit" class="self-end h-8 cursor-pointer rounded-[6px] bg-primary px-3 text-[14.5px] font-medium text-white hover:bg-primary-hover">Post note</button>
      </form>
    ) : null}
    <ol class="m-0 flex list-none flex-col p-3">
      {items.map((i) => (
        <li class="flex gap-3 border-b border-fill px-2 py-2 text-[14.5px] last:border-b-0">
          <span class="w-36 shrink-0 text-muted">{i.when}</span>
          <span class="min-w-0 flex-1">
            <span class="font-medium">{i.who}</span> <span class="text-nav">{i.text}</span>
          </span>
        </li>
      ))}
    </ol>
    </>
  );
}

const TAB = "inline-flex h-9 cursor-pointer items-center gap-1.5 border-b-2 px-2 text-[14.5px]";

// The panel. tab: Details, History or a related sheet ("app/sheet/column"); edit: every question as an input (7b).
export function RecordPanel({ rec, base, state, edit, problem, typed }: { rec: RowRecord; base: string; state: string; edit?: Choices | null; problem?: string; typed?: { [k: string]: unknown } }) {
  const close = `${base}?${state}`;
  const q = `${state}&row=${rec.row.id}`;
  return (
    <aside
      id="panel"
      aria-label={rec.row.title}
      class="fixed top-0 right-0 z-20 flex h-screen w-[560px] flex-col border-l border-line bg-white"
      {...(edit ? {} : { "hx-get": `${base}/row?${q}`, "hx-trigger": "bike:row from:body, bike:changed[!document.querySelector('#panel [id^=field-] input, #panel [id^=field-] select, #panel [id^=field-] textarea')] from:body", "hx-swap": "outerHTML" })} {...{ "@keydown.escape.window": `if (!document.activeElement.closest('#panel [id^=field-], #commands')) window.location.href = '${close}'` }} x-data>
      <div class={cn("flex h-14 shrink-0 items-center gap-1 border-b border-line pr-3 pl-5", TOP_BAR_BG)}>
        <span class="min-w-0 flex-1 truncate text-[14.5px] text-muted">
          {rec.app.file.name} › {rec.sheet.name}
        </span>
        {rec.canEdit && !edit ? (
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-2.5 text-[14.5px] font-medium hover:bg-fill" hx-get={`${base}/row?${q}&edit=1`} hx-target="#panel" hx-swap="outerHTML">
            <Icon name="pencil" size={14} />
            Edit
          </button>
        ) : null}
        {rec.canReverse && !edit ? (
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] border border-line bg-white px-2.5 text-[14.5px] font-medium hover:bg-fill" hx-post={`${base}/reverse?${q}`} hx-target="#panel" hx-swap="outerHTML">
            <Icon name="undo-2" size={14} />
            Reverse
          </button>
        ) : null}
        {rec.canDelete ? (
          <button type="button" aria-label="Delete" class={ICON_BUTTON} hx-post={`${base}/delete/ask?${state}`} hx-vals={JSON.stringify({ row: rec.row.id })} hx-target="#dialog" hx-swap="innerHTML">
            <Icon name="trash-2" size={16} color="#DC2626" />
          </button>
        ) : null}
        <a href={close} aria-label="Close" class={ICON_BUTTON}>
          <Icon name="x" size={16} />
        </a>
      </div>
      {/* The title block is 80 px, so its line meets the table header's (T1): the title, then the moves, on 28 px lines. */}
      <div class="flex h-20 shrink-0 flex-col justify-center gap-1.5 border-b border-line px-5">
        <div class="flex h-7 items-center gap-3">
          <h2 class="m-0 min-w-0 flex-1 truncate text-[20px] font-semibold">{rec.row.title || "—"}</h2>
          <RowTag sheet={rec.sheet} row={rec.row} f={rec.formats} large />
          {rec.row.step ? <StepMenu steps={rec.sheet.steps ?? []} at={rec.row.step} moves={rec.row.moves} title={rec.row.title} action={(step) => `${base}/move?${q}&step=${step}&panel=1`} target="#panel" large /> : null}
        </div>
        {!edit ? <MoveButtons steps={rec.sheet.steps ?? []} moves={rec.row.moves} at={rec.row.step} base={base} rowId={rec.row.id} state={state} /> : null}
      </div>
      {edit ? (
        <EditForm rec={rec} base={base} state={state} choices={edit} {...(problem ? { problem } : {})} {...(typed ? { typed } : {})} />
      ) : (
        <>
          <nav class="flex shrink-0 gap-1 border-b border-line px-3" aria-label="Record">
            <button type="button" class={cn(TAB, "border-ink font-medium text-ink")} hx-get={`${base}/row?${q}`} hx-target="#panel" hx-swap="outerHTML">
              Details
            </button>
            {/* Details, the related tabs, then History (decided Dec 9). */}
            {rec.related.map((r) => (
              <button type="button" class={cn(TAB, "border-transparent text-muted hover:text-ink")} hx-get={`${base}/row/related?${q}&in=${r.app.key}/${r.sheet.id}/${r.column.id}`} hx-target="#panel-body" hx-swap="innerHTML" {...{ "@click": "$el.parentElement.querySelectorAll('button').forEach(b => b.classList.replace('border-ink','border-transparent')); $el.classList.replace('border-transparent','border-ink')" }}>
                {r.sheet.name}
                <span class="text-muted">{r.rows.length}</span>
              </button>
            ))}
            <button type="button" class={cn(TAB, "border-transparent text-muted hover:text-ink")} hx-get={`${base}/row/history?${q}`} hx-target="#panel-body" hx-swap="innerHTML" {...{ "@click": "$el.parentElement.querySelectorAll('button').forEach(b => b.classList.replace('border-ink','border-transparent')); $el.classList.replace('border-transparent','border-ink')" }}>
              History
            </button>
          </nav>
          <div id="panel-body" class="min-h-0 flex-1 overflow-y-auto">
            {problem ? (
              <div role="alert" class="mx-5 mt-3 text-[14.5px] text-danger">
                {problem}
              </div>
            ) : null}
            <Details rec={rec} base={base} state={state} />
          </div>
          {rec.kept ? (
            <div class="flex min-h-12 shrink-0 items-center gap-2 border-t border-line py-2 pr-3 pl-5 text-[13.5px] text-muted">
              <Icon name="lock" size={14} />
              {rec.kept}
            </div>
          ) : null}
        </>
      )}
    </aside>
  );
}

// 7b: every question the person may change becomes an input; Save or Cancel. ⌘/Ctrl+Enter saves.
function EditForm({ rec, base, state, problem, typed, choices }: { rec: RowRecord; base: string; state: string; problem?: string; typed?: { [k: string]: unknown }; choices: Choices }) {
  return (
    <>
    <form class="flex min-h-0 flex-1 flex-col" hx-post={`${base}/save?${state}&row=${rec.row.id}`} hx-target="#panel" hx-swap="outerHTML" {...{ "@keydown.meta.enter": "$el.requestSubmit()", "@keydown.ctrl.enter": "$el.requestSubmit()" }}>
      <div class="min-h-0 flex-1 overflow-y-auto p-3">
        {rec.sections.map((s) => (
          <div class="mb-2">
            {s.name ? <div class="flex h-9 items-center px-2 text-[13.5px] font-medium text-muted">{s.name}</div> : null}
            {s.cells.map((cell) => (
              cell.editable && cell.column.type === "file" ? (
                // A file question holds a label of its own, so its row is a div (labels can't hold labels).
                <div class="flex min-h-9 items-center gap-2.5 rounded-[6px] px-2 text-[14.5px] focus-within:bg-page">
                  <Icon name={COLUMN_ICONS[cell.column.type]} size={15} color="#90A1B9" />
                  <span class="w-40 shrink-0 truncate text-muted">{cell.column.name}</span>
                  <FileField column={cell.column} value={fileValue(cell, typed)} name={fileValue(cell, typed) === cell.value ? cell.text : null} action={`${base}/upload?sheet=${rec.sheet.id}&col=${cell.column.id}`} flat />
                </div>
              ) : (
                <EditRow rec={rec} cell={cell} base={base} typed={typed?.[`v.${cell.column.id}`]} choices={choices.get(cell.column.id) ?? null} />
              )
            ))}
          </div>
        ))}
      </div>
      {problem ? (
        <div role="alert" class="px-5 pb-2 text-[14.5px] text-danger">
          {problem}
        </div>
      ) : null}
      <div class="flex shrink-0 items-center justify-end gap-2 border-t border-line px-5 py-3">
        <span data-changes class="mr-auto text-[14px] text-muted" />
        <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] border border-line bg-white px-3 text-[15px] font-medium hover:bg-fill" hx-get={`${base}/row?${state}&row=${rec.row.id}`} hx-target="#panel" hx-swap="outerHTML">
          Cancel
        </button>
        <button type="submit" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-primary px-4 text-[15px] font-medium text-white hover:bg-primary-hover">
          Save
        </button>
      </div>
    </form>
    </>
  );
}

// A file question's value in the edit form: what was sent back with a refusal, else the row's.
function fileValue(cell: ViewRow["cells"][number], typed?: { [k: string]: unknown }): string | null {
  const t = typed?.[`v.${cell.column.id}`];
  if (typeof t === "string") return t || null;
  return typeof cell.value === "string" ? cell.value : null;
}

export type Choices = Map<string, Choice[] | null>;

// One question of 7b as a 36 px row: icon, label, its input (a box only with focus), "Was …" once it is changed,
// "Required" at its end; what's wrong with it is said under it as it is typed (the check route).
function EditRow({ rec, cell, base, typed, choices }: { rec: RowRecord; cell: ViewRow["cells"][number]; base: string; typed?: unknown; choices: Choice[] | null }) {
  const c = cell.column;
  const asked = cell.editable || c.id === rec.sheet.titleColumn;
  // Pills and a person's list hold buttons of their own, so their row is a div (a label would press the first one).
  const Row = asked && (asPills(c, choices) || (c.type === "person" && choices)) ? "div" : "label";
  return (
    <div class="rounded-[6px] focus-within:bg-page">
      <Row class="flex min-h-9 items-center gap-2.5 px-2 text-[14.5px]">
        <Icon name={COLUMN_ICONS[c.type]} size={15} color="#90A1B9" />
        <span class="w-40 shrink-0 truncate text-muted">{c.name}</span>
        {asked ? (
          <span class="flex min-w-0 flex-1 items-center gap-2" data-choices={c.id}>
            <EditInput cell={cell} typed={typed} choices={choices} f={rec.formats} check={{ "hx-post": `${base}/check?sheet=${rec.sheet.id}&col=${c.id}`, "hx-trigger": "input changed delay:300ms, change", "hx-target": `#check-${c.id}`, "hx-swap": "innerHTML" }} />
            <span data-was-note={`v.${c.id}`} hidden class="shrink-0 text-[13px] text-muted" />
            {c.required ? <span class="shrink-0 text-[13px] text-muted">Required</span> : null}
          </span>
        ) : (
          <Value cell={cell} />
        )}
      </Row>
      {asked ? <div id={`check-${c.id}`} role="alert" class="pl-[190px] text-[13.5px] text-danger empty:hidden" /> : null}
    </div>
  );
}

function EditInput({ cell, typed, choices, f, check }: { cell: ViewRow["cells"][number]; typed?: unknown; choices: Choice[] | null; f: Formats; check: Record<string, string> }) {
  const c = cell.column;
  // An input shows its box only with focus (the form's flat look).
  const cls = "h-8 min-w-0 flex-1 rounded-[6px] border border-transparent bg-transparent px-2 text-[15px] outline-none focus:border-primary focus:bg-white focus:shadow-[0_0_0_3px_#DCEEFF]";
  const value = typed ?? cell.value;
  // What "Was …" compares with: the value as the form first drew it, and as the record reads it.
  const was = (orig: string) => ({ "data-was": cell.text, "data-orig": orig, ...check });
  if (choices && asPills(c, choices)) return <Pills column={c} value={value} choices={choices} extra={was(typeof cell.value === "string" ? cell.value : "")} />;
  if (c.type === "person" && choices) return <PersonPicker column={c} value={value} choices={choices} extra={was(typeof cell.value === "string" ? cell.value : "")} />;
  if (choices)
    return (
      <select name={`v.${c.id}`} aria-label={c.name} class={cls} {...was(typeof cell.value === "string" ? cell.value : "")}>
        <option value="">—</option>
        {choices.map((o) => (
          <option value={o.id} selected={o.id === value}>
            {o.name}
          </option>
        ))}
      </select>
    );
  const orig = inputText(c.type, cell.value, f);
  const text = typeof typed === "string" ? typed : orig;
  if (c.type === "long_text") return <GrowingNote column={c} text={text} class={cls.replace("h-8 ", "")} attrs={was(orig)} />;
  if (c.type === "date") return <DateInput column={c} text={text} f={f} class={cls} attrs={was(orig)} />;
  return <input name={`v.${c.id}`} aria-label={c.name} autocomplete="off" value={text} class={cls} {...moneyAttrs(c, f)} {...was(orig)} />;
}

// The choices for every question an edit form asks; people with their job titles.
export async function editChoicesFor(call: Call, rec: RowRecord): Promise<Choices> {
  const m: Choices = new Map<string, Choice[] | null>();
  let titles: Map<string, string | null> | null = null;
  for (const s of rec.sections)
    for (const cell of s.cells) {
      if (!(cell.editable || cell.column.id === rec.sheet.titleColumn)) continue;
      const choices: Choice[] | null = await choicesFor(call, rec.app, cell.column);
      if (cell.column.type === "person" && choices) {
        titles ??= new Map((await call.tx.unsafe<{ id: string; title: string | null }[]>(`select id::text as id, title from "${call.setup.schema}".people`)).map((p) => [p.id, p.title]));
        for (const o of choices) o.hint = titles.get(o.id) ?? null;
      }
      m.set(cell.column.id, choices);
    }
  return m;
}
