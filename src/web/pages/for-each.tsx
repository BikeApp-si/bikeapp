// Add one for every row of … (Bike 1's 0.7 S2 for-each dialog): the rows picked in the table, a sheet to add to, how
// each new row is filled in (the row itself, a question copied from it, or one answer asked here for all), then what
// would be added and each one that can't be, with why. Nothing is added until Add; then all of them, or none, through
// the kernel (src/kernel/for-each.ts), which also checks the person is an admin.
import type { Column } from "../../appfile/file.ts";
import { KernelError } from "../../kernel/company.ts";
import { addForEach, forEachTargets, previewForEach, type ForEachColumn } from "../../kernel/for-each.ts";
import { appsFor } from "../../kernel/reads.ts";
import type { Call } from "../../kernel/call.ts";
import { parseInput } from "../../lib/parse.ts";
import { Icon } from "../icons.tsx";
import { Button, cn } from "../kit.tsx";
import type { Ctx, Deps } from "../routes.ts";
import { COLUMN_ICONS } from "../table/look.ts";
import { choicesFor, type SheetView } from "./sheet.ts";

type Target = Awaited<ReturnType<typeof forEachTargets>>[number];
type Preview = Awaited<ReturnType<typeof previewForEach>>;
type Choices = Record<string, { id: string; name: string }[] | null>;

export type ForEachState = {
  rows: string[];
  targets: Target[];
  target: Target | null;
  typed: Record<string, string>;
  preview: Preview | null;
  choices: Choices;
  error: string | null;
};

const keyOf = (t: Target) => `${t.app}:${t.sheet}`;
const words = (n: number, w: { one: string; many: string }) => `${n} ${n === 1 ? w.one : w.many}`;

// The answers typed for the asked questions, read as the table reads them; a problem stops the preview.
function valuesOf(columns: ForEachColumn[], typed: Record<string, string>): { values: Record<string, unknown> } | { problem: string } {
  const values: Record<string, unknown> = {};
  for (const c of columns) {
    if (c.how !== "asked" || !c.column) continue;
    const raw = typed[c.id];
    if (raw === undefined || raw === "") continue;
    if (["choice", "person", "link", "file"].includes(c.column.type)) {
      values[c.id] = raw;
      continue;
    }
    const p = parseInput(c.column.type, raw, c.column.name);
    if (!p.ok) return { problem: p.error };
    values[c.id] = p.value;
  }
  return { values };
}

// Everything the dialog shows, worked out from the form as sent: the rows, the sheet picked, what was typed.
// read: runs reads as this person (the page's own).
export async function forEachState(c: Ctx, d: Deps, ctx: Parameters<typeof previewForEach>[1], read: <T>(fn: (call: Call) => Promise<T>) => Promise<T>): Promise<ForEachState> {
  const form = await c.req.parseBody({ all: true });
  const rows = ([] as unknown[]).concat(form.row ?? []).map(String);
  const typed: Record<string, string> = {};
  for (const [k, v] of Object.entries(form)) if (k.startsWith("v.") && typeof v === "string") typed[k.slice(2)] = v;
  const state: ForEachState = { rows, targets: [], target: null, typed, preview: null, choices: {}, error: null };
  try {
    state.targets = await forEachTargets(d.sql, ctx, rows);
    const to = typeof form.to === "string" ? form.to : "";
    state.target = state.targets.find((t) => keyOf(t) === to) ?? state.targets.find((t) => t.links) ?? null;
    if (!state.target) return state;
    const input = { rowIds: rows, app: state.target.app, sheet: state.target.sheet, values: {} };
    const first = await previewForEach(d.sql, ctx, input);
    const got = valuesOf(first.columns, typed);
    if ("problem" in got) {
      state.preview = first;
      state.error = got.problem;
    } else state.preview = Object.keys(got.values).length ? await previewForEach(d.sql, ctx, { ...input, values: got.values }) : first;
    const target = state.target;
    state.choices = await read(async (call) => {
      const app = (await appsFor(call)).find((a) => a.key === target.app)!;
      const out: Choices = {};
      for (const col of state.preview!.columns) if (col.how === "asked" && col.column) out[col.id] = await choicesFor(call, app, col.column);
      return out;
    });
  } catch (e) {
    if (!(e instanceof KernelError)) throw e;
    state.error = e.errors.join(" ");
  }
  return state;
}

// Add: all of them, or none. The values as the preview read them.
export async function forEachAdd(d: Deps, ctx: Parameters<typeof addForEach>[1], s: ForEachState) {
  if (!s.target || !s.preview) throw new KernelError(s.error ?? "Pick a sheet to add to.");
  const got = valuesOf(s.preview.columns, s.typed);
  if ("problem" in got) throw new KernelError(got.problem);
  const out = await addForEach(d.sql, ctx, { rowIds: s.rows, app: s.target.app, sheet: s.target.sheet, values: got.values });
  return { ...out, text: `${words(out.ids.length, s.preview.row)} added.` };
}

function AskedInput({ column, value, choices, again }: { column: Column; value: string; choices: { id: string; name: string }[] | null; again: string }) {
  const cls = "h-8 min-w-0 flex-1 rounded-[6px] border border-transparent bg-transparent px-2 text-[15px] outline-none hover:border-line focus:border-primary focus:bg-white focus:shadow-[0_0_0_3px_#DCEEFF]";
  // The preview again as an answer is typed (only its part is swapped, so the box keeps its focus).
  const live = { "hx-post": again, "hx-include": "closest form", "hx-trigger": choices ? "change" : "input changed delay:250ms", "hx-select": "#for-each-preview", "hx-target": "#for-each-preview", "hx-swap": "outerHTML" };
  if (choices)
    return (
      <select name={`v.${column.id}`} aria-label={column.name} class={cls} {...live}>
        <option value="">—</option>
        {choices.map((o) => (
          <option value={o.id} selected={o.id === value}>
            {o.name}
          </option>
        ))}
      </select>
    );
  return <input name={`v.${column.id}`} aria-label={column.name} autocomplete="off" value={value} class={cls} {...live} />;
}

function Row({ icon, label, right, children }: { icon: string; label: string; right?: string; children?: unknown }) {
  return (
    <div class="flex min-h-9 items-center gap-2.5 rounded-[6px] px-2 text-[14.5px] focus-within:bg-page">
      <Icon name={icon} size={15} color="#90A1B9" />
      <span class="w-36 shrink-0 truncate text-muted">{label}</span>
      <span class="flex min-w-0 flex-1 items-center">{children as never}</span>
      {right ? <span class="text-[13px] text-muted">{right}</span> : null}
    </div>
  );
}

export function ForEachPreview({ v, s, add }: { v: SheetView; s: ForEachState; add: string }) {
  const p = s.preview;
  const refused = p?.rows.filter((r) => r.problem) ?? [];
  const many = p ? (p.rows.length === 1 ? p.row.one : p.row.many) : "";
  return (
    <div id="for-each-preview" class="flex flex-col gap-3.5">
      {p ? (
        refused.length ? (
          <div class="rounded-[8px] border border-line px-3 py-1 text-[15px]" aria-label="Can't be added" role="group">
            {refused.slice(0, 5).map((r, i) => (
              <div class={cn("flex gap-3 py-1.5", i < Math.min(refused.length, 5) - 1 && "border-b border-fill")}>
                <span class="shrink-0 font-medium">{r.title}</span>
                <span class="text-danger">{r.problem}</span>
              </div>
            ))}
            {refused.length > 5 ? <div class="py-1.5 text-muted">and {refused.length - 5} more</div> : null}
          </div>
        ) : (
          <div class="text-[15px] text-nav">
            {p.rows.length} {many} to add to {p.sheet}, one for each {v.rowOne}. Recorded in the Audit log.
          </div>
        )
      ) : null}
      {s.error ? <div class="text-[15px] text-danger">{s.error}</div> : null}
      <div class="flex justify-end gap-2">
        <Button {...{ "@click": "$root.remove()" }}>Cancel</Button>
        <button type="button" hx-post={add} hx-include="closest form" hx-target="#table" hx-swap="outerHTML" disabled={!p || !!refused.length || !!s.error} class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-primary px-3 text-[15px] font-medium text-white hover:bg-primary-hover disabled:cursor-default disabled:opacity-50">
          {p ? `Add ${p.rows.length} ${many}` : "Add"}
        </button>
      </div>
    </div>
  );
}

export function ForEachDialog({ v, base, state, s }: { v: SheetView; base: string; state: string; s: ForEachState }) {
  const again = `${base}/for-each?${state}`;
  const add = `${base}/for-each/add?${state}`;
  const title = `Add one for each of ${words(s.rows.length, { one: v.rowOne, many: v.sheet.row?.many ?? "rows" })}`;
  const label = (t: Target) => `${t.sheetName} · ${t.appName}`;
  return (
    <div id="for-each" x-data class="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(15,23,43,.32)]" {...{ "@keydown.escape.window": "$root.remove()" }}>
      <form role="dialog" aria-modal="true" aria-labelledby="for-each-title" class="flex max-h-[85vh] w-[520px] flex-col gap-3.5 overflow-auto rounded-[12px] bg-white p-5 shadow-[0_24px_48px_rgba(15,23,43,.2)]" {...{ "@submit.prevent": "" }}>
        <h2 id="for-each-title" class="m-0 text-base font-semibold">
          {title}
        </h2>
        {s.rows.map((id) => (
          <input type="hidden" name="row" value={id} />
        ))}
        <input type="hidden" name="to" value={s.target ? keyOf(s.target) : ""} />
        <div class="flex flex-col">
          <Row icon="link" label="Add to">
            <span class="relative flex-1" x-data="{ open: false }" {...{ "@click.outside": "open = false" }}>
              <button type="button" aria-label="Add to" aria-haspopup="listbox" class="flex h-8 w-full cursor-pointer items-center gap-1.5 rounded-[6px] px-2 text-left text-[15px] hover:bg-fill" {...{ "@click": "open = !open" }}>
                <span class="flex-1 truncate">{s.target ? label(s.target) : <span class="text-muted">Pick a sheet</span>}</span>
                <Icon name="chevron-down" size={14} />
              </button>
              <div x-cloak x-show="open" role="listbox" aria-label="Add to" class="absolute top-full left-0 z-10 mt-1 flex max-h-64 w-full flex-col overflow-auto rounded-[8px] border border-line bg-white p-1 shadow-[0_4px_16px_rgba(15,23,43,.08)]">
                {s.targets.map((t) => (
                  <button type="button" role="option" aria-selected={s.target && keyOf(t) === keyOf(s.target) ? "true" : "false"} class="flex h-8 cursor-pointer items-center rounded-[6px] px-2 text-left text-[14.5px] hover:bg-fill" hx-post={again} hx-include="closest form" hx-vals={JSON.stringify({ to: keyOf(t) })} hx-target="#dialog" hx-swap="innerHTML">
                    {label(t)}
                  </button>
                ))}
              </div>
            </span>
          </Row>
          {s.preview?.columns.map((col) => (
            <Row icon={col.column ? COLUMN_ICONS[col.column.type] : col.how === "row" ? "link" : "type"} label={col.name} {...(col.how === "asked" && col.column?.required ? { right: "Required" } : {})}>
              {col.how === "row" ? (
                <span class="px-2 text-muted">The {v.rowOne} itself</span>
              ) : col.how === "copied" ? (
                <span class="px-2 text-muted">Copied from {col.from}</span>
              ) : (
                <AskedInput column={col.column!} value={s.typed[col.id] ?? ""} choices={s.choices[col.id] ?? null} again={again} />
              )}
            </Row>
          ))}
        </div>
        <ForEachPreview v={v} s={s} add={add} />
      </form>
    </div>
  );
}
