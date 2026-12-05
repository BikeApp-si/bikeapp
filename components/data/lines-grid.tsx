"use client";

import { Plus, Trash2 } from "lucide-react";
import { IconButton } from "@/components/buttons";
import { formatMoney } from "@/lib/format";
import { useFormats } from "@/components/formats";
import { cn } from "@/lib/utils";
import { evaluate } from "@/server/kernel/expr/evaluate";
import { readsOtherRows } from "@/server/kernel/expr/ast";
import { CHECK, FOOT, Grid, Head, ROW } from "@/components/table/table";
import { numeric } from "@/components/table/look";
import type { LinesView } from "@/server/kernel/views";
import { TableCell } from "./cell";
import { FieldInput, type FieldCtx } from "./field-input";
import { columnIcon } from "./question-row";
import type { Column, Names, Person } from "./types";

// A document's lines in the record panel (0.7, S1): a small table under the document's questions. Read only on a
// record; on a form each line's answers are typed in its cells, lines are added and removed, and what a line works out
// (Amount = Quantity × Unit price) and the sums under the table follow as you type. Saved with the document, as one.

export type LineItem = { key: string; id?: string; data: Record<string, unknown> };

let next = 0;
export const newLine = (): LineItem => ({ key: `new-${++next}`, data: {} });

// What a line works out from its own answers, worked out here the way the kernel does when it saves.
export function withComputed(lines: LinesView, data: Record<string, unknown>, today: string) {
  const out = { ...data };
  for (const c of lines.columns)
    if (c.type === "computed" && c.expr && !readsOtherRows(c.expr)) out[c.id] = evaluate(c.expr, { value: (id) => out[id] ?? null, today });
  return out;
}

// Columns a person types into: everything but what the line works out.
export const typedColumns = (lines: LinesView) => lines.columns.filter((c) => c.type !== "computed" && !c.replacedBy);

// "Line 2: Item is needed." for each line missing a required answer.
export function missingAnswers(lines: LinesView, items: LineItem[]) {
  const out: string[] = [];
  items.forEach((l, i) => {
    for (const c of typedColumns(lines)) {
      const v = l.data[c.id];
      if (c.required && (v === null || v === undefined || v === "")) out.push(`${cap(lines.row.one)} ${i + 1}: ${c.name} is needed.`);
    }
  });
  return out;
}

// On a form the text answers take the room; numbers and amounts keep to their size, so the whole line fits the panel.
const widthOf = (c: Column) => (c.type === "number" || c.type === "percent" ? "w-[92px]" : numeric(c) ? "w-[116px]" : undefined);

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Props = {
  lines: LinesView;
  items: LineItem[];
  editing: boolean;
  today: string;
  names: Names;
  people: Person[];
  fieldCtx: FieldCtx;
  onChange?: (items: LineItem[]) => void;
};

export function LinesGrid({ lines, items, editing, today, names, people, fieldCtx, onChange }: Props) {
  const fmt = useFormats();
  const ctx = { names, people: new Map(people.map((p) => [p.id, p])), steps: [] };
  const shown = items.map((l) => ({ ...l, data: withComputed(lines, l.data, today) }));
  const money = (c: Column) => c.type === "money" || (c.type === "computed" && c.result === "money");
  const moneyCols = lines.columns.filter(money);
  const sums = new Map(moneyCols.map((c) => [c.id, shown.reduce((n, l) => n + (typeof l.data[c.id] === "number" ? (l.data[c.id] as number) : 0), 0)]));
  // The sum goes under what a line works out (Amount), or under its money answers when it works out none.
  const worked = moneyCols.filter((c) => c.type === "computed");
  const sumUnder = new Set((worked.length ? worked : moneyCols).map((c) => c.id));

  const set = (key: string, columnId: string, value: unknown) => onChange?.(items.map((l) => (l.key === key ? { ...l, data: { ...l.data, [columnId]: value } } : l)));
  const drop = (key: string) => onChange?.(items.filter((l) => l.key !== key));

  return (
    <div className="flex flex-col">
      <div className="-mx-6 overflow-x-auto">
        <Grid label={lines.name} className={editing ? "table-fixed" : undefined}>
          <thead>
            <tr>
              <th className={CHECK} />
              {lines.columns.map((c) => (
                <Head key={c.id} icon={columnIcon(c)} right={numeric(c)} className={editing ? widthOf(c) : undefined}>
                  {c.name}
                </Head>
              ))}
              {editing ? <th className="w-10 min-w-10" aria-label="Remove" /> : null}
            </tr>
          </thead>
          <tbody>
            {shown.length ? (
              shown.map((l, i) => (
                <tr key={l.key} className={ROW} aria-label={`${cap(lines.row.one)} ${i + 1}`}>
                  <td className={cn(CHECK, "text-[13.5px] text-muted")}>{i + 1}</td>
                  {lines.columns.map((c) => (
                    <td key={c.id} className={cn(numeric(c) && "text-right", editing && "overflow-hidden", editing && c.type !== "computed" && "!py-0 [&_input]:w-full [&_input]:min-w-0")}>
                      {editing && c.type !== "computed" ? (
                        <FieldInput flat dropdown column={c} value={l.data[c.id]} ctx={fieldCtx} onChange={(v) => set(l.key, c.id, v)} onError={() => {}} />
                      ) : (
                        <TableCell column={c} value={l.data[c.id]} ctx={ctx} />
                      )}
                    </td>
                  ))}
                  {editing ? (
                    <td className="w-10 min-w-10 !px-0 text-center">
                      <IconButton aria-label={`Remove ${lines.row.one} ${i + 1}`} onClick={() => drop(l.key)}>
                        <Trash2 size={15} strokeWidth={1.8} />
                      </IconButton>
                    </td>
                  ) : null}
                </tr>
              ))
            ) : (
              <tr className={ROW}>
                <td className={CHECK} />
                <td colSpan={lines.columns.length + (editing ? 1 : 0)} className="text-muted">
                  No {lines.row.many} yet
                </td>
              </tr>
            )}
          </tbody>
          {shown.length ? (
            <tfoot>
              <tr className={FOOT}>
                <td className={CHECK} />
                {lines.columns.map((c, i) => (
                  <td key={c.id} className={cn(numeric(c) && "text-right")}>
                    {sumUnder.has(c.id) ? <span className="font-medium text-ink">{formatMoney(sums.get(c.id) ?? 0, fmt)}</span> : i === 0 ? "Sum" : null}
                  </td>
                ))}
                {editing ? <td /> : null}
              </tr>
            </tfoot>
          ) : null}
        </Grid>
      </div>
      {editing ? (
        <button
          type="button"
          onClick={() => onChange?.([...items, newLine()])}
          className="my-2 inline-flex h-8 cursor-pointer items-center gap-1.5 self-start rounded-[6px] px-2 text-[14.5px] text-primary-text hover:bg-active-nav hover:text-primary-hover"
        >
          <Plus size={15} strokeWidth={1.8} />
          Add a {lines.row.one}
        </button>
      ) : null}
    </div>
  );
}
