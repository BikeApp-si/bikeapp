// A file question (Bike 1's components/data/field-input.tsx FileInput, cell.tsx): its file's name, which opens it for
// whoever may see the row (/files/<id>); Choose a file, Replace, and Remove unless it must be answered. In the record's
// Details each one is a change of its own; in a form (7b, a new row) the upload comes back as the question's value and
// is written with the rest when saved: the file input sends itself (HTMX), so no form is needed inside the form.
import type { Column } from "../../appfile/file.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";

export const ACCEPT = ".pdf,.docx,.xlsx,.csv,.md,.zip,.png,.jpg,.jpeg";
const ACTION = "cursor-pointer text-[14px] text-primary-text hover:text-primary-hover";
const QUIET = "cursor-pointer text-[14px] text-muted hover:text-ink";

export const fileHref = (id: string) => `/files/${id}`;

// The file's name as a link that opens it.
export function FileLink({ id, name }: { id: string; name: string }) {
  return (
    <a href={fileHref(id)} target="_blank" rel="noreferrer" class="inline-flex min-w-0 items-center gap-1.5 text-ink hover:underline">
      <Icon name="file-text" size={14} color="#62748E" />
      <span class="truncate">{name}</span>
    </a>
  );
}

// In the record's Details: the file, and what the person may do to it, each sent at once.
export function FileActions({ column, value, action }: { column: Column; value: string | null; action: string }) {
  return (
    <span class="flex shrink-0 items-center gap-3">
      <form hx-post={action} hx-encoding="multipart/form-data" hx-trigger="change" hx-target="#panel" hx-swap="outerHTML">
        <label class={ACTION}>
          {value ? "Replace" : "Choose a file"}
          <input type="file" name="file" accept={ACCEPT} class="sr-only" aria-label={`${value ? "Replace" : "Choose a file for"} ${column.name}`} />
        </label>
      </form>
      {value && !column.required ? (
        <button type="button" class={QUIET} hx-post={`${action}&remove=1`} hx-target="#panel" hx-swap="outerHTML">
          Remove
        </button>
      ) : null}
    </span>
  );
}

// In a form: the question's value as a hidden input, the file's name, Choose a file or Replace (sent at once), and
// Remove, which empties the value until the form is saved.
// action: where the upload goes (the Data tab's /upload); its answer is this field again.
export function FileField({ column, value, name, action, problem, flat }: { column: Column; value: string | null; name: string | null; action: string; problem?: string; flat?: boolean }) {
  const send = {
    "hx-post": action,
    "hx-encoding": "multipart/form-data",
    "hx-trigger": "change",
    "hx-target": `#file-${column.id}`,
    "hx-swap": "outerHTML",
    "hx-include": `#file-${column.id} input[type=hidden]`,
  };
  return (
    <span id={`file-${column.id}`} class={cn("flex min-w-0 flex-1 flex-col", !flat && "py-1")} x-data={JSON.stringify({ v: value ?? "" })}>
      <span class="flex min-w-0 items-center gap-3 px-2">
        <input type="hidden" name={`v.${column.id}`} value={value ?? ""} {...{ ":value": "v" }} />
        {value && name ? (
          <span class="flex min-w-0 flex-1" x-show="v">
            <FileLink id={value} name={name} />
          </span>
        ) : null}
        <label class={ACTION}>
          <span x-text="v ? 'Replace' : 'Choose a file'">{value ? "Replace" : "Choose a file"}</span>
          <input type="file" name="file" accept={ACCEPT} class="sr-only" aria-label={column.name} {...send} />
        </label>
        {value && !column.required ? (
          <button type="button" class={QUIET} x-show="v" {...{ "@click": "v = ''" }}>
            Remove
          </button>
        ) : null}
      </span>
      {problem ? (
        <span role="alert" class="px-2 text-[13.5px] text-danger">
          {problem}
        </span>
      ) : null}
    </span>
  );
}
