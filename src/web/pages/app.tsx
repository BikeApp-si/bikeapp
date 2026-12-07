// An app's Data tab (F9, screens 6a, 7d, 7e, T1): its sheets as one table each, read with the person's own access.
// Cells change in place, a new row is added as a row of the table, rows move on from their status, and picked rows
// are deleted as one change; each write goes through the kernel and leaves an Undo bar. Every part re-reads the
// table with the person's access, also when another person's change arrives (live updates).
import type { Column } from "../../appfile/file.ts";
import { KernelError } from "../../kernel/company.ts";
import { asPerson } from "../../kernel/reads.ts";
import { undo, write, type Ctx as WriteCtx, type Op } from "../../kernel/write.ts";
import { dayIn, displayValue, formatMoney, US } from "../../lib/format.ts";
import { inputText, parseInput } from "../../lib/parse.ts";
import { Icon } from "../icons.tsx";
import { Button, cn, Shell, TopBar } from "../kit.tsx";
import { company, person, type Ctx, type Deps, type RouteDef } from "../routes.ts";
import { CHECK, FOOT, Grid, Head, Pill, PersonChip, QUIET, ROW, RowCheck, stepTone, TitleTile, TOOLBAR, UNDER_TOOLBAR } from "../table/grid.tsx";
import { COLUMN_ICONS, hasTile, numeric } from "../table/look.ts";
import { shellFor } from "./frame.tsx";
import { choicesFor, namesFor, sheetView, type Cell, type SheetQuery, type SheetView, type ViewRow } from "./sheet.ts";

const PAGE = "/a/:app";
const CELL_INPUT = "h-8 w-full min-w-36 rounded-[6px] border border-primary bg-white px-2 text-[15px] outline-none shadow-[0_0_0_3px_#DCEEFF]";

// The table's state, kept in the address of every part so a write redraws the same table.
function queryOf(c: Ctx): SheetQuery {
  const q = c.req.query();
  const dir = q.dir === "desc" ? "desc" : "asc";
  return { ...(q.sheet ? { sheet: q.sheet } : {}), ...(q.q ? { search: q.q } : {}), ...(q.sort ? { sort: { column: q.sort, dir } } : {}) };
}
function stateOf(v: Pick<SheetView, "sheet" | "sort" | "search">, extra: Record<string, string> = {}) {
  const p = new URLSearchParams({ sheet: v.sheet.id });
  if (v.search) p.set("q", v.search);
  if (v.sort) (p.set("sort", v.sort.column), p.set("dir", v.sort.dir));
  for (const [k, x] of Object.entries(extra)) p.set(k, x);
  return p.toString();
}

const read = <T,>(c: Ctx, d: Deps, fn: Parameters<typeof asPerson<T>>[4]) => asPerson(d.sql, company(c).address, person(c).id, d.now(), fn);
const writeCtx = (c: Ctx, d: Deps): WriteCtx => {
  const now = d.now();
  return { company: company(c).address, person: person(c).id, way: "screen", today: dayIn(now, company(c).timeZone), now };
};
const viewOf = (c: Ctx, d: Deps, qy: SheetQuery) => read<SheetView>(c, d, (call) => sheetView(call, c.req.param("app")!, qy));

// ---- Drawing ----

function StepCell({ row, base }: { row: ViewRow; base: string }) {
  if (!row.step) return null;
  const pill = <Pill tone={stepTone(row.step)}>{row.step.name}</Pill>;
  if (!row.moves.length) return pill;
  return (
    <span class="relative inline-flex" x-data="{ open: false }" {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
      <button type="button" aria-haspopup="menu" aria-label={`Move ${row.title} on`} class="inline-flex cursor-pointer items-center gap-1 rounded-[4px]" {...{ "@click.stop": "open = !open" }}>
        <Pill tone={stepTone(row.step)} class="gap-1 pr-1">
          {row.step.name}
          <Icon name="chevron-down" size={13} />
        </Pill>
      </button>
      <div x-cloak x-show="open" role="menu" class="absolute top-full right-0 z-10 mt-1 flex min-w-40 flex-col rounded-[8px] border border-line bg-white p-1 shadow-[0_4px_16px_rgba(15,23,43,.08)]">
        {row.moves.map((s) => (
          <button type="button" role="menuitem" class="flex h-8 cursor-pointer items-center rounded-[6px] px-2 text-left hover:bg-fill" hx-post={`${base}/move?row=${row.id}&step=${s.id}`} hx-target="#table" hx-swap="outerHTML">
            <Pill tone={stepTone(s)}>{s.button ?? s.name}</Pill>
          </button>
        ))}
      </div>
    </span>
  );
}

function CellText({ cell }: { cell: Cell }) {
  const c = cell.column;
  if (c.type === "step") return null;
  if (!cell.text) return <span class="text-[#90A1B9]">—</span>;
  if (c.type === "person") return <PersonChip name={cell.text} />;
  if (c.type === "file") return <Icon name="file" size={15} color="#62748E" label={cell.text} />;
  if (c.type === "date" || c.type === "datetime") return <span class="text-nav">{cell.text}</span>;
  return <>{cell.text}</>;
}

function TableRow({ v, row, base, state }: { v: SheetView; row: ViewRow; base: string; state: string }) {
  return (
    <tr class={ROW} data-row={row.id}>
      <td class={CHECK}>{v.canDelete ? <RowCheck id={row.id} label={`Pick ${row.title}`} /> : null}</td>
      {row.cells.map((cell, i) => {
        const c = cell.column;
        // An editable cell opens its editor on a click or Enter, not on one inside the editor itself.
        const edit = cell.editable
          ? { tabindex: 0, "hx-get": `${base}/cell?${state}&row=${row.id}&col=${c.id}`, "hx-trigger": "click[!target.closest('input,select,button')], keydown[key=='Enter'&&target.tagName=='TD']", "hx-swap": "innerHTML" }
          : {};
        return (
          <td id={`cell-${row.id}-${c.id}`} data-cell class={cn("focus:outline-2 focus:-outline-offset-2 focus:outline-primary",numeric(c) && "text-right tabular-nums", cell.editable && "cursor-text")} {...edit}>
            {c.type === "step" ? <StepCell row={row} base={base} /> : i === 0 && hasTile(c) ? <TitleTile id={row.id} name={row.title || cell.text} /> : <CellText cell={cell} />}
          </td>
        );
      })}
    </tr>
  );
}

// The table and its totals: the part every write and every live update redraws.
export function SheetTable({ v, base, open }: { v: SheetView; base: string; open?: boolean }) {
  const state = stateOf(v);
  const sortHref = (col: Column) => {
    const dir = v.sort?.column === col.id && v.sort.dir === "asc" ? "desc" : "asc";
    return `${base}?${stateOf({ ...v, sort: { column: col.id, dir } })}`;
  };
  return (
    <div id="table" hx-get={`${base}/table?${state}`} hx-trigger="bike:changed from:body" hx-swap="outerHTML" style={UNDER_TOOLBAR} {...{ "x-init": "picked = []" }}>
      <Grid label={v.sheet.name}>
        <thead>
          <tr>
            <th class={CHECK} />
            {v.columns.map((c) => (
              <Head icon={COLUMN_ICONS[c.type]} right={numeric(c)} sorted={v.sort?.column === c.id ? v.sort.dir : null} href={sortHref(c)}>
                {c.name}
              </Head>
            ))}
          </tr>
        </thead>
        <tbody data-keys>
          {v.rows.map((r) => (
            <TableRow v={v} row={r} base={base} state={state} />
          ))}
          {v.canAdd ? <AddRowButton v={v} base={base} state={state} open={open} /> : null}
        </tbody>
        <tfoot>
          <tr class={FOOT}>
            <td class={CHECK} />
            {v.columns.map((c, i) => (
              <td class={cn(numeric(c) && "text-right")}>{i === 0 ? `Count ${v.count}` : c.type === "money" && c.id in v.sums ? `Sum ${formatMoney(v.sums[c.id]!, US)}` : ""}</td>
            ))}
          </tr>
        </tfoot>
      </Grid>
    </div>
  );
}

// open: the form opens as soon as the table is drawn (the Do it yourself link, ?new=1).
function AddRowButton({ v, base, state, open }: { v: SheetView; base: string; state: string; open?: boolean }) {
  return (
    <tr id="new-row" {...(open ? { "hx-get": `${base}/new?${state}`, "hx-trigger": "load", "hx-swap": "outerHTML" } : {})}>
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
function ValueInput({ column, value, choices, attrs }: { column: Column; value: unknown; choices: { id: string; name: string }[] | null; attrs?: Record<string, unknown> }) {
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
  return <input name={`v.${column.id}`} aria-label={column.name} value={inputText(column.type, value, US)} autocomplete="off" class={CELL_INPUT} {...attrs} />;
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

function SheetToolbar({ v, base }: { v: SheetView; base: string }) {
  return (
    <div class={TOOLBAR}>
      <label class="inline-flex h-7 w-52 shrink-0 items-center gap-3 rounded-[6px] px-2 text-[14.5px] text-muted hover:bg-active-nav focus-within:text-ink focus-within:ring-1 focus-within:ring-line">
        <Icon name="search" size={16} />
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
      {v.tabs.length > 1
        ? v.tabs.map((t) => (
            <a href={`${base}?sheet=${t.id}`} class={cn(QUIET, t.id === v.sheet.id && "font-medium text-ink")} {...(t.id === v.sheet.id ? { "aria-current": "page" } : {})}>
              {t.name}
              <span class="text-muted">{t.count}</span>
            </a>
          ))
        : null}
      <span class="flex-1" />
      <span x-cloak x-show="picked.length" class="inline-flex items-center gap-1">
        <span class="mr-2 text-[14.5px] font-medium" x-text="picked.length + ' selected'" />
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

function DataPage({ v, base, color, open }: { v: SheetView; base: string; color: string; open: boolean }) {
  return (
    <>
      <TopBar title={v.app.file.name} icon={<Icon name={v.app.file.icon} color={color} />}>
        {v.canAdd ? (
          <button type="button" class="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[6px] bg-primary px-3 text-[15px] font-medium text-white shadow-[0_1px_2px_rgba(15,92,168,.25)] hover:bg-primary-hover" hx-get={`${base}/new?${stateOf(v)}`} hx-target="#new-row" hx-swap="outerHTML">
            <Icon name="plus" size={15} />
            {v.sheet.addAction ?? `New ${v.rowOne}`}
          </button>
        ) : null}
      </TopBar>
      <div class="relative min-h-0 flex-1 overflow-auto" x-data="{ picked: [] }" {...{ "@keydown.window.slash": "if (!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)) { $event.preventDefault(); document.getElementById('search').focus() }" }}>
        <SheetToolbar v={v} base={base} />
        <SheetTable v={v} base={base} open={open} />
        <div id="dialog" />
        <div id="toast" />
      </div>
    </>
  );
}

// ---- Writes ----

// Runs a write and redraws the table with its Undo bar; a refusal comes back in plain words.
async function written(c: Ctx, d: Deps, ops: (v: SheetView) => Op[] | Promise<Op[]>, words: (v: SheetView) => string | Promise<string>, onRefused?: (text: string, v: SheetView) => Response | Promise<Response>) {
  const base = `/a/${c.req.param("app")}`;
  const before = await viewOf(c, d, queryOf(c));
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
  return c.html(
    <>
      <SheetTable v={after} base={base} />
      <UndoBar text={text} changeSet={set} base={base} state={stateOf(after)} />
    </>,
  );
}

// The typed values of a form, by column, read as the table reads them; the first problem, if any.
function valuesFrom(form: Record<string, unknown>, columns: Column[]): { values: Record<string, unknown> } | { problem: string } {
  const values: Record<string, unknown> = {};
  for (const col of columns) {
    const raw = form[`v.${col.id}`];
    if (typeof raw !== "string") continue;
    if (col.type === "choice" || col.type === "person" || col.type === "link") {
      values[col.id] = raw || null;
      continue;
    }
    const p = parseInput(col.type, raw, col.name, US);
    if (!p.ok) return { problem: p.error };
    values[col.id] = p.value;
  }
  return { values };
}

const rowOf = (v: SheetView, id: string | undefined) => {
  const r = v.rows.find((x) => x.id === id);
  if (!r) throw new KernelError("That row doesn't exist, or you can't see it.");
  return r;
};

export const appRoutes: RouteDef[] = [
  {
    method: "get",
    path: PAGE,
    access: "person",
    handle: async (c, d) => {
      const shell = await shellFor(c, d);
      const key = c.req.param("app")!;
      const v = await viewOf(c, d, queryOf(c)).catch((e) => (e instanceof KernelError ? null : Promise.reject(e)));
      if (!v) return c.notFound();
      const color = shell.apps.find((a) => a.id === key)?.color ?? "currentColor";
      return c.html(
        <Shell shell={shell} title={v.app.file.name} scripts={["table-keys.js"]}>
          <DataPage v={v} base={`/a/${key}`} color={color} open={c.req.query("new") === "1" && v.canAdd} />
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
    // A cell's editor: its value as typed, Enter saves, Esc puts it back.
    method: "get",
    path: `${PAGE}/cell`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const base = `/a/${c.req.param("app")}`;
      const { row: rowId, col } = c.req.query();
      const out = await read(c, d, async (call) => {
        const v = await sheetView(call, c.req.param("app")!, queryOf(c));
        const cell = rowOf(v, rowId).cells.find((x) => x.column.id === col && x.editable);
        if (!cell) throw new KernelError("You can't change that here.");
        return { v, cell, choices: await choicesFor(call, v.app, cell.column) };
      });
      return c.html(<CellEditor base={base} state={stateOf(out.v)} rowId={rowId!} cell={out.cell} choices={out.choices} />);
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
          const got = valuesFrom(form, [cell.column]);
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
          return c.html(<CellEditor base={base} state={stateOf(v)} rowId={rowId!} cell={cell} choices={choices} typed={typeof typed === "string" && !choices ? typed : undefined} problem={problem ?? text} />);
        },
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
      return written(
        c,
        d,
        (v) => [{ kind: "move", app: v.app.key, sheet: v.sheet.id, row: rowOf(v, rowId).id, step: step ?? "" }],
        (v) => `Moved ${rowOf(v, rowId).title} to ${v.sheet.steps?.find((s) => s.id === step)?.name ?? ""}`,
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
      return c.html(<NewRow v={out.v} base={`/a/${c.req.param("app")}`} choices={out.choices} />);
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
          const got = valuesFrom(form, v.quick);
          if ("problem" in got) throw new KernelError(got.problem);
          values = got.values;
          return [{ kind: "add", app: v.app.key, sheet: v.sheet.id, values }];
        },
        async (v) => {
          const got = valuesFrom(form, v.quick);
          const title = v.sheet.columns.find((x) => x.id === v.sheet.titleColumn);
          if (!title || "problem" in got) return `Added a ${v.rowOne}`;
          const names = await read(c, d, async (call) => (await namesFor(call, v.app, v.sheet)).names);
          return `Added ${displayValue(title, got.values[title.id], names, US) || `a ${v.rowOne}`}`;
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
    // Delete (7e): the picked rows by name, what happens, and Delete N rows. Every change can be undone.
    method: "post",
    path: `${PAGE}/delete/ask`,
    access: "person",
    partOf: PAGE,
    handle: async (c, d) => {
      const ids = (await c.req.parseBody({ all: true })).row;
      const picked = (Array.isArray(ids) ? ids : ids ? [ids] : []).map(String);
      const v = await viewOf(c, d, queryOf(c));
      const rows = v.rows.filter((r) => picked.includes(r.id));
      return c.html(<DeleteDialog v={v} rows={rows} base={`/a/${c.req.param("app")}`} />);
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
      return c.html(
        <>
          <SheetTable v={v} base={base} />
          <UndoBar text={text} base={base} state={stateOf(v)} />
        </>,
      );
    },
  },
];

function CellEditor({ base, state, rowId, cell, choices, typed, problem }: { base: string; state: string; rowId: string; cell: Cell; choices: { id: string; name: string }[] | null; typed?: string; problem?: string }) {
  const save = { "hx-post": `${base}/cell?${state}&row=${rowId}&col=${cell.column.id}`, "hx-target": "#table", "hx-swap": "outerHTML", "hx-include": "this" };
  return (
    <div hx-get={`${base}/table?${state}`} hx-trigger="keydown[key=='Escape']" hx-target="#table" hx-swap="outerHTML">
      {choices ? (
        <ValueInput column={cell.column} value={cell.value} choices={choices} attrs={{ ...save, "hx-trigger": "change, keydown[key=='Enter']", autofocus: true }} />
      ) : (
        <input name={`v.${cell.column.id}`} aria-label={cell.column.name} value={typed ?? inputText(cell.column.type, cell.value, US)} autocomplete="off" autofocus class={CELL_INPUT} {...save} hx-trigger="keydown[key=='Enter']" />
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
    <tr id="new-row" aria-label={`New ${v.rowOne}`} class="bg-primary-light/40" hx-post={`${base}/add?${state}`} hx-trigger="keydown[key=='Enter']" hx-include="this" hx-target="#table" hx-swap="outerHTML">
      <td class={CHECK} />
      {v.columns.map((col, i) => (
        <td class="!py-1" {...(i === 0 ? { "hx-get": `${base}/table?${state}`, "hx-trigger": "keydown[key=='Escape'] from:closest tr", "hx-target": "#table", "hx-swap": "outerHTML" } : {})}>
          {asked.has(col.id) ? (
            <ValueInput column={col} value={typed ? typed[`v.${col.id}`] : undefined} choices={choices[col.id] ?? null} attrs={i === 0 ? { autofocus: true } : {}} />
          ) : col.type === "step" && start ? (
            <Pill tone={stepTone(start)}>{start.name}</Pill>
          ) : null}
        </td>
      ))}
      {problem ? <ProblemCell text={problem} /> : null}
    </tr>
  );
}

// A refusal under the new row would need a row of its own, which would leave the table's form; it sits after the
// row's last cell instead, on the same line.
function ProblemCell({ text }: { text: string }) {
  return (
    <td role="alert" class="!border-r-0 text-[13.5px] whitespace-normal text-danger">
      {text}
    </td>
  );
}

function DeleteDialog({ v, rows, base }: { v: SheetView; rows: ViewRow[]; base: string }) {
  const n = rows.length;
  const words = n === 1 ? v.rowOne : (v.sheet.row?.many ?? "rows");
  const amount = v.columns.findIndex((c) => c.type === "money");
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
        <p class="m-0 text-[15px] leading-[1.55] text-nav">The deletion is recorded in the Audit log, and can be undone.</p>
        <form class="flex justify-end gap-2" hx-post={`${base}/delete?${stateOf(v)}`} hx-target="#table" hx-swap="outerHTML" {...{ "@htmx:after-request": "open = false" }}>
          {rows.map((r) => (
            <input type="hidden" name="row" value={r.id} />
          ))}
          <Button {...{ "@click": "open = false" }}>Cancel</Button>
          <button type="submit" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-danger px-3 text-[15px] font-medium text-white hover:bg-[#B91C1C]">
            Delete {n} {words}
          </button>
        </form>
      </div>
    </div>
  );
}
