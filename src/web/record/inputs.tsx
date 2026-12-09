// The inputs a form's questions use (Bike 1's M16), drawn on the server; scripts/inputs.js makes them work. Each sends
// its value under the same name as a plain input would, so values save exactly as before.
import type { Column } from "../../appfile/file.ts";
import type { Formats } from "../../lib/format.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";

export type Choice = { id: string; name: string; hint?: string | null };

// A few choices read as pills; more as a list.
export const PILLS_UP_TO = 4;
export const asPills = (c: Column, choices: Choice[] | null): boolean => c.type === "choice" && !!choices && choices.length > 0 && choices.length <= PILLS_UP_TO;

// A choice's few options as pills in a radio group; arrows move and pick, a click picks. A required one can't be
// emptied by clicking it again.
export function Pills({ column, value, choices, autofocus, extra }: { column: Column; value: unknown; choices: Choice[]; autofocus?: boolean; extra?: Record<string, unknown> }) {
  const picked = choices.some((o) => o.id === value) ? String(value) : "";
  return (
    <span role="radiogroup" aria-label={column.name} data-pills {...(column.required ? { "data-required": true } : {})} class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 py-1">
      <input type="hidden" name={`v.${column.id}`} value={picked} {...extra} />
      {choices.map((o, i) => {
        const on = o.id === picked;
        return (
          <button
            type="button"
            role="radio"
            aria-checked={on ? "true" : "false"}
            data-value={o.id}
            tabindex={on || (!picked && i === 0) ? 0 : -1}
            {...(autofocus && (on || (!picked && i === 0)) ? { autofocus: true } : {})}
            class="inline-flex h-7 cursor-pointer items-center rounded-full border border-line bg-white px-3 text-[14px] text-nav outline-none hover:bg-fill focus-visible:ring-2 focus-visible:ring-focus aria-checked:border-primary-border aria-checked:bg-primary-light aria-checked:text-primary-deep"
          >
            {o.name}
          </button>
        );
      })}
    </span>
  );
}

// A person picked from a list (each with their job title): ↓ or a click opens it, typing searches, Enter picks.
export function PersonPicker({ column, value, choices, extra }: { column: Column; value: unknown; choices: Choice[]; extra?: Record<string, unknown> }) {
  const picked = choices.find((o) => o.id === value);
  return (
    <span data-person class="relative flex min-w-0 flex-1">
      <input type="hidden" name={`v.${column.id}`} value={picked?.id ?? ""} {...extra} />
      <button type="button" aria-haspopup="listbox" aria-expanded="false" aria-label={column.name} class="flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-[6px] border border-transparent px-2 text-left text-[15px] outline-none focus:border-primary focus:bg-white focus:shadow-[0_0_0_3px_#DCEEFF]">
        <span data-name class="truncate">{picked?.name ?? "—"}</span>
        <Icon name="chevron-down" size={14} color="#90A1B9" />
      </button>
      <span hidden class="absolute top-full left-0 z-30 mt-1 flex w-[300px] flex-col rounded-[8px] border border-line bg-white p-1 shadow-[0_8px_24px_rgba(15,23,43,.12)]">
        <input type="search" aria-label={`Search ${column.name}`} placeholder="Search" autocomplete="off" class="mb-1 h-8 rounded-[6px] border border-line px-2 text-[14.5px] outline-none focus:border-primary" />
        <span role="listbox" aria-label={column.name} class="flex max-h-60 flex-col overflow-y-auto">
          {choices.map((o) => (
            <span role="option" aria-selected="false" data-value={o.id} data-name={o.name} class="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-[6px] px-2 text-[14.5px] hover:bg-fill aria-selected:bg-fill">
              <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-[#45556C] text-[10px] text-white">{o.name.trim().charAt(0).toUpperCase()}</span>
              <span class="truncate">{o.name}</span>
              {o.hint ? <span class="ml-auto truncate text-[13px] text-muted">{o.hint}</span> : null}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

// A date as typed, with a calendar beside it that fills it in the company's own way.
export function DateInput({ column, text, f, class: cls, attrs }: { column: Column; text: string; f: Formats; class: string; attrs?: Record<string, unknown> }) {
  return (
    <span class="relative flex min-w-0 flex-1 items-center gap-1">
      <input name={`v.${column.id}`} aria-label={column.name} value={text} autocomplete="off" data-date={f.dates} class={cls} {...attrs} />
      <button type="button" data-calendar aria-label="Calendar" class="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-muted hover:bg-fill hover:text-ink">
        <Icon name="calendar" size={15} />
      </button>
      <span hidden data-month class="absolute top-full right-0 z-30 mt-1 w-[260px] rounded-[8px] border border-line bg-white p-2 shadow-[0_8px_24px_rgba(15,23,43,.12)]" />
    </span>
  );
}

// An amount's input: its thousands shown as it is typed, in the company's grouping.
export const moneyAttrs = (c: Column, f: Formats) => (c.type === "money" ? { "data-money": f.grouping } : {});

// A long answer: a box that grows with what is typed.
export function GrowingNote({ column, text, class: cls, attrs }: { column: Column; text: string; class: string; attrs?: Record<string, unknown> }) {
  return (
    <textarea name={`v.${column.id}`} aria-label={column.name} rows={1} class={cn(cls, "min-h-8 resize-none py-1 leading-[1.45] [field-sizing:content]")} {...attrs}>
      {text}
    </textarea>
  );
}
