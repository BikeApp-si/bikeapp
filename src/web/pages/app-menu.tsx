// The app's ⋯ menu (9c) and Delete with its typed-name check (9d, X7), from Bike 1's components/data/capability-menu.tsx:
// admins only. The kernel says what goes (delete-app.ts) and checks again when Delete is clicked.
import type { DeleteImpact } from "../../kernel/delete-app.ts";
import { firstName } from "../../lib/greeting.ts";
import { Icon } from "../icons.tsx";
import { Button } from "../kit.tsx";

const ITEM = "flex w-full cursor-pointer items-start gap-2.5 rounded-[6px] px-2.5 py-2 text-left hover:bg-fill";
const list = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// importInto: the sheet shown, when the person may add rows to it and a model reads the spreadsheet's columns (O3): a
// spreadsheet goes into it from Home (N2).
export function AppMenu({ base, name, sheetCount, importInto }: { base: string; name: string; sheetCount: number; importInto?: { app: string; sheet: string; name: string } | null }) {
  return (
    <span class="relative inline-flex" x-data="{ open: false }" {...{ "@keydown.escape": "open = false", "@click.outside": "open = false" }}>
      <button type="button" aria-label="More" aria-haspopup="menu" class="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-icon hover:bg-active-nav" {...{ "@click": "open = !open", ":aria-expanded": "open" }}>
        <Icon name="ellipsis" size={16} />
      </button>
      <div x-cloak x-show="open" role="menu" class="absolute top-full right-0 z-30 mt-1.5 flex w-[290px] flex-col rounded-[10px] border border-line bg-white p-1.5 shadow-[0_10px_30px_rgba(15,23,43,.12)]">
        <a role="menuitem" href={`${base}/export`} download class={ITEM}>
          <Icon name="download" size={16} class="mt-0.5 shrink-0 text-ink" />
          <span class="flex flex-col leading-[1.4]">
            <span class="text-[15.5px] font-medium text-ink">Export data as CSV</span>
            <span class="text-sm text-muted">{sheetCount === 1 ? "One file" : `All ${sheetCount} sheets, one file each`}, to keep or to build a new app from</span>
          </span>
        </a>
        {importInto ? (
          <a role="menuitem" href={`/home?import=${encodeURIComponent(importInto.app)}&sheet=${encodeURIComponent(importInto.sheet)}`} class={ITEM}>
            <Icon name="upload" size={16} class="mt-0.5 shrink-0 text-ink" />
            <span class="flex flex-col leading-[1.4]">
              <span class="text-[15.5px] font-medium text-ink">Import a spreadsheet</span>
              <span class="text-sm text-muted">Rows from a CSV into {importInto.name}, checked before they come in</span>
            </span>
          </a>
        ) : null}
        <button type="button" role="menuitem" class={ITEM} hx-post={`${base}/email-in/ask`} hx-target="#dialog" hx-swap="innerHTML" {...{ "@click": "open = false" }}>
          <Icon name="mail" size={16} class="mt-0.5 shrink-0 text-ink" />
          <span class="flex flex-col leading-[1.4]">
            <span class="text-[15.5px] font-medium text-ink">Email in</span>
            <span class="text-sm text-muted">An address people forward receipts and invoices to, each one a new row to check</span>
          </span>
        </button>
        <a role="menuitem" href={`${base}/tidy`} class={ITEM}>
          <Icon name="merge" size={16} class="mt-0.5 shrink-0 text-ink" />
          <span class="flex flex-col leading-[1.4]">
            <span class="text-[15.5px] font-medium text-ink">Duplicates and gaps</span>
            <span class="text-sm text-muted">Rows that look the same, to merge, and required questions left empty</span>
          </span>
        </a>
        <div class="mx-1 my-1.5 border-t border-line" />
        <button type="button" role="menuitem" class={ITEM} hx-post={`${base}/delete-app/ask`} hx-target="#dialog" hx-swap="innerHTML" {...{ "@click": "open = false" }}>
          <Icon name="trash-2" size={16} color="#E7000B" class="mt-0.5 shrink-0" />
          <span class="flex flex-col leading-[1.4]">
            <span class="text-[15.5px] font-medium text-[#E7000B]">Delete {name}</span>
            <span class="text-sm text-muted">Removes it and its data for everyone</span>
          </span>
        </button>
      </div>
    </span>
  );
}

export function DeleteAppDialog({ impact, base, typed = "", error }: { impact: DeleteImpact; base: string; typed?: string; error?: string }) {
  const counts = [...impact.sheets.map((s) => `${s.count} ${s.count === 1 ? s.row.one : s.row.many}`), `${impact.files} ${impact.files === 1 ? "file" : "files"}`];
  // The apps on the other end of a connection (not People), which keep their rows (X7).
  const others = [...new Set(impact.connections.map((c) => c.app).filter((n) => n && n !== "People"))];
  const losing =
    impact.loseAccess === "everyone" ? "Everyone loses access." : impact.loseAccess.length ? `${list(impact.loseAccess.map(firstName))} lose${impact.loseAccess.length === 1 ? "s" : ""} access.` : "";
  const cell = "border-b border-line py-2 pr-3 align-top";
  return (
    <div x-data="{ open: true }" x-show="open" class="fixed inset-0 z-40 bg-[rgba(15,23,43,.45)]" {...{ "@keydown.escape.window": "open = false" }}>
      <div
        id="delete-app"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-app-title"
        class="fixed top-[170px] left-1/2 z-50 flex max-h-[calc(100vh-200px)] w-[480px] -translate-x-1/2 flex-col gap-3.5 overflow-auto rounded-[12px] border border-line bg-white p-6 shadow-[0_20px_50px_rgba(15,23,43,.25)]"
        x-data={JSON.stringify({ typed })}
      >
        <h2 id="delete-app-title" class="m-0 text-lg font-semibold">
          Delete {impact.name}?
        </h2>
        <p class="m-0 text-base leading-[1.6] text-nav">
          This removes it for everyone: {counts.join(", ")}. {losing ? `${losing} ` : ""}The Audit log keeps a record of it. You can’t undo this.
        </p>
        <p class="m-0 text-[15.5px] leading-[1.55] text-muted">
          To change how it works instead, change it in Customize; your data moves with it. To keep the data, or build a new app from it, export it as CSV first.
        </p>
        {impact.connections.length ? (
          <div class="flex flex-col gap-1.5 text-[15.5px]">
            <b class="font-semibold">Connections that will be removed</b>
            <table class="mt-0.5 mb-1 w-full border-collapse">
              <thead>
                <tr>
                  <th class="w-[70px] border-b border-[#CAD5E2] py-2 pr-3 text-left text-[15px] font-semibold" />
                  <th class="border-b border-[#CAD5E2] py-2 pr-3 text-left text-[15px] font-semibold">Connection</th>
                </tr>
              </thead>
              <tbody>
                {impact.connections.map((c) => (
                  <tr>
                    <td class={cell}>{c.direction === "into" ? "Into" : "Out of"}</td>
                    <td class={cell}>{c.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {others.length ? (
              <p class="m-0 text-[15px] text-muted">
                {list(others)} {others.length > 1 ? "keep their" : "keeps its"} own rows; only these hand-offs stop.
              </p>
            ) : null}
          </div>
        ) : null}
        <form class="flex flex-col gap-3.5" hx-post={`${base}/delete-app`} hx-target="#dialog" hx-swap="innerHTML">
          {impact.refused ? (
            <p class="m-0 text-base leading-[1.6] font-medium text-ink">{impact.refused}</p>
          ) : (
            <label class="flex flex-col gap-1.5">
              <span class="text-[15px] font-medium">
                Type <b class="font-semibold">{impact.name}</b> to confirm
              </span>
              <input name="typed" autofocus autocomplete="off" value={typed} x-model="typed" class="h-9 rounded-[6px] border border-line px-3 text-base outline-none focus:border-primary focus:shadow-[0_0_0_3px_#DCEEFF]" />
            </label>
          )}
          {error ? (
            <span role="alert" class="text-[15px] text-[#DC2626]">
              {error}
            </span>
          ) : null}
          <div class="flex gap-2 pt-1">
            <a href={`${base}/export`} download class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[6px] border border-line bg-white px-3.5 text-[15px] font-medium whitespace-nowrap text-ink shadow-[0_1px_2px_rgba(0,0,0,.05)] hover:bg-page">
              <Icon name="download" size={16} color="#45556C" />
              Export as CSV
            </a>
            <span class="flex-1" />
            <Button {...{ "@click": "open = false" }}>Cancel</Button>
            {impact.refused ? null : (
              <button
                type="submit"
                class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-[#E7000B] px-4 text-[15px] font-medium text-white hover:bg-[#B91C1C] disabled:cursor-default disabled:opacity-50"
                {...{ ":disabled": `typed.trim() !== ${JSON.stringify(impact.name)}` }}
              >
                Delete {impact.name}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
