// A row's status as its coloured pill (Bike 1's 0.3 step menu): clicking it lists the steps this person may move it
// to: the next step first, steps that end it (marked "Ends it", and confirmed before moving), "Back to …" last. The
// kernel checks the move as always. No moves for this person: a plain pill. Drawn on the server; Alpine opens the
// menu and the confirm, HTMX posts the move.
import type { Step } from "../../appfile/file.ts";
import { Icon } from "../icons.tsx";
import { cn } from "../kit.tsx";
import { Pill, stepTone } from "./grid.tsx";

export function StepMenu({ steps, at, moves, title, action, target, label, large }: { steps: Step[]; at: Step; moves: Step[]; title: string; action: (step: string) => string; target: string; label?: string; large?: boolean }) {
  const pillClass = large ? "h-[24px] rounded-[6px] px-2 text-[13.5px] font-medium" : "";
  if (!moves.length) return <Pill tone={stepTone(at)} class={pillClass}>{at.name}</Pill>;
  const here = steps.findIndex((s) => s.id === at.id);
  const ends = (s: Step) => !!s.end;
  const back = (s: Step) => !ends(s) && steps.findIndex((x) => x.id === s.id) < here;
  const rank = (s: Step) => (ends(s) ? 1 : back(s) ? 2 : 0);
  const sorted = [...moves].sort((a, b) => rank(a) - rank(b));
  const post = (s: Step) => ({ "hx-post": action(s.id), "hx-target": target, "hx-swap": "outerHTML" });
  return (
    <span class="relative inline-flex" x-data="{ open: false, ask: null }" {...{ "@keydown.escape": "open = false; ask = null", "@click.outside": "open = false" }}>
      <button type="button" aria-haspopup="menu" {...(label ? { "aria-label": label } : {})} class="inline-flex cursor-pointer items-center gap-1 rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-focus" {...{ "@click.stop": "open = !open" }}>
        <Pill tone={stepTone(at)} class={cn(pillClass, "gap-1 pr-1")}>
          {at.name}
          <Icon name="chevron-down" size={13} />
        </Pill>
      </button>
      <div x-cloak x-show="open" role="menu" class="absolute top-full right-0 z-10 mt-1 flex min-w-[220px] flex-col rounded-[8px] border border-line bg-white p-1 shadow-[0_4px_16px_rgba(15,23,43,.08)]">
        {sorted.map((s, i) => (
          <>
            {i > 0 && rank(sorted[i - 1]!) !== rank(s) ? <div role="separator" class="-mx-1 my-1 h-px bg-line" /> : null}
            {ends(s) ? (
              <button type="button" role="menuitem" class="flex h-9 cursor-pointer items-center gap-2 rounded-[6px] px-2.5 text-left text-[14.5px] hover:bg-fill" {...{ "@click.stop": `open = false; ask = '${s.id}'` }}>
                <Pill tone={stepTone(s)}>{s.name}</Pill>
                <span class="ml-auto text-[13px] text-muted">Ends it</span>
              </button>
            ) : (
              <button type="button" role="menuitem" class="flex h-9 cursor-pointer items-center gap-2 rounded-[6px] px-2.5 text-left text-[14.5px] hover:bg-fill" {...post(s)}>
                {back(s) ? <span class="text-nav">Back to {s.name}</span> : <Pill tone={stepTone(s)}>{s.name}</Pill>}
              </button>
            )}
          </>
        ))}
      </div>
      {sorted.filter(ends).map((s) => (
        <template x-if={`ask === '${s.id}'`}>
          <div class="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(15,23,43,.32)]" {...{ "@click.self": "ask = null" }}>
            <div role="dialog" aria-modal="true" aria-label={`Move ${title} to ${s.name}?`} class="flex w-[420px] flex-col gap-3.5 rounded-[12px] bg-white p-5 text-left whitespace-normal shadow-[0_24px_48px_rgba(15,23,43,.2)]">
              <h2 class="m-0 text-base font-semibold">
                Move {title} to {s.name}?
              </h2>
              <p class="m-0 text-[15px] leading-[1.55] text-nav">This ends it, and it can't be moved on.</p>
              <div class="flex justify-end gap-2">
                <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] border border-line bg-white px-3 text-[15px] font-medium hover:bg-fill" {...{ "@click": "ask = null" }}>
                  Cancel
                </button>
                <button type="button" class="inline-flex h-9 cursor-pointer items-center rounded-[6px] bg-primary px-3 text-[15px] font-medium text-white hover:bg-primary-hover" {...post(s)}>
                  Move to {s.name}
                </button>
              </div>
            </div>
          </div>
        </template>
      ))}
    </span>
  );
}
